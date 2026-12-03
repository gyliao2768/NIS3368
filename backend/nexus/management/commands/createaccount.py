import getpass
import os
from django.contrib.auth import get_user_model
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction


class Command(BaseCommand):
    help = 'Provision a user or administrator (password from prompt or NEXUS_ACCOUNT_PASSWORD)'

    def add_arguments(self, parser):
        parser.add_argument('username')
        parser.add_argument('--admin', action='store_true')

    def handle(self, *args, **options):
        username = options['username'].strip()
        if not 1 <= len(username) <= 64:
            raise CommandError('Username must contain 1–64 characters')
        password = os.getenv('NEXUS_ACCOUNT_PASSWORD') or getpass.getpass('Password: ')
        User = get_user_model()
        if User.objects.filter(username=username).exists():
            raise CommandError('Account already exists; use changepassword to reset credentials')
        user = User(username=username, is_staff=options['admin'])
        try:
            validate_password(password, user)
        except ValidationError as exc:
            raise CommandError('; '.join(exc.messages)) from None
        with transaction.atomic():
            user.set_password(password)
            user.save()
        self.stdout.write(self.style.SUCCESS(f'Created {user.role} account: {username}'))
