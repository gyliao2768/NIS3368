import time
from concurrent.futures import FIRST_COMPLETED, ThreadPoolExecutor, wait

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from django.db import close_old_connections, connections

from nexus.services.jobs import claim, execute, recover_stale


def run_job(job):
    # Django connections belong to the executing thread, including on failure.
    close_old_connections()
    try:
        execute(job)
    finally:
        connections.close_all()


class Command(BaseCommand):
    help = 'Process queued jobs with a bounded thread pool in one worker process.'

    def add_arguments(self, parser):
        mode = parser.add_mutually_exclusive_group()
        mode.add_argument('--once', action='store_true', help='Process at most one job and exit')
        mode.add_argument('--drain', action='store_true', help='Exit when the queue and pool are empty')
        parser.add_argument('--threads', type=int, default=settings.JOB_WORKER_THREADS)
        parser.add_argument('--poll-interval', type=float, default=1.0)

    def handle(self, *args, **options):
        size = options['threads']
        if not 1 <= size <= 64:
            raise CommandError('--threads must be between 1 and 64')
        if options['once']:
            close_old_connections()
            recover_stale()
            job = claim()
            if job:
                execute(job)
                self.stdout.write(f'Processed job {job.id}')
            return
        interval = max(0.1, options['poll_interval'])
        idle_delay = interval
        next_recovery = 0.0
        pending = {}
        try:
            with ThreadPoolExecutor(max_workers=size, thread_name_prefix='nexus-job') as pool:
                while True:
                    close_old_connections()
                    for future in list(pending):
                        if future.done():
                            job_id = pending.pop(future)
                            future.result()
                            self.stdout.write(f'Processed job {job_id}')
                    if time.monotonic() >= next_recovery:
                        recover_stale(active_ids=list(pending.values()))
                        next_recovery = time.monotonic() + 30
                    # Keep excess work in SQLite, never in the executor's unbounded queue.
                    while len(pending) < size:
                        job = claim()
                        if not job:
                            break
                        pending[pool.submit(run_job, job)] = job.id
                        idle_delay = interval
                    if pending:
                        wait(pending, timeout=interval, return_when=FIRST_COMPLETED)
                    elif options['drain']:
                        return
                    else:
                        time.sleep(idle_delay)
                        idle_delay = min(max(3, interval), idle_delay * 2)
        except KeyboardInterrupt:
            self.stdout.write('Worker stopped; queued jobs remain durable.')
