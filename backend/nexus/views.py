import json
from heapq import nsmallest
from datetime import timedelta
from urllib.parse import urlsplit
from django.conf import settings
from django.contrib.auth import authenticate, login as auth_login, logout as auth_logout
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import transaction, connection, IntegrityError
from django.db.models import prefetch_related_objects
from django.http import JsonResponse, HttpResponse
from django.middleware.csrf import get_token, rotate_token
from django.utils import timezone
from django.utils.dateparse import parse_datetime
from django.views.decorators.csrf import csrf_exempt
from pydantic import ValidationError
from . import schemas as S, serialization as out
from .http import APIError, endpoint, error_response, parse, integer, query_text, paginate, idempotent, require_auth, rate_limit
from .models import User, Repository, Topic, Graph, Snapshot, Job, AuditLog, RequestCache, Dependency
from .services import graphs as graph_service, snapshots as snapshot_service, ai, jobs
from .services.audit import audit
from .services.url_policy import validate_target


def session_response(request):
    return {'user': {'id': request.user.id, 'username': request.user.username, 'role': request.user.role},
            'csrf_token': get_token(request), 'expires_at': out.iso(request.session.get_expiry_date())}


def _check_same_origin(request, label='请求'):
    if request.method != 'POST':
        raise APIError(405, 'METHOD_NOT_ALLOWED', '仅支持 POST')
    expected = f'{request.scheme}://{request.get_host()}'
    origin = request.headers.get('Origin')
    referer = request.headers.get('Referer')
    if origin is None and referer:
        parsed = urlsplit(referer)
        origin = f'{parsed.scheme}://{parsed.netloc}'
    if origin != expected or request.headers.get('Sec-Fetch-Site') in ('cross-site', 'none'):
        raise APIError(403, 'FORBIDDEN', f'{label}必须来自同源页面')


@csrf_exempt
def login(request):
    """First login uses strict Origin/Referer validation; subsequent writes use Django CSRF."""
    try:
        _check_same_origin(request, '登录请求')
        rate_limit('login:' + request.META.get('REMOTE_ADDR', ''), settings.LOGIN_RATE_LIMIT)
        body = parse(request, S.Login)
        # A second account-scoped bucket prevents rotating IPs attacking one account.
        import hashlib
        rate_limit('account:' + hashlib.sha256(body.username.casefold().encode()).hexdigest(), settings.LOGIN_RATE_LIMIT)
        user = authenticate(request, username=body.username, password=body.password)
        if user is None or not user.is_active:
            raise APIError(401, 'INVALID_CREDENTIALS', '用户名或密码错误')
        # Revoke the previous session, even when signing in to the same account.
        request.session.flush()
        auth_login(request, user)
        request.session.set_expiry(timezone.now() + timedelta(seconds=settings.SESSION_COOKIE_AGE))
        rotate_token(request)
        return JsonResponse(session_response(request))
    except APIError as exc:
        return error_response(request, exc)


@csrf_exempt
def register(request):
    """Self-service registration creates an inactive user pending admin approval."""
    try:
        _check_same_origin(request, '注册请求')
        ip = request.META.get('REMOTE_ADDR', '')
        try:
            rate_limit('register:' + ip, settings.REGISTER_RATE_LIMIT)
        except APIError:
            audit('anonymous', 'auth.register_denied', 'registration', ip or 'unknown', request.request_id, 'denied', {'reason': 'rate_limited'})
            raise
        body = parse(request, S.Register)
        pending_count = User.objects.filter(is_active=False, is_staff=False, is_superuser=False).count()
        if pending_count >= settings.MAX_PENDING_REGISTRATIONS:
            audit('anonymous', 'auth.register_denied', 'registration', ip or 'unknown', request.request_id, 'denied', {'reason': 'queue_full'})
            raise APIError(429, 'RATE_LIMITED', '当前待审批注册申请过多，请稍后再试')
        if User.objects.filter(username__iexact=body.username).exists():
            raise APIError(409, 'CONFLICT', '该用户名不可用')
        candidate = User(username=body.username, is_active=False, is_staff=False, is_superuser=False)
        try:
            validate_password(body.password, user=candidate)
        except DjangoValidationError as exc:
            raise APIError(422, 'INVALID_INPUT', '；'.join(exc.messages)) from None
        candidate.set_password(body.password)
        try:
            with transaction.atomic():
                candidate.save()
                audit(candidate.id, 'auth.register_requested', 'user', candidate.id, request.request_id, 'success', {'username': candidate.username, 'ip': ip})
        except IntegrityError:
            raise APIError(409, 'CONFLICT', '该用户名不可用') from None
        return JsonResponse({'id': candidate.id, 'username': candidate.username, 'status': 'pending', 'message': '注册申请已提交，请等待管理员审批后登录'}, status=201)
    except APIError as exc:
        return error_response(request, exc)


