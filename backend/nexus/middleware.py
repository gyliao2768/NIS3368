import logging
import re
import uuid
from django.core.exceptions import RequestDataTooBig, DisallowedHost
from django.db import DatabaseError
from django.http import Http404
from .http import APIError, error_response

logger = logging.getLogger(__name__)


class EnvelopeMiddleware:
    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        supplied = request.headers.get('X-Request-ID', '')
        request.request_id = supplied if re.fullmatch(r'[A-Za-z0-9_-]{1,64}', supplied) else uuid.uuid4().hex
        try:
            if int(request.META.get('CONTENT_LENGTH') or 0) > 1024 * 1024:
                raise APIError(413, 'PAYLOAD_TOO_LARGE', '请求体不能超过 1 MiB')
            response = self.get_response(request)
        except APIError as exc:
            response = error_response(request, exc)
        except (ValueError, RequestDataTooBig):
            response = error_response(request, APIError(413, 'PAYLOAD_TOO_LARGE', '请求体过大'))
        if request.path.startswith('/api/') and response.status_code in (400, 403, 404, 500) and 'application/json' not in response.get('Content-Type', ''):
            codes = {400: 'INVALID_INPUT', 403: 'FORBIDDEN', 404: 'RESOURCE_NOT_FOUND', 500: 'INTERNAL_ERROR'}
            response = error_response(request, APIError(response.status_code, codes[response.status_code], '请求无法处理'))
        response['X-Request-ID'] = request.request_id
        if request.path.startswith(('/api/auth', '/api/me', '/api/jobs', '/api/admin', '/api/graphs', '/api/publications')) or getattr(request, 'private_response', False):
            response['Cache-Control'] = 'no-store'
        if request.path.startswith('/api/'):
            response['Content-Security-Policy'] = "default-src 'none'; frame-ancestors 'none'"
        return response

    def process_exception(self, request, exception):
        if isinstance(exception, Http404):
            return None
        if isinstance(exception, APIError):
            return error_response(request, exception)
        if isinstance(exception, RequestDataTooBig):
            return error_response(request, APIError(413, 'PAYLOAD_TOO_LARGE'))
        if isinstance(exception, DisallowedHost):
            return error_response(request, APIError(400, 'INVALID_HOST'))
        if isinstance(exception, DatabaseError):
            return error_response(request, APIError(503, 'SERVICE_UNAVAILABLE', '数据服务暂时不可用'))
        # Do not log exception text: provider exceptions can contain credentials or input.
        logger.error('request_failed request_id=%s exception_type=%s', request.request_id, type(exception).__name__)
        return error_response(request, APIError(500, 'INTERNAL_ERROR', '服务内部异常'))
