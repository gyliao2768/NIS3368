from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from nexus.models import Snapshot, Topic
from nexus.services.ai import demo_graph
from nexus.services.demo_content import add_demo_branches
from nexus.services.snapshots import update_digest


class Command(BaseCommand):
    help = 'Create an explicitly marked offline draft snapshot; approve/publish through the API'

    def handle(self, *args, **options):
        if settings.AI_PROVIDER != 'demo':
            raise CommandError('Set AI_PROVIDER=demo explicitly before generating demo fixtures')
        with transaction.atomic():
            row = Snapshot.objects.create(mode='collect')
            for index, title in enumerate(settings.AI_REFRESH_TOPICS):
                item = demo_graph(title)
                Topic.objects.create(snapshot=row, slug=f'demo-{index+1}', title=title, summary=item['summary'], category='science', tags=item['tags'], content=add_demo_branches(item['graph']))
            update_digest(row)
        self.stdout.write(self.style.SUCCESS(f'Draft snapshot: {row.id}\nDigest: {row.content_digest}\nApprove and publish with an administrator session.'))