@endpoint(['GET'], admin=True)
def admin_registrations(request):
    rows = User.objects.filter(is_active=False, is_staff=False, is_superuser=False).order_by('-date_joined', 'id')
    return JsonResponse({'items': [{'id': u.id, 'username': u.username, 'created_at': out.iso(u.date_joined)} for u in rows]})


@endpoint(['POST'], admin=True)
def review_registration(request, user_id):
    body = parse(request, S.ReviewRegistration)
    with transaction.atomic():
        row = User.objects.filter(pk=user_id, is_active=False, is_staff=False, is_superuser=False).first()
        if row is None:
            raise APIError(404, 'RESOURCE_NOT_FOUND', '待审批账号不存在或已处理')
        uid, username = row.id, row.username
        if body.decision == 'approved':
            row.is_active = True
            row.save(update_fields=['is_active'])
            audit(request.user, 'auth.register_approved', 'user', uid, request.request_id, 'success', {'username': username, 'reason': body.reason})
        else:
            row.delete()
            audit(request.user, 'auth.register_rejected', 'user', uid, request.request_id, 'success', {'username': username, 'reason': body.reason})
    return JsonResponse({'id': uid, 'username': username, 'decision': body.decision})


@endpoint(['POST'], auth=True)
def logout(request):
    auth_logout(request)
    return HttpResponse(status=204)


@endpoint(['GET'], auth=True)
def me(request):
    return JsonResponse(session_response(request))


@endpoint(['GET'])
def health(request):
    with connection.cursor() as cursor:
        cursor.execute('SELECT 1')
    row = out.active_snapshot()
    return JsonResponse({'status': 'ok' if row else 'degraded', 'snapshot_id': row.id if row else None, 'snapshot_updated_at': out.iso(row.published_at) if row else None})


def public_topic(topic_id, snapshot_id=None):
    active = out.active_snapshot()
    if snapshot_id is not None and (not active or active.id != snapshot_id):
        raise APIError(409, 'SNAPSHOT_CHANGED', '公共版本已切换')
    row = Topic.objects.select_related('snapshot').filter(snapshot=active, topic_id=topic_id).first() if active else None
    if not row:
        raise APIError(404, 'RESOURCE_NOT_FOUND', '主题不存在')
    return row


def match_topics(rows, query):
    if query is None:
        return rows
    query = query.casefold()
    return [x for x in rows if query in ' '.join([x.title, x.summary, *x.tags]).casefold()]


def topic_cards(rows):
    return rows.only(
        'slug', 'title', 'summary', 'category', 'tags', 'cover_url', 'topic_id',
        'updated_at', 'submission', 'snapshot',
    )


def rank_topics(rows, tags, excluded, limit):
    def candidates():
        for row in rows:
            if row.topic_id not in excluded:
                matched = tags.intersection(row.tags)
                if matched:
                    yield row, matched

    # Exact timedelta ordering preserves microsecond ties without float timestamps.
    epoch = timezone.now()
    selected = nsmallest(limit, candidates(), key=lambda item: (
        -len(item[1]), epoch - item[0].updated_at, item[0].topic_id,
    ))
    return [(row, sorted(matched)) for row, matched in selected]


def related(rows, tags, excluded, limit):
    if not tags:
        return []
    selected = rank_topics(rows.iterator(), tags, excluded, limit)
    prefetch_related_objects([row for row, _ in selected], 'submission')
    return [{'topic': out.topic(row), 'matched_tags': matched} for row, matched in selected]


@endpoint(['GET'])
def topics(request):
    active = out.active_snapshot()
    category = query_text(request, 'category', 40)
    query = query_text(request, 'q')
    rows = Topic.objects.filter(snapshot=active).order_by('-updated_at', 'topic_id') if active else Topic.objects.none()
    if category:
        rows = rows.filter(category=category)
    result = paginate(request, match_topics(topic_cards(rows), query), out.topic, default=12,
                      context=active.id if active else '', prefetch=('submission',))
    used = set(active.topics.values_list('category', flat=True).distinct()) if active else set()
    result.update(categories=[x for x in settings.CATEGORIES if x['id'] in used], snapshot_id=active.id if active else None, updated_at=out.iso(active.published_at) if active else None)
    return JsonResponse(result)


