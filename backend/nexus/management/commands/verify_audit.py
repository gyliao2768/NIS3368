from django.core.management.base import BaseCommand, CommandError
from nexus.services.audit import verify_audit


class Command(BaseCommand):
    help = 'Verify audit HMAC signatures and their chain'

    def handle(self, *args, **options):
        valid, row = verify_audit()
        if not valid:
            raise CommandError(f'Audit chain invalid at {row}')
        self.stdout.write(self.style.SUCCESS('Audit signatures and chain are valid'))
