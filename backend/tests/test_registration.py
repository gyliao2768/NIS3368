import json
from nexus.models import AuditLog, User
from .common import APICase


class RegistrationTests(APICase):
    def post_register(self, payload, origin='http://testserver'):
        headers = {'HTTP_ORIGIN': origin} if origin else {}
        return self.client.post('/api/auth/register', json.dumps(payload), content_type='application/json', **headers)

    def test_register_requires_same_origin_strong_password_and_approval_before_login(self):
        with self.settings(REGISTER_RATE_LIMIT=100):
            # Cross-origin rejected
            self.assertEqual(self.post_register({
                'username': 'newuser', 'password': 'Strong-Password-2026', 'password_confirm': 'Strong-Password-2026',
            }, origin='https://attacker.example').status_code, 403)

            # Weak / mismatched / reserved / extra fields rejected
            self.assertEqual(self.post_register({
                'username': 'newuser', 'password': '1234567890', 'password_confirm': '1234567890',
            }).status_code, 422)
            self.assertEqual(self.post_register({
                'username': 'newuser', 'password': 'Strong-Password-2026', 'password_confirm': 'Other-Password-2026',
            }).status_code, 422)
            self.assertEqual(self.post_register({
                'username': 'admin', 'password': 'Strong-Password-2026', 'password_confirm': 'Strong-Password-2026',
            }).status_code, 422)
            self.assertEqual(self.post_register({
                'username': 'newuser', 'password': 'Strong-Password-2026', 'password_confirm': 'Strong-Password-2026', 'is_staff': True,
            }).status_code, 422)

            # Valid registration creates inactive non-staff user and writes audit log
            res = self.post_register({
                'username': 'charlie', 'password': 'Strong-Password-2026', 'password_confirm': 'Strong-Password-2026',
            })
            self.assertEqual(res.status_code, 201, res.content)
            uid = res.json()['id']
            created = User.objects.get(pk=uid)
            self.assertFalse(created.is_active)
            self.assertFalse(created.is_staff)
            self.assertFalse(created.is_superuser)
            self.assertTrue(AuditLog.objects.filter(action='auth.register_requested', resource_id=uid).exists())

            # Cannot log in before admin approval
            login_before = self.client.post(
                '/api/auth/login',
                json.dumps({'username': 'charlie', 'password': 'Strong-Password-2026'}),
                content_type='application/json',
                HTTP_ORIGIN='http://testserver',
            )
            self.assertEqual(login_before.status_code, 401)

            # Duplicate username (case-insensitive) rejected
            self.assertEqual(self.post_register({
                'username': 'Charlie', 'password': 'Strong-Password-2026', 'password_confirm': 'Strong-Password-2026',
            }).status_code, 409)

            # Regular user cannot view or review registrations
            self.sign_in('alice')
            self.assertEqual(self.client.get('/api/admin/registrations').status_code, 403)
            self.assertEqual(self.send('POST', f'/api/admin/registrations/{uid}/review', {'decision': 'approved'}).status_code, 403)

            # Admin lists and approves
            self.sign_in('admin')
            pending = self.client.get('/api/admin/registrations').json()['items']
            self.assertEqual([item['username'] for item in pending], ['charlie'])
            approved = self.send('POST', f'/api/admin/registrations/{uid}/review', {'decision': 'approved'})
            self.assertEqual(approved.status_code, 200, approved.content)
            self.assertTrue(AuditLog.objects.filter(action='auth.register_approved', resource_id=uid).exists())

            # Now charlie can log in
            login_after = self.client.post(
                '/api/auth/login',
                json.dumps({'username': 'charlie', 'password': 'Strong-Password-2026'}),
                content_type='application/json',
                HTTP_ORIGIN='http://testserver',
            )
            self.assertEqual(login_after.status_code, 200)

    def test_reject_deletes_pending_user_and_rate_limit_blocks_abuse(self):
        res = self.post_register({
            'username': 'dave', 'password': 'Strong-Password-2026', 'password_confirm': 'Strong-Password-2026',
        })
        self.assertEqual(res.status_code, 201)
        uid = res.json()['id']

        self.sign_in('admin')
        rejected = self.send('POST', f'/api/admin/registrations/{uid}/review', {'decision': 'rejected', 'reason': '非本班同学'})
        self.assertEqual(rejected.status_code, 200)
        self.assertFalse(User.objects.filter(pk=uid).exists())
        self.assertTrue(AuditLog.objects.filter(action='auth.register_rejected', resource_id=uid).exists())

        with self.settings(REGISTER_RATE_LIMIT=2):
            first = self.post_register({'username': 'eve1', 'password': 'Strong-Password-2026', 'password_confirm': 'Strong-Password-2026'})
            self.assertEqual(first.status_code, 201)
            second = self.post_register({'username': 'eve2', 'password': 'Strong-Password-2026', 'password_confirm': 'Strong-Password-2026'})
            self.assertEqual(second.status_code, 429)
            self.assertTrue(AuditLog.objects.filter(action='auth.register_denied', result='denied').exists())