@endpoint(['GET'])
def topic_detail(request, topic_id):
    row = public_topic(topic_id, request.GET.get('snapshot_id'))
    sources = sorted(row.content['sources'], key=lambda x: x['published_at'] or '', reverse=True)
    recommendations = related(topic_cards(row.snapshot.topics.all()), set(row.tags), {row.topic_id}, 6)
    return JsonResponse({'topic': out.topic(row), 'snapshot_id': row.snapshot_id, 'sources': sources, 'related_topics': [x['topic'] for x in recommendations]})


@endpoint(['GET'])
def topic_graph(request, topic_id):
    return JsonResponse(out.graph(public_topic(topic_id, request.GET.get('snapshot_id'))))


@endpoint(['GET'])
def recommendations(request):
    ids = request.GET.getlist('topic_ids')
    graph_id = query_text(request, 'graph_id')
    if (not ids and not graph_id) or len(ids) > 10 or len(set(ids)) != len(ids) or any(not x for x in ids):
        raise APIError(422, 'INVALID_INPUT', '需要 1–10 个互异主题或本人图谱')
    limit = integer(request, 'limit', 6, maximum=12)
    tags, excluded = set(), set(ids)
    if graph_id:
        request.private_response = True
        require_auth(request)
        row = graph_service.owned_graph(request, graph_id)
        tags.update(row.tags)
        excluded.add(row.topic_id)
    active = out.active_snapshot()
    if ids:
        matched = list(active.topics.filter(topic_id__in=ids).values_list('tags', flat=True)) if active else []
        if len(matched) != len(ids):
            raise APIError(404, 'RESOURCE_NOT_FOUND', '主题不存在')
        for topic_tags in matched:
            tags.update(topic_tags)
    return JsonResponse({'items': related(topic_cards(active.topics.all()), tags, excluded, limit) if active else [], 'snapshot_id': active.id if active else None})


@endpoint(['GET', 'POST'], auth=True)
def repositories(request):
    if request.method == 'GET':
        return JsonResponse(paginate(request, Repository.objects.filter(owner=request.user).order_by('-created_at', 'id'), out.repository))
    body = parse(request, S.RepositoryInput)
    try:
        with transaction.atomic():
            if Repository.objects.filter(owner=request.user, name__iexact=body.name).exists():
                raise APIError(409, 'DUPLICATE_NAME', '已存在同名仓库')
            row = Repository.objects.create(owner=request.user, name=body.name)
    except IntegrityError:
        raise APIError(409, 'DUPLICATE_NAME', '已存在同名仓库') from None
    return JsonResponse(out.repository(row), status=201)


@endpoint(['DELETE'], auth=True)
def repository_detail(request, repository_id):
    with transaction.atomic():
        row = graph_service.owned_repository(request, repository_id)
        if row.graphs.exists():
            raise APIError(409, 'REPOSITORY_NOT_EMPTY', '仓库中仍有未删除的图谱，请先删除全部图谱后再删除仓库')
        name = row.name
        row.delete()
        audit(request.user, 'repository.delete', 'repository', repository_id, request.request_id, details={'name': name})
    return HttpResponse(status=204)


@endpoint(['GET', 'POST'], auth=True)
def repository_graphs(request, repository_id):
    repository = graph_service.owned_repository(request, repository_id)
    if request.method == 'GET':
        rows = repository.graphs.order_by('-updated_at', 'id')
        result = paginate(request, match_topics(rows, query_text(request, 'q')), out.graph_card)
        return JsonResponse({'repository_id': repository.id, **result})
    body = parse(request, S.CopyGraph)
    # Authorize before replay; an old idempotency key never restores revoked access.
    source = public_topic(body.public_topic_id, body.snapshot_id)
    def operation():
        source = public_topic(body.public_topic_id, body.snapshot_id)
        graph_service.check_capacity(request.user)
        row = Graph.objects.create(repository=repository, topic_id=source.topic_id, snapshot_id=source.snapshot_id,
                                   title=source.title, summary=source.summary, tags=source.tags, content=graph_service.validate(source.content),
                                   fork_origin={'kind': 'official', 'topic_id': source.topic_id, 'snapshot_id': source.snapshot_id})
        return out.graph(row), 201, f'/api/me/graphs/{row.id}'
    return idempotent(request, body.model_dump(), operation)


