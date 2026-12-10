"""Provision isolated real-backend E2E data, never an existing project database."""
import os
from pathlib import Path
import sys

database = Path(os.environ['COMMUNITY_E2E_DATABASE']).resolve()
if database.exists():
    raise RuntimeError('E2E setup requires a new database path')
os.environ['DATABASE_PATH'] = str(database)
os.environ.setdefault('DJANGO_DEBUG', 'true')
os.environ.setdefault('AI_PROVIDER', 'demo')
os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'config.settings')
sys.path.insert(0, str(Path(__file__).resolve().parents[3] / 'backend'))

import django
django.setup()
from django.core.management import call_command
from nexus.models import User, Repository, Graph
from nexus.services.ai import demo_graph

call_command('migrate', verbosity=0)
password = os.environ.get('COMMUNITY_E2E_PASSWORD', 'E2E-testing-2026!')
for name in ('alice', 'bob', 'admin'):
    user = User.objects.create_user(username='e2e-' + name, password=password, is_staff=name == 'admin')
    repository = Repository.objects.create(owner=user, name='E2E ' + name)
    if name == 'alice':
        item = demo_graph('E2E 原始图谱')
        Graph.objects.create(repository=repository, title=item['title'], summary=item['summary'], tags=item['tags'], content=item['graph'])
print('Isolated submission fixtures ready')
