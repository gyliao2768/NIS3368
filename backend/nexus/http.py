import functools
import hashlib
import json
import re
import uuid
from datetime import timedelta
from django.conf import settings
from django.core import signing
from django.db import transaction
from django.db.models import F, prefetch_related_objects
from django.http import JsonResponse, HttpResponse
from django.middleware.csrf import CsrfViewMiddleware
from django.utils import timezone
from django.views.decorators.csrf import csrf_exempt
from pydantic import ValidationError
from .models import Counter, IdempotencyRecord


class APIError(Exception):
    def __init__(self, status, code, message=None, details=None, retry_after=None):
        self.status, self.code = status, code
        self.message = message or code
        self.details, self.retry_after = details, retry_after

    def payload(self, request_id):
        result = {'code': self.code, 'message': self.message, 'retryable': self.status in (429, 502, 503, 504), 'request_id': request_id}
        if self.details:
            result['details'] = self.details
        return result


def error_response(request, error):
    response = JsonResponse(error.payload(getattr(request, 'request_id', uuid.uuid4().hex)), status=error.status)
    if error.retry_after is not None:
        response['Retry-After'] = str(error.retry_after)
    return response


def csrf_failure(request, reason=''):
    return error_response(request, APIError(403, 'CSRF_INVALID', '同源或 CSRF 校验失败'))


def parse(request, schema):
    if request.content_type != 'application/json':
        raise APIError(415, 'UNSUPPORTED_MEDIA_TYPE', '请使用 application/json')
    try:
        raw = json.loads(request.body, parse_constant=lambda x: (_ for _ in ()).throw(ValueError(x)))
    except (ValueError, UnicodeDecodeError):
        raise APIError(400, 'INVALID_JSON', 'JSON 格式错误')
    try:
        return schema.model_validate(raw)
    except ValidationError as exc:
        fields = [{'field': '.'.join(map(str, e['loc'])), 'message': e['msg']} for e in exc.errors(include_input=False, include_context=False, include_url=False)]
        raise APIError(422, 'INVALID_INPUT', '输入字段无效', {'fields': fields}) from None


def require_auth(request, admin=False):
    if not request.user.is_authenticated or not request.user.is_active:
        raise APIError(401, 'UNAUTHENTICATED', '请先登录')
    if admin and request.user.role != 'admin':
        raise APIError(403, 'FORBIDDEN', '需要管理员权限')


def rate_limit(key, maximum):
    now = timezone.now()
    active = Counter.objects.filter(pk=key, expires_at__gt=now, count__lt=maximum)
    if active.update(count=F('count') + 1):
        return
    with transaction.atomic():
        row, _ = Counter.objects.get_or_create(key=key, defaults={'expires_at': now + timedelta(minutes=1)})
        if row.expires_at <= now:
            row.count, row.expires_at = 0, now + timedelta(minutes=1)
        if row.count >= maximum:
            raise APIError(429, 'RATE_LIMITED', '请求过于频繁', retry_after=max(1, int((row.expires_at-now).total_seconds())))
        row.count += 1
        row.save()


def endpoint(methods, auth=False, admin=False):
    def decorate(func):
        @csrf_exempt
        @functools.wraps(func)
        def wrapper(request, *args, **kwargs):
            try:
                if request.method not in methods:
                    response = error_response(request, APIError(405, 'METHOD_NOT_ALLOWED', '请求方法不受支持'))
                    response['Allow'] = ', '.join(methods)
                    return response
                if auth or admin:
                    require_auth(request, admin)
                if request.method not in ('GET', 'HEAD', 'OPTIONS'):
                    # Authentication happens first so missing sessions consistently return 401.
                    # This plain callback is intentionally NOT csrf_exempt.
                    def protected_callback(req):
                        pass
                    if CsrfViewMiddleware(lambda req: HttpResponse()).process_view(request, protected_callback, (), {}):
                        raise APIError(403, 'CSRF_INVALID', '同源或 CSRF 校验失败')
                if request.path != '/api/health':
                    identity = request.user.pk if request.user.is_authenticated else request.META.get('REMOTE_ADDR', '')
                    rate_limit('api:' + hashlib.sha256(str(identity).encode()).hexdigest(), settings.APP_RATE_LIMIT)
                return func(request, *args, **kwargs)
            except APIError as exc:
                return error_response(request, exc)
        return wrapper
    return decorate


