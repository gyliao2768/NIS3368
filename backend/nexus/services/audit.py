import hashlib
import hmac
import json
from django.conf import settings
from django.db import transaction
from ..models import AuditLog


def canonical(value):
    return json.dumps(value, sort_keys=True, ensure_ascii=False, separators=(',', ':'), default=str)


def sign(value):
    return hmac.new(settings.AUDIT_SIGNING_KEY.encode(), canonical(value).encode(), hashlib.sha256).hexdigest()


def audit(actor, action, resource_type, resource_id, request_id, result='success', details=None):
    with transaction.atomic():
        previous = AuditLog.objects.order_by('-created_at', '-id').first()
        log = AuditLog(actor_id=str(actor.pk if hasattr(actor, 'pk') else actor), action=action, resource_type=resource_type,
                       resource_id=str(resource_id), request_id=request_id, result=result, details=details or {},
                       previous_signature=previous.signature if previous else '')
        log.signature = sign(record_payload(log))
        log.save(force_insert=True)
        return log


def record_payload(log):
    return {k: getattr(log, k) for k in ('id', 'actor_id', 'action', 'resource_type', 'resource_id', 'result', 'request_id', 'created_at', 'details', 'previous_signature')}


def verify_audit():
    previous = ''
    for row in AuditLog.objects.order_by('created_at', 'id'):
        if row.previous_signature != previous or not hmac.compare_digest(row.signature, sign(record_payload(row))):
            return False, row.id
        previous = row.signature
    return True, None
