import json
import uuid
from django.contrib.auth import get_user_model
from django.test import TestCase, Client, override_settings
from nexus.models import Repository, Snapshot, Topic
from nexus.services.ai import demo_graph
from nexus.services.snapshots import update_digest, approve, switch


@override_settings(AI_PROVIDER='demo', PASSWORD_HASHERS=['django.contrib.auth.hashers.MD5PasswordHasher'], APP_RATE_LIMIT=10000, LOGIN_RATE_LIMIT=10000, SECURE_SSL_REDIRECT=False, SESSION_COOKIE_SECURE=False)
class APICase(TestCase):
    @classmethod
    def setUpTestData(cls):
        User = get_user_model()
        cls.user = User.objects.create_user(username='alice', password='Test-passphrase-2026')
        cls.other = User.objects.create_user(username='bob', password='Test-passphrase-2026')
        cls.admin = User.objects.create_user(username='admin', password='Test-passphrase-2026', is_staff=True)
        cls.repository = Repository.objects.create(owner=cls.user, name='Alice Repository')
        cls.other_repository = Repository.objects.create(owner=cls.other, name='Bob Repository')
        cls.snapshot = Snapshot.objects.create()
        generated = demo_graph('核聚变')
        cls.topic = Topic.objects.create(snapshot=cls.snapshot, title=generated['title'], summary=generated['summary'], tags=generated['tags'], slug='fusion', category='science', content=generated['graph'])
        update_digest(cls.snapshot)
        approve(cls.snapshot, cls.snapshot.content_digest, cls.admin, 'setup')
        switch(cls.snapshot, None, cls.admin, 'setup')

    def setUp(self):
        self.client = Client(enforce_csrf_checks=True)
        self.csrf = None

    def sign_in(self, username='alice'):
        response = self.client.post('/api/auth/login', json.dumps({'username': username, 'password': 'Test-passphrase-2026'}), content_type='application/json', HTTP_ORIGIN='http://testserver')
        self.assertEqual(response.status_code, 200, response.content)
        self.csrf = response.json()['csrf_token']
        return response

    def send(self, method, path, body=None, key=None, **headers):
        kwargs = {'HTTP_ORIGIN': 'http://testserver', 'HTTP_X_CSRF_TOKEN': self.csrf or '', **headers}
        if key:
            kwargs['HTTP_IDEMPOTENCY_KEY'] = key
        if body is not None:
            kwargs.update(data=json.dumps(body), content_type='application/json')
        return getattr(self.client, method.lower())(path, **kwargs)

    def copy(self, repository=None):
        response = self.send('POST', f'/api/me/repositories/{(repository or self.repository).id}/graphs', {'public_topic_id': self.topic.topic_id, 'snapshot_id': self.snapshot.id}, key=str(uuid.uuid4()))
        self.assertEqual(response.status_code, 201, response.content)
        return response.json()