@endpoint(['GET', 'PATCH', 'DELETE'], auth=True)
def private_graph(request, graph_id):
    row = graph_service.owned_graph(request, graph_id)
    if request.method == 'GET':
        return JsonResponse(out.graph(row))
    if request.method == 'DELETE':
        version = integer(request, 'expected_version', maximum=2147483647)
        with transaction.atomic():
            row = graph_service.owned_graph(request, graph_id)
            graph_service.check_version(row, version)
            row.delete()
            audit(request.user, 'graph.delete', 'graph', graph_id, request.request_id)
        return HttpResponse(status=204)
    body = parse(request, S.EditGraph)
    with transaction.atomic():
        row = graph_service.owned_graph(request, graph_id)
        graph_service.check_version(row, body.expected_version)
        graph_service.edit(row, body.operations)
        audit(request.user, 'graph.update', 'graph', row.id, request.request_id, details={'version': row.version})
    return JsonResponse(out.graph(row))


@endpoint(['POST'], auth=True)
def generate_graph(request):
    body = parse(request, S.Generate)
    graph_service.owned_repository(request, body.repository_id)
    ai.guard_topic(body.topic)
    for url in body.source_urls:
        validate_target(url)
    def operation():
        graph_service.owned_repository(request, body.repository_id)
        row = jobs.enqueue(request.user, 'generate_graph', body.model_dump(), request.request_id)
        result = out.job_accepted(row)
        return result, 202, result['status_url']
    return idempotent(request, body.model_dump(), operation)


@endpoint(['POST'], auth=True)
def enqueue_expansion(request):
    payload = parse(request, S.Expand).model_dump()
    graph_service.owned_graph(request, payload['graph_id'])

    def operation():
        jobs.expansion_target(request.user, payload, request.request_id)
        row = jobs.enqueue_node_task(request.user, 'expand_graph', payload, request.request_id)
        result = out.job_accepted(row)
        return result, 202, result['status_url']

    return idempotent(request, payload, operation)


@endpoint(['POST'], auth=True)
def expand_graph(request):
    body = parse(request, S.Expand)
    row = graph_service.owned_graph(request, body.graph_id)
    if not any(x['id'] == body.node_id for x in row.content['nodes']):
        raise APIError(404, 'RESOURCE_NOT_FOUND', '节点不存在')
    def prepare():
        current = graph_service.owned_graph(request, body.graph_id)
        graph_service.check_version(current, body.expected_version)
        if len(current.content['nodes']) >= 50:
            raise APIError(409, 'GRAPH_NODE_LIMIT', '节点数已达到上限')
        node = next(x for x in current.content['nodes'] if x['id'] == body.node_id)
        query = (current.title[:45] + ' ' + node['label'][:50]).strip()
        return ai.generate(query, request.user, expansion=True, anchor_label=node['label'])['graph']
    def operation(generated):
        current = graph_service.owned_graph(request, body.graph_id)
        graph_service.check_version(current, body.expected_version)
        delta = graph_service.merge_expansion(current, generated, body.node_id)
        return {**delta, 'graph_id': current.id, 'base_version': body.expected_version, 'version': current.version, 'updated_at': out.iso(current.updated_at)}, 200, ''
    return idempotent(request, body.model_dump(), operation, prepare=prepare)


@endpoint(['GET'], auth=True)
def job_detail(request, job_id):
    row = Job.objects.filter(pk=job_id, owner=request.user).first()
    if row is None:
        raise APIError(404, 'RESOURCE_NOT_FOUND', '任务不存在')
    if row.type == 'refresh_snapshot' and request.user.role != 'admin':
        raise APIError(403, 'FORBIDDEN', '需要管理员权限')
    if row.type == 'expand_graph' and row.status == 'succeeded':
        graph_service.owned_graph(request, row.payload['graph_id'])
    if row.type in ('node_research', 'node_article') and row.status == 'succeeded':
        from .article_views import ArticleInput, resolve_node

        resolve_node(request.user, ArticleInput.model_validate(row.payload), request.request_id)
    return JsonResponse(out.job(row))