def integer(request, name, default=None, minimum=1, maximum=50):
    value = request.GET.get(name, default)
    if isinstance(value, str) and not re.fullmatch(r'[0-9]+', value):
        raise APIError(422, 'INVALID_INPUT', f'{name} 必须是整数')
    try:
        result = int(value)
    except (ValueError, TypeError):
        raise APIError(422, 'INVALID_INPUT', f'{name} 必须是整数') from None
    if not minimum <= result <= maximum:
        raise APIError(422, 'INVALID_INPUT', f'{name} 超出范围')
    return result


def query_text(request, name, maximum=100):
    if name not in request.GET:
        return None
    value = request.GET[name].strip()
    if not 1 <= len(value) <= maximum:
        raise APIError(422, 'INVALID_INPUT', f'{name} 长度无效')
    return value


def paginate(request, rows, serialize, *, default=20, maximum=50, context='', prefetch=()):
    limit = integer(request, 'limit', default, maximum=maximum)
    # Signed cursor is bound to the user, path, filters, and public snapshot.
    query = {k: request.GET.getlist(k) for k in sorted(request.GET) if k not in ('cursor', 'limit')}
    binding = hashlib.sha256(json.dumps([request.path, str(request.user.pk), query, context], sort_keys=True).encode()).hexdigest()
    offset = 0
    if 'cursor' in request.GET:
        try:
            cursor = signing.loads(request.GET['cursor'], salt='nexus.cursor', max_age=86400)
            if cursor['binding'] != binding or type(cursor['offset']) is not int or cursor['offset'] < 0:
                raise ValueError
            offset = cursor['offset']
        except (signing.BadSignature, ValueError, KeyError, TypeError):
            raise APIError(422, 'INVALID_CURSOR', '分页游标无效或已过期') from None
    selected = list(rows[offset:offset + limit + 1])
    next_cursor = signing.dumps({'binding': binding, 'offset': offset + limit}, salt='nexus.cursor') if len(selected) > limit else None
    page = selected[:limit]
    if prefetch:
        prefetch_related_objects(page, *prefetch)
    return {'items': [serialize(x) for x in page], 'next_cursor': next_cursor}


def idempotent(request, payload, operation, prepare=None, replay_check=None):
    raw_key = request.headers.get('Idempotency-Key', '')
    try:
        key = str(uuid.UUID(raw_key))
    except ValueError:
        raise APIError(422, 'INVALID_INPUT', 'Idempotency-Key 必须是 UUID') from None
    scope = hashlib.sha256(f'{request.user.pk}:{request.method}:{request.path}:{key}'.encode()).hexdigest()
    fingerprint = hashlib.sha256(json.dumps(payload, sort_keys=True, ensure_ascii=False, separators=(',', ':')).encode()).hexdigest()
    with transaction.atomic():
        IdempotencyRecord.objects.filter(scope=scope, expires_at__lte=timezone.now()).delete()
        row, created = IdempotencyRecord.objects.get_or_create(scope=scope, defaults={'fingerprint': fingerprint, 'expires_at': timezone.now() + timedelta(days=1)})
        if not created:
            if row.fingerprint != fingerprint:
                raise APIError(409, 'IDEMPOTENCY_CONFLICT', '此幂等键已用于不同请求')
            if row.status_code is None:
                raise APIError(409, 'REQUEST_IN_PROGRESS', '原请求仍在执行')
            if replay_check:
                replay_check(row.response)
            response = JsonResponse(row.response, status=row.status_code)
            if row.location:
                response['Location'] = row.location
            return response
    try:
        prepared = prepare() if prepare else None
        # Upstream I/O runs before this short write transaction.
        with transaction.atomic():
            result, status, location = operation(prepared) if prepare else operation()
            IdempotencyRecord.objects.filter(scope=scope).update(response=result, status_code=status, location=location)
    except Exception:
        IdempotencyRecord.objects.filter(scope=scope, status_code__isnull=True).delete()
        raise
    response = JsonResponse(result, status=status)
    if location:
        response['Location'] = location
    return response
