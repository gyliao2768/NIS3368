"""Durable SQLite task queue. Run with `manage.py runworker` independently of HTTP."""
from datetime import timedelta
from django.conf import settings
from django.db import transaction, models
from django.utils import timezone
from ..http import APIError
from ..models import Job, Graph, Snapshot, Repository
from . import ai, snapshots
from .audit import audit
from .budget import check_available
from .graphs import check_capacity


def enqueue(user, kind, payload, request_id):
    with transaction.atomic():
        if kind == 'generate_graph':
            check_capacity(user)
        query = Job.objects.filter(type=kind, status__in=['queued', 'running'])
        if kind == 'generate_graph':
            query = query.filter(owner=user)
        existing = query.first()
        if existing:
            raise APIError(409, 'JOB_ALREADY_RUNNING', '已有尚未完成的任务', {'job_id': existing.id})
        if kind == 'generate_graph' or payload.get('mode') != 'clone':
            check_available(user, 1 if kind == 'generate_graph' else len(settings.AI_REFRESH_TOPICS))
        row = Job.objects.create(owner=user, type=kind, payload=payload, request_id=request_id)
        if kind == 'refresh_snapshot':
            audit(user, 'snapshot.refresh', 'job', row.id, request_id)
        return row


def set_stage(job, stage):
    Job.objects.filter(pk=job.id, status='running').update(stage=stage, updated_at=timezone.now())


def claim():
    with transaction.atomic():
        row = Job.objects.filter(status='queued').order_by('created_at', 'id').first()
        if row is None:
            return None
        row.status, row.updated_at = 'running', timezone.now()
        row.save(update_fields=['status', 'updated_at'])
        return row


def execute(job):
    try:
        # Recheck account state in the worker; queued work cannot outlive account privileges.
        job.owner.refresh_from_db()
        if not job.owner.is_active or (job.type == 'refresh_snapshot' and job.owner.role != 'admin'):
            raise APIError(403, 'FORBIDDEN', '账户权限已变化')
        if job.type == 'generate_graph':
            payload = job.payload
            repository = Repository.objects.filter(pk=payload['repository_id'], owner=job.owner).first()
            if not repository:
                raise APIError(404, 'RESOURCE_NOT_FOUND', '仓库不存在')
            generated = ai.generate(payload['topic'], job.owner, payload.get('source_urls', []), stage=lambda s: set_stage(job, s))
            with transaction.atomic():
                check_capacity(job.owner)
                row = Graph.objects.create(repository=repository, title=generated['title'], summary=generated['summary'], tags=generated['tags'], content=generated['graph'])
                result = {'repository_id': repository.id, 'graph_id': row.id}
                finish(job, result)
        else:
            if job.payload['mode'] == 'clone':
                set_stage(job, 'cloning')
                with transaction.atomic():
                    base = snapshots.get_snapshot(job.payload['base_snapshot_id'])
                    if base.status not in ('published', 'archived'):
                        raise APIError(409, 'INVALID_SNAPSHOT_STATE', '来源版本状态不符')
                    set_stage(job, 'validating')
                    row = snapshots.clone(base)
                    finish(job, {'snapshot_id': row.id})
            else:
                set_stage(job, 'collecting')
                generated = []
                for title in settings.AI_REFRESH_TOPICS:
                    generated.append(ai.generate(title, job.owner, stage=lambda s: set_stage(job, 'collecting' if s == 'searching' else 'processing')))
                set_stage(job, 'validating')
                with transaction.atomic():
                    row = Snapshot.objects.create(mode='collect')
                    from ..schemas import DraftTopicInput
                    for index, item in enumerate(generated):
                        value = DraftTopicInput(slug=f'topic-{index + 1}', title=item['title'], summary=item['summary'], tags=item['tags'], category='science', graph=item['graph'])
                        snapshots.save_topic(row, value)
                    snapshots.update_digest(row)
                    finish(job, {'snapshot_id': row.id})
    except Exception as exc:
        error = exc if isinstance(exc, APIError) else APIError(500, 'INTERNAL_ERROR', '任务处理失败')
        with transaction.atomic():
            Job.objects.filter(pk=job.id, status='running').update(status='failed', error=error.payload(job.request_id), finished_at=timezone.now(), updated_at=timezone.now())
            audit(job.owner, 'job.failed', 'job', job.id, job.request_id, 'failure', {'code': error.code})


def finish(job, result):
    # Called in the same transaction as the result resource creation.
    if not Job.objects.filter(pk=job.id, status='running').update(status='succeeded', stage=None, result=result, finished_at=timezone.now(), updated_at=timezone.now()):
        raise APIError(409, 'INVALID_JOB_STATE', '任务状态已经变化')


def recover_stale():
    now = timezone.now()
    cutoff = now - timedelta(seconds=settings.JOB_TIMEOUT_SECONDS)
    stale = models.Q(updated_at__lt=cutoff)
    if settings.AI_PROVIDER in ('model', 'live'):
        # Graph generation uses a single model request without multi-topic/search timeout allowance.
        model_cutoff = now - timedelta(seconds=min(settings.JOB_TIMEOUT_SECONDS, settings.AI_TIMEOUT * 2 + 30))
        stale |= models.Q(type='generate_graph', updated_at__lt=model_cutoff)
    with transaction.atomic():
        for row in Job.objects.filter(stale, status='running'):
            row.status, row.finished_at, row.updated_at = 'failed', timezone.now(), timezone.now()
            row.error = APIError(503, 'SERVICE_UNAVAILABLE', '任务执行中断，请使用新幂等键重试').payload(row.request_id)
            row.save()
            audit(row.owner, 'job.failed', 'job', row.id, row.request_id, 'failure', {'code': 'WORKER_INTERRUPTED'})
