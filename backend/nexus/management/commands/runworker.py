import time
from django.core.management.base import BaseCommand
from django.db import close_old_connections
from nexus.services.jobs import claim, execute, recover_stale


class Command(BaseCommand):
    help = 'Process durable graph/snapshot jobs. One worker is recommended for SQLite.'

    def add_arguments(self, parser):
        parser.add_argument('--once', action='store_true', help='Process at most one queued job and exit')
        parser.add_argument('--poll-interval', type=float, default=1.0)

    def handle(self, *args, **options):
        try:
            while True:
                close_old_connections()
                recover_stale()
                job = claim()
                if job:
                    execute(job)
                    self.stdout.write(f'Processed job {job.id}')
                elif not options['once']:
                    time.sleep(max(0.1, min(10, options['poll_interval'])))
                if options['once']:
                    return
        except KeyboardInterrupt:
            self.stdout.write('Worker stopped; queued jobs remain durable.')