@endpoint(['POST'], admin=True)
def refresh(request):
    body = parse(request, S.Refresh)
    if body.mode == 'clone':
        base = snapshot_service.get_snapshot(body.base_snapshot_id)
        if base.status not in ('published', 'archived'):
            raise APIError(409, 'INVALID_SNAPSHOT_STATE', '只能复制已发布或归档版本')
    def operation():
        row = jobs.enqueue(request.user, 'refresh_snapshot', body.model_dump(), request.request_id)
        result = out.job_accepted(row)
        return result, 202, result['status_url']
    return idempotent(request, body.model_dump(), operation)


@endpoint(['GET', 'POST'], admin=True)
def snapshots(request):
    if request.method == 'POST':
        body = parse(request, S.Empty)
        def operation():
            row = Snapshot.objects.create(mode='manual')
            snapshot_service.update_digest(row)
            audit(request.user, 'snapshot.create', 'snapshot', row.id, request.request_id)
            return {'snapshot': out.snapshot(row)}, 201, f'/api/admin/snapshots/{row.id}'
        return idempotent(request, body.model_dump(), operation)
    rows = Snapshot.objects.order_by('-generated_at', 'id')
    status = query_text(request, 'status', 16)
    if status:
        if status not in ('draft', 'approved', 'published', 'archived'):
            raise APIError(422, 'INVALID_INPUT', '快照状态无效')
        rows = rows.filter(status=status)
    active = out.active_snapshot()
    return JsonResponse({**paginate(request, rows, out.snapshot), 'active_snapshot_id': active.id if active else None})


@endpoint(['GET', 'DELETE'], admin=True)
def snapshot_detail(request, snapshot_id):
    if request.method == 'DELETE':
        digest = query_text(request, 'expected_digest')
        status = query_text(request, 'expected_status')
        if not digest or status not in ('draft', 'approved'):
            raise APIError(422, 'INVALID_INPUT', '需要有效的 expected_digest 和 expected_status')
        snapshot_service.delete_snapshot(snapshot_id, status, digest, request.user, request.request_id)
        return JsonResponse({'deleted_snapshot_id': snapshot_id})
    row = snapshot_service.get_snapshot(snapshot_id)
    selected = None
    topic_id = query_text(request, 'topic_id')
    if topic_id:
        selected = row.topics.filter(topic_id=topic_id).first()
        if selected is None:
            raise APIError(404, 'RESOURCE_NOT_FOUND', '主题不存在')
    active = out.active_snapshot()
    return JsonResponse({'snapshot': out.snapshot(row), 'topics': [out.topic(x) for x in row.topics.order_by('-updated_at', 'topic_id')],
                         'topic': out.topic(selected) if selected else None, 'graph': out.graph(selected) if selected else None,
                         'active_snapshot_id': active.id if active else None})


@endpoint(['POST'], admin=True)
def approve_snapshot(request, snapshot_id):
    body = parse(request, S.Approve)
    with transaction.atomic():
        row = snapshot_service.get_snapshot(snapshot_id)
        snapshot_service.approve(row, body.expected_digest, request.user, request.request_id)
    return JsonResponse({'snapshot': out.snapshot(row)})


@endpoint(['POST'], admin=True)
def publish_snapshot(request, snapshot_id):
    body = parse(request, S.Publish)
    with transaction.atomic():
        row = snapshot_service.get_snapshot(snapshot_id)
        if row.content_digest != body.expected_digest:
            raise APIError(409, 'DIGEST_MISMATCH', '快照摘要已变化')
        previous = snapshot_service.switch(row, body.expected_active_snapshot_id, request.user, request.request_id)
    return JsonResponse({'snapshot': out.snapshot(row), 'active_snapshot_id': row.id, 'previous_snapshot_id': previous})


@endpoint(['POST'], admin=True)
def rollback_snapshot(request, snapshot_id):
    body = parse(request, S.Rollback)
    with transaction.atomic():
        row = snapshot_service.get_snapshot(snapshot_id)
        previous = snapshot_service.switch(row, body.expected_active_snapshot_id, request.user, request.request_id, rollback=True)
        audit(request.user, 'snapshot.rollback.reason', 'snapshot', row.id, request.request_id, details={'reason': body.reason})
    return JsonResponse({'snapshot': out.snapshot(row), 'active_snapshot_id': row.id, 'previous_snapshot_id': previous})


