import hashlib
import hmac
from django.db import transaction
from django.utils import timezone
from ..http import APIError
from ..models import Snapshot, Topic, Approval, PublicationSubmission
from ..schemas import DraftTopicInput
from ..serialization import topic, active_snapshot
from .audit import audit, canonical, sign
from .graphs import validate


def content_digest(snapshot):
    rows = []
    for row in snapshot.topics.order_by('topic_id'):
        card = topic(row)
        card.pop('updated_at')
        rows.append({**card, 'graph': row.content})
    return hashlib.sha256(canonical({'schema_version': snapshot.schema_version, 'topics': rows}).encode()).hexdigest()


def update_digest(snapshot):
    snapshot.content_digest = content_digest(snapshot)
    snapshot.updated_at = timezone.now()
    snapshot.save()


def get_snapshot(snapshot_id):
    row = Snapshot.objects.filter(pk=snapshot_id).first()
    if row is None:
        raise APIError(404, 'RESOURCE_NOT_FOUND', '快照不存在')
    return row


@transaction.atomic
def delete_snapshot(snapshot_id, expected_status, digest, actor, request_id):
    row = Snapshot.objects.select_for_update().filter(pk=snapshot_id).first()
    if row is None:
        raise APIError(404, 'RESOURCE_NOT_FOUND', '快照不存在')
    if row.status not in ('draft', 'approved') or row.status != expected_status:
        raise APIError(409, 'INVALID_SNAPSHOT_STATE', '快照状态已变化或不允许删除')
    if row.content_digest != digest:
        raise APIError(409, 'DIGEST_MISMATCH', '快照内容已变化')
    if Snapshot.objects.filter(base_snapshot=row).exists():
        raise APIError(409, 'INVALID_SNAPSHOT_STATE', '有其他快照引用此版本')
    released = PublicationSubmission.objects.filter(included_snapshot=row).update(
        status='approved', included_snapshot=None, included_topic_id=None,
    )
    Approval.objects.filter(snapshot=row).delete()
    row.delete()
    audit(actor, 'snapshot.delete', 'snapshot', snapshot_id, request_id,
          details={'status': expected_status, 'digest': digest, 'released_submissions': released})


def check_draft(row, digest):
    if row.status != 'draft':
        raise APIError(409, 'INVALID_SNAPSHOT_STATE', '只允许修改草稿')
    if row.content_digest != digest or content_digest(row) != digest:
        raise APIError(409, 'DIGEST_MISMATCH', '快照内容已变化')


def save_topic(snapshot, value, row=None):
    data = value.model_dump()
    content = validate(data.pop('graph'))
    if snapshot.topics.filter(slug=data['slug']).exclude(pk=row.pk if row else '').exists():
        raise APIError(409, 'DUPLICATE_SLUG', '草稿内已存在同名 slug')
    if row is None:
        return Topic.objects.create(snapshot=snapshot, content=content, **data)
    for key, value in data.items():
        setattr(row, key, value)
    row.content, row.updated_at = content, timezone.now()
    row.save()
    return row


def approval_signature(row, approver_id, digest, approved_at):
    return sign({'snapshot_id': row.id, 'approver_id': approver_id, 'digest': digest, 'approved_at': approved_at})


def verify_approval(row):
    approval = Approval.objects.filter(snapshot=row).first()
    if approval is None or approval.digest != row.content_digest or content_digest(row) != row.content_digest:
        raise APIError(409, 'INVALID_SNAPSHOT_STATE', '审批凭据或内容摘要无效')
    expected = approval_signature(row, approval.approver_id, approval.digest, approval.approved_at)
    if not hmac.compare_digest(approval.signature, expected):
        raise APIError(409, 'INVALID_SNAPSHOT_STATE', '审批签名无效')


def approve(row, expected_digest, actor, request_id):
    check_draft(row, expected_digest)
    if not row.topics.exists():
        raise APIError(422, 'INVALID_GRAPH', '无法审批空快照')
    for item in row.topics.all():
        try:
            DraftTopicInput.model_validate({**{k: getattr(item, k) for k in ('slug', 'title', 'summary', 'category', 'tags', 'cover_url')}, 'graph': item.content})
        except ValueError:
            raise APIError(422, 'INVALID_GRAPH', '主题或图谱校验失败') from None
    now = timezone.now()
    Approval.objects.create(snapshot=row, approver=actor, digest=row.content_digest, approved_at=now,
                            signature=approval_signature(row, actor.id, row.content_digest, now))
    row.status, row.approved_at, row.updated_at = 'approved', now, now
    row.save()
    audit(actor, 'snapshot.approve', 'snapshot', row.id, request_id, details={'digest': row.content_digest})


def switch(row, expected_active_id, actor, request_id, rollback=False):
    active = active_snapshot()
    if (active.id if active else None) != expected_active_id:
        raise APIError(409, 'SNAPSHOT_CHANGED', '公共版本已切换')
    if row.status != ('archived' if rollback else 'approved'):
        raise APIError(409, 'INVALID_SNAPSHOT_STATE', '快照状态不允许此操作')
    verify_approval(row)
    previous_id = active.id if active else None
    if active:
        active.status = 'archived'
        active.updated_at = timezone.now()
        active.save()
    row.status, row.published_at, row.updated_at = 'published', timezone.now(), timezone.now()
    row.save()
    audit(actor, 'snapshot.rollback' if rollback else 'snapshot.publish', 'snapshot', row.id, request_id,
          details={'digest': row.content_digest, 'previous_snapshot_id': previous_id})
    return previous_id


def clone(base):
    row = Snapshot.objects.create(mode='clone', base_snapshot=base)
    for item in base.topics.all():
        Topic.objects.create(snapshot=row, topic_id=item.topic_id, submission_id=item.submission_id, **{k: getattr(item, k) for k in ('slug', 'title', 'summary', 'category', 'tags', 'cover_url', 'content')})
    update_digest(row)
    return row
