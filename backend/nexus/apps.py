from django.apps import AppConfig
from django.db.backends.signals import connection_created


def configure_sqlite(sender, connection, **kwargs):
    if connection.vendor == 'sqlite' and connection.settings_dict['NAME'] != ':memory:':
        with connection.cursor() as cursor:
            cursor.execute('PRAGMA journal_mode=WAL')
            cursor.execute('PRAGMA synchronous=NORMAL')


class NexusConfig(AppConfig):
    name = 'nexus'

    def ready(self):
        connection_created.connect(configure_sqlite, dispatch_uid='nexus.sqlite.wal')