@endpoint(['POST'], admin=True)
def create_draft_topic(request, snapshot_id):
    body = parse(request, S.CreateTopic)
    with transaction.atomic():
        row = snapshot_service.get_snapshot(snapshot_id)
        snapshot_service.check_draft(row, body.expected_digest)
        topic = snapshot_service.save_topic(row, body.topic)
        snapshot_service.update_digest(row)
        audit(request.user, 'snapshot.topic.create', 'topic', topic.topic_id, request.request_id, details={'digest': row.content_digest, 'snapshot_id': row.id})
    return JsonResponse({'snapshot': out.snapshot(row), 'topic': out.topic(topic)}, status=201)


@endpoint(['PATCH', 'DELETE'], admin=True)
def edit_draft_topic(request, snapshot_id, topic_id):
    body = parse(request, S.PatchTopic) if request.method == 'PATCH' else None
    digest = body.expected_digest if body else query_text(request, 'expected_digest')
    if not digest:
        raise APIError(422, 'INVALID_INPUT', '需要 expected_digest')
    with transaction.atomic():
        row = snapshot_service.get_snapshot(snapshot_id)
        snapshot_service.check_draft(row, digest)
        topic = row.topics.filter(topic_id=topic_id).first()
        if topic is None:
            raise APIError(404, 'RESOURCE_NOT_FOUND', '主题不存在')
        if body:
            current = {**{k: getattr(topic, k) for k in ('slug', 'title', 'summary', 'category', 'tags', 'cover_url')}, 'graph': topic.content}
            try:
                value = S.DraftTopicInput.model_validate({**current, **body.changes})
            except ValidationError:
                raise APIError(422, 'INVALID_INPUT', '主题更新字段无效') from None
            snapshot_service.save_topic(row, value, topic)
        else:
            topic.delete()
        snapshot_service.update_digest(row)
        audit(request.user, 'snapshot.topic.update' if body else 'snapshot.topic.delete', 'topic', topic_id, request.request_id, details={'digest': row.content_digest, 'snapshot_id': row.id})
    return JsonResponse({'snapshot': out.snapshot(row), **({'topic': out.topic(topic)} if body else {'deleted_topic_id': topic_id})})


@endpoint(['GET'], admin=True)
def audit_logs(request):
    rows = AuditLog.objects.order_by('-created_at', 'id')
    for field in ('actor_id', 'action', 'resource_type', 'resource_id', 'request_id', 'result'):
        value = query_text(request, field)
        if value:
            if field == 'result' and value not in ('success', 'denied', 'failure'):
                raise APIError(422, 'INVALID_INPUT', '审计结果类型无效')
            rows = rows.filter(**{field: value})
    times = {}
    for field, lookup in [('from', 'gte'), ('to', 'lt')]:
        value = query_text(request, field)
        if value:
            try:
                dt = parse_datetime(value)
                if dt is None or timezone.is_naive(dt):
                    raise ValueError
            except ValueError:
                raise APIError(422, 'INVALID_INPUT', '时间必须为带时区的 ISO 8601 格式') from None
            times[field] = dt
            rows = rows.filter(**{'created_at__' + lookup: dt})
    if 'from' in times and 'to' in times and times['from'] >= times['to']:
        raise APIError(422, 'INVALID_INPUT', '时间范围无效')
    return JsonResponse(paginate(request, rows, out.audit_log, maximum=100))


@endpoint(['GET'], admin=True)
def admin_status(request):
    with connection.cursor() as cursor:
        cursor.execute('SELECT 1')
    now = timezone.now()
    active = out.active_snapshot()
    dependencies = {'sqlite': {'status': 'ok', 'checked_at': out.iso(now)}}
    for name in ('search', 'llm'):
        row = Dependency.objects.filter(pk=name).first()
        dependencies[name] = {'status': row.status if row else 'unknown', 'checked_at': out.iso(row.checked_at) if row else None}
    return JsonResponse({'status': 'ok' if active and all(x['status'] != 'degraded' for x in dependencies.values()) else 'degraded',
                         'active_snapshot_id': active.id if active else None, 'snapshot_updated_at': out.iso(active.published_at) if active else None,
                         'dependencies': dependencies, 'cache': {'entries': RequestCache.objects.count(), 'expired_entries': RequestCache.objects.filter(expires_at__lte=now).count()},
                         'jobs': {s: Job.objects.filter(status=s).count() for s in ('queued', 'running')}, 'categories': settings.CATEGORIES, 'checked_at': out.iso(now)})
