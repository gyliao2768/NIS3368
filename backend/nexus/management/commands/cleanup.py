from datetime import timedelta
from django.core.management.base import BaseCommand
from django.utils import timezone
from nexus.models import SessionRecord, Counter, RequestCache, IdempotencyRecord, AILease, Job


class Command(BaseCommand):
    help = 'Remove expired sessions, cursors/keys/cache/counters and jobs older than 7 days; preserves audit logs'

    def handle(self, *args, **options):
        now = timezone.now()
        for model in (SessionRecord, Counter, RequestCache, IdempotencyRecord, AILease):
            model.objects.filter(expires_at__lte=now).delete()
        Job.objects.filter(finished_at__lt=now - timedelta(days=7)).delete()
        self.stdout.write('Expired operational records removed.')
