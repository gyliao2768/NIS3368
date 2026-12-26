import time
from contextlib import contextmanager
from datetime import timedelta
from django.conf import settings
from django.db import transaction
from django.utils import timezone
from ..http import APIError
from ..models import UsageQuota, AILease


def keys(user):
    day = timezone.now().date().isoformat()
    return f'user:{user.id}:{day}', f'global:{day}'


def check_available(user, calls=1):
    user_key, global_key = keys(user)
    quota = UsageQuota.objects.filter(pk=user_key).first()
    budget = UsageQuota.objects.filter(pk=global_key).first()
    if quota and quota.calls + calls > settings.AI_DAILY_CALLS:
        raise APIError(429, 'QUOTA_EXHAUSTED', '今日模型调用额度已耗尽')
    if (budget.reserved_cost if budget else 0) + calls * settings.AI_CALL_RESERVATION > settings.AI_GLOBAL_DAILY_BUDGET:
        raise APIError(503, 'BUDGET_EXHAUSTED', '今日全局模型预算已耗尽')


def _try_reserve(user):
    now = timezone.now()
    with transaction.atomic():
        AILease.objects.filter(expires_at__lte=now).delete()
        if AILease.objects.count() >= settings.AI_MAX_CONCURRENT:
            return None
        check_available(user)
        for key in keys(user):
            quota, _ = UsageQuota.objects.get_or_create(key=key)
            quota.calls += 1
            quota.reserved_cost += settings.AI_CALL_RESERVATION
            quota.save()
        lease_seconds = settings.AI_TIMEOUT * 2 + 30 if settings.AI_PROVIDER == 'model' else settings.AI_TIMEOUT * 10 + 60
        return AILease.objects.create(user=user, expires_at=now + timedelta(seconds=lease_seconds))


@contextmanager
def reserve(user, *, wait=False):
    deadline = time.monotonic() + settings.JOB_TIMEOUT_SECONDS
    lease = _try_reserve(user)
    while lease is None:
        if not wait or time.monotonic() >= deadline:
            raise APIError(429, 'RATE_LIMITED', '模型服务繁忙', retry_after=5)
        # Never sleep inside a SQLite write transaction.
        time.sleep(0.2)
        lease = _try_reserve(user)
    try:
        yield
    finally:
        # Charges are conservative: failures and unknown upstream usage retain the reservation.
        AILease.objects.filter(pk=lease.id).delete()


def record_tokens(user, tokens):
    with transaction.atomic():
        for key in keys(user):
            quota = UsageQuota.objects.filter(pk=key).first()
            if quota:
                quota.tokens += max(0, int(tokens))
                quota.save(update_fields=['tokens'])
