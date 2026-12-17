from copy import deepcopy
import importlib
import uuid
from types import SimpleNamespace
from unittest.mock import patch
from django.apps import apps
from django.db import connection
from django.test import override_settings
from nexus.models import Graph, Publication, PublicationRevision, PublicationSubmission, Snapshot, Topic
from nexus.services.audit import verify_audit
from .common import APICase


@override_settings(SUBMISSION_RATE_LIMIT=1000)
class SubmissionWorkflow(APICase):
    def submit(self, graph=None, key=None, **overrides):
        graph = graph or self.copy()
        return self.send('POST', f"/api/me/graphs/{graph['graph_id']}/submissions", {
            'expected_version': graph['version'], 'category': 'science', 'confirm_submission': True, **overrides,
        }, key=key or str(uuid.uuid4()))

    def review(self, row, decision='approved', key=None, **overrides):
        return self.send('POST', f"/api/admin/submissions/{row['id']}/review", {
            'expected_digest': row['digest'], 'decision': decision, 'comment': '逐项检查完成', **overrides,
        }, key=key or str(uuid.uuid4()))

    def draft(self):
        response = self.send('POST', '/api/admin/snapshots', {}, key=str(uuid.uuid4()))
        self.assertEqual(response.status_code, 201, response.content)
        return response.json()['snapshot']

    def include(self, row, snapshot, key=None, **overrides):
        return self.send('POST', f"/api/admin/snapshots/{snapshot['id']}/submissions", {
            'submission_id': row['id'], 'expected_submission_digest': row['digest'],
            'expected_digest': snapshot['content_digest'], **overrides,
        }, key=key or str(uuid.uuid4()))

    def test_delete_unpublished_snapshot_releases_submission(self):
        self.sign_in()
        row = self.submit().json()
        self.sign_in('admin')
        self.assertEqual(self.review(row).status_code, 200)
        draft = self.draft()
        included = self.include(row, draft)
        self.assertEqual(included.status_code, 201, included.content)
        digest = included.json()['snapshot']['content_digest']
        url = f"/api/admin/snapshots/{draft['id']}"
        approved = self.send('POST', f'{url}/approve', {'expected_digest': digest})
        self.assertEqual(approved.status_code, 200, approved.content)
        self.assertEqual(self.send('DELETE', f'{url}?expected_status=draft&expected_digest={digest}').status_code, 409)
        self.assertEqual(self.send('DELETE', f'{url}?expected_status=approved&expected_digest={digest}').status_code, 200)
        self.assertFalse(Snapshot.objects.filter(pk=draft['id']).exists())
        submission = PublicationSubmission.objects.get(pk=row['id'])
        self.assertEqual(submission.status, 'approved')
        self.assertIsNone(submission.included_snapshot_id)
        self.assertIsNone(submission.included_topic_id)
        self.assertEqual(self.include(row, self.draft()).status_code, 201)
        public = f'/api/admin/snapshots/{self.snapshot.id}'
        self.assertEqual(self.send('DELETE', f'{public}?expected_status=approved&expected_digest={self.snapshot.content_digest}').status_code, 409)
        self.assertEqual(self.client.get('/api/topics').json()['snapshot_id'], self.snapshot.id)

    def test_delete_empty_draft_and_protect_archived_snapshot(self):
        self.sign_in('admin')
        draft = self.draft()
        url = f"/api/admin/snapshots/{draft['id']}?expected_status=draft&expected_digest="
        self.assertEqual(self.send('DELETE', url + 'stale').status_code, 409)
        self.assertEqual(self.send('DELETE', url + draft['content_digest']).status_code, 200)
        self.snapshot.status = 'archived'
        self.snapshot.save(update_fields=['status'])
        archived = f'/api/admin/snapshots/{self.snapshot.id}'
        self.assertEqual(self.send('DELETE', f'{archived}?expected_status=approved&expected_digest={self.snapshot.content_digest}').status_code, 409)

    def test_full_review_include_edit_publish_copy_and_rollback(self):
        self.sign_in()
        source = self.copy()
        before_topics = self.client.get('/api/topics').json()
        submitted = self.submit(source)
        self.assertEqual(submitted.status_code, 201, submitted.content)
        row = submitted.json()
        self.assertEqual(row['status'], 'pending')
        self.assertEqual(self.client.get('/api/topics').json(), before_topics)
        self.send('PATCH', '/api/me/graphs/' + source['graph_id'], {
            'expected_version': 1, 'operations': [{'op': 'set_metadata', 'title': '私有原图之后的修改'}],
        })
        self.assertEqual(self.client.get('/api/me/submissions').json()['items'][0]['payload'], row['payload'])
        self.sign_in('admin')
        admin_row = self.client.get('/api/admin/submissions').json()['items'][0]
        self.assertNotIn('source_graph_id', admin_row)
        self.assertEqual(admin_row['payload'], row['payload'])
        self.assertEqual(self.client.get('/api/me/graphs/' + source['graph_id']).status_code, 404)
        approved = self.review(row)
        self.assertEqual(approved.status_code, 200, approved.content)
        self.assertEqual(approved.json()['status'], 'approved')
        self.assertEqual(self.client.get('/api/topics').json(), before_topics)
        draft = self.draft()
        included = self.include(row, draft)
        self.assertEqual(included.status_code, 201, included.content)
        data = included.json()
        self.assertEqual(data['submission']['status'], 'included')
        self.assertEqual(self.client.get('/api/topics').json(), before_topics)
        topic_id = data['topic']['id']
        self.assertEqual(self.client.get('/api/topics/' + topic_id).status_code, 404)
        self.assertEqual(data['topic']['title'], row['payload']['title'])
        edited = self.send('PATCH', f"/api/admin/snapshots/{draft['id']}/topics/{topic_id}", {
            'expected_digest': data['snapshot']['content_digest'], 'changes': {'title': '管理员编辑后的公共主题'},
        }).json()
        digest = edited['snapshot']['content_digest']
        self.assertEqual(self.send('POST', f"/api/admin/snapshots/{draft['id']}/approve", {'expected_digest': digest}).status_code, 200)
        self.assertEqual(self.send('POST', f"/api/admin/snapshots/{draft['id']}/publish", {
            'expected_digest': digest, 'expected_active_snapshot_id': self.snapshot.id,
        }).status_code, 200)
        public = self.client.get('/api/topics/' + topic_id).json()
        self.assertEqual(public['topic']['title'], '管理员编辑后的公共主题')
        self.assertEqual(public['topic']['submission_origin']['author']['id'], self.user.id)
        self.assertNotIn('source_graph_id', public['topic'])
        self.sign_in('bob')
        copied = self.send('POST', f'/api/me/repositories/{self.other_repository.id}/graphs', {
            'public_topic_id': topic_id, 'snapshot_id': draft['id'],
        }, key=str(uuid.uuid4()))
        self.assertEqual(copied.status_code, 201, copied.content)
        self.assertEqual(copied.json()['version'], 1)
        self.send('PATCH', '/api/me/graphs/' + copied.json()['graph_id'], {
            'expected_version': 1, 'operations': [{'op': 'set_metadata', 'title': 'Bob 的独立编辑'}],
        })
        self.assertEqual(self.client.get('/api/topics/' + topic_id).json()['topic']['title'], '管理员编辑后的公共主题')
        self.assertEqual(Graph.objects.get(pk=source['graph_id']).title, '私有原图之后的修改')
        self.sign_in('admin')
        self.assertEqual(self.send('POST', f'/api/admin/snapshots/{self.snapshot.id}/rollback', {
            'expected_active_snapshot_id': draft['id'], 'reason': '验证投稿快照回滚',
        }).status_code, 200)
        self.assertEqual(self.client.get('/api/topics/' + topic_id).status_code, 404)
        self.sign_in('bob')
        self.assertEqual(self.client.get('/api/me/graphs/' + copied.json()['graph_id']).json()['title'], 'Bob 的独立编辑')
        self.assertTrue(verify_audit()[0])

    def test_every_resubmission_requires_a_new_review(self):
        self.sign_in()
        graph = self.copy()
        first = self.submit(graph).json()
        self.sign_in('admin')
        rejected = self.review(first, 'changes_requested', comment='请补充来源')
        self.assertEqual(rejected.json()['status'], 'changes_requested')
        self.assertEqual(self.review(first).json()['code'], 'INVALID_SUBMISSION_STATE')
        self.assertEqual(self.include(first, self.draft()).json()['code'], 'INVALID_SUBMISSION_STATE')
        self.sign_in()
        graph['version'] = 2
        self.send('PATCH', '/api/me/graphs/' + graph['graph_id'], {
            'expected_version': 1, 'operations': [{'op': 'set_metadata', 'title': '修改后重新投稿'}],
        })
        second = self.submit(graph).json()
        self.assertNotEqual(first['id'], second['id'])
        self.assertEqual(second['status'], 'pending')
        old = PublicationSubmission.objects.get(pk=first['id'])
        self.assertEqual(old.payload, first['payload'])
        self.assertEqual(old.review_comment, '请补充来源')
        self.assertEqual(PublicationSubmission.objects.count(), 2)

    def test_permissions_csrf_and_private_review_scope(self):
        self.sign_in()
        source = self.copy()
        row = self.submit(source).json()
        self.sign_in('bob')
        self.assertEqual(self.submit(source).status_code, 404)
        self.assertEqual(self.client.get('/api/me/submissions').json()['items'], [])
        self.assertEqual(self.client.get('/api/admin/submissions').status_code, 403)
        self.assertEqual(self.review(row).status_code, 403)
        self.assertEqual(self.send('POST', '/api/admin/snapshots', {}, key=str(uuid.uuid4())).status_code, 403)
        self.sign_in('admin')
        self.assertEqual(self.submit(source).status_code, 404)
        self.assertEqual(self.client.get('/api/me/graphs/' + source['graph_id']).status_code, 404)
        self.assertEqual(self.client.get('/api/admin/submissions').status_code, 200)
        self.assertEqual(self.send('POST', f"/api/admin/submissions/{row['id']}/review", {
            'expected_digest': row['digest'], 'decision': 'approved',
        }, key=str(uuid.uuid4()), HTTP_X_CSRF_TOKEN='').status_code, 403)
        self.client.logout()
        self.csrf = None
        self.assertEqual(self.client.get('/api/me/submissions').status_code, 401)
        self.assertEqual(self.submit(source).status_code, 401)

    def test_old_community_routes_cannot_bypass_review(self):
        self.sign_in()
        source = self.copy()
        for method, path, body in [
            ('GET', '/api/publications', None),
            ('GET', '/api/publications/legacy/graph', None),
            ('POST', '/api/me/graphs/' + source['graph_id'] + '/publications', {'expected_graph_version': 1, 'category': 'science', 'confirm_public': True}),
            ('POST', '/api/me/repositories/' + self.repository.id + '/forks', {'publication_id': 'legacy', 'publication_version': 1}),
        ]:
            self.assertEqual(self.send(method, path, body, key=str(uuid.uuid4())).status_code, 404)
        self.assertEqual(Publication.objects.count(), 0)
        self.assertEqual(PublicationSubmission.objects.count(), 0)

    def test_idempotent_submit_review_include_and_state_conflicts(self):
        self.sign_in()
        graph = self.copy()
        key = str(uuid.uuid4())
        first = self.submit(graph, key=key).json()
        self.assertEqual(self.submit(graph, key=key).json(), first)
        self.assertEqual(self.submit(graph, key=key, category='technology').json()['code'], 'IDEMPOTENCY_CONFLICT')
        self.assertEqual(self.submit(graph, expected_version=99).json()['code'], 'VERSION_CONFLICT')
        self.sign_in('admin')
        key = str(uuid.uuid4())
        reviewed = self.review(first, key=key)
        self.assertEqual(self.review(first, key=key).json(), reviewed.json())
        self.assertEqual(self.review(first, 'rejected').json()['code'], 'INVALID_SUBMISSION_STATE')
        draft = self.draft()
        key = str(uuid.uuid4())
        included = self.include(first, draft, key=key)
        self.assertEqual(included.status_code, 201, included.content)
        self.assertEqual(self.include(first, draft, key=key).json(), included.json())
        self.assertEqual(Topic.objects.filter(snapshot_id=draft['id']).count(), 1)
        self.assertEqual(self.include(first, included.json()['snapshot']).json()['code'], 'INVALID_SUBMISSION_STATE')

    def test_pending_rejected_and_tampered_candidates_cannot_be_included(self):
        self.sign_in()
        row = self.submit().json()
        self.sign_in('admin')
        draft = self.draft()
        self.assertEqual(self.include(row, draft).json()['code'], 'INVALID_SUBMISSION_STATE')
        self.assertEqual(self.review(row, expected_digest='0' * 64).json()['code'], 'DIGEST_MISMATCH')
        self.assertEqual(self.review(row, 'rejected', comment='').status_code, 422)
        candidate = PublicationSubmission.objects.get(pk=row['id'])
        candidate.payload['title'] = '数据库内容被篡改'
        candidate.save()
        self.assertEqual(self.review(row).json()['code'], 'DIGEST_MISMATCH')
        candidate.payload = row['payload']
        candidate.save()
        self.assertEqual(self.review(row, 'rejected').status_code, 200)
        self.assertEqual(self.include(row, draft).json()['code'], 'INVALID_SUBMISSION_STATE')

    def test_inclusion_checks_both_digests_and_draft_state(self):
        self.sign_in()
        row = self.submit().json()
        self.sign_in('admin')
        self.review(row)
        draft = self.draft()
        self.assertEqual(self.include(row, draft, expected_digest='0' * 64).json()['code'], 'DIGEST_MISMATCH')
        self.assertEqual(self.include(row, draft, expected_submission_digest='0' * 64).json()['code'], 'DIGEST_MISMATCH')
        self.assertEqual(self.include(row, {'id': self.snapshot.id, 'content_digest': self.snapshot.content_digest}).json()['code'], 'INVALID_SNAPSHOT_STATE')
        self.assertEqual(PublicationSubmission.objects.get(pk=row['id']).status, 'approved')
        self.assertEqual(Topic.objects.filter(snapshot_id=draft['id']).count(), 0)

    def test_deleting_private_source_preserves_candidate_and_review(self):
        self.sign_in()
        graph = self.copy()
        row = self.submit(graph).json()
        self.send('DELETE', f"/api/me/graphs/{graph['graph_id']}?expected_version=1")
        listed = self.client.get('/api/me/submissions').json()['items'][0]
        self.assertIsNone(listed['source_graph_id'])
        self.assertEqual(listed['payload'], row['payload'])
        self.sign_in('admin')
        self.assertEqual(self.review(row).status_code, 200)
        self.assertEqual(self.include(row, self.draft()).status_code, 201)

    def test_validation_node_limit_and_quotas(self):
        self.sign_in()
        graph = self.copy()
        for invalid in ({'confirm_submission': False}, {'confirm_submission': 1}, {'category': 'unknown'}, {'owner_id': self.other.id}, {'cover_url': 'http://example.org'}):
            self.assertEqual(self.submit(graph, **invalid).status_code, 422)
        with self.settings(SUBMISSION_RATE_LIMIT=0):
            self.assertEqual(self.submit(graph).status_code, 429)
        with self.settings(MAX_SUBMISSIONS=0):
            self.assertEqual(self.submit(graph).status_code, 429)
        saved = Graph.objects.get(pk=graph['graph_id'])
        template = saved.content['nodes'][0]
        saved.content = {'nodes': [{**template, 'id': str(i), 'source_ids': [], 'evidence_status': 'insufficient'} for i in range(51)], 'edges': [], 'sources': []}
        saved.save()
        self.assertEqual(self.client.get('/api/me/graphs/' + saved.id).status_code, 200)  # No legacy truncation.
        self.assertEqual(self.submit(graph).json()['code'], 'GRAPH_NODE_LIMIT')
        self.assertEqual(PublicationSubmission.objects.count(), 0)

    def test_audit_failure_rolls_back_review_and_inclusion(self):
        self.sign_in()
        graph = self.copy()
        with patch('nexus.services.submissions.audit', side_effect=RuntimeError('audit failure')):
            self.assertEqual(self.submit(graph).status_code, 500)
        self.assertEqual(PublicationSubmission.objects.count(), 0)
        row = self.submit(graph).json()
        self.sign_in('admin')
        with patch('nexus.services.submissions.audit', side_effect=RuntimeError('audit failure')):
            self.assertEqual(self.review(row).status_code, 500)
        self.assertEqual(PublicationSubmission.objects.get(pk=row['id']).status, 'pending')
        self.review(row)
        draft = self.draft()
        with patch('nexus.services.submissions.audit', side_effect=RuntimeError('audit failure')):
            self.assertEqual(self.include(row, draft).status_code, 500)
        self.assertEqual(PublicationSubmission.objects.get(pk=row['id']).status, 'approved')
        self.assertEqual(Topic.objects.filter(snapshot_id=draft['id']).count(), 0)
        self.assertEqual(Snapshot.objects.get(pk=draft['id']).content_digest, draft['content_digest'])

    def test_legacy_active_latest_only_migrates_to_pending_without_data_loss(self):
        self.sign_in()
        graph = Graph.objects.get(pk=self.copy()['graph_id'])
        pub = Publication.objects.create(author=self.user, source_graph=graph, latest_version=2)
        for version in (1, 2):
            PublicationRevision.objects.create(publication=pub, version=version, source_graph_version=graph.version,
                title='历史作品 v' + str(version), summary='', tags=[], category='science', content=deepcopy(graph.content),
                generated_at=graph.generated_at, content_digest='a' * 64)
        for status in ('withdrawn', 'hidden'):
            old = Publication.objects.create(author=self.user, status=status)
            PublicationRevision.objects.create(publication=old, version=1, source_graph_version=1, title=status,
                summary='', tags=[], category='science', content=graph.content, generated_at=graph.generated_at, content_digest='b' * 64)
        migration = importlib.import_module('nexus.migrations.0005_import_active_community_submissions')
        migration.import_active(apps, SimpleNamespace(connection=connection))
        migration.import_active(apps, SimpleNamespace(connection=connection))
        self.assertEqual(PublicationRevision.objects.count(), 4)
        self.assertEqual(PublicationSubmission.objects.count(), 1)
        row = PublicationSubmission.objects.get()
        self.assertEqual(row.payload['title'], '历史作品 v2')
        self.assertEqual(row.status, 'pending')
        self.assertTrue(verify_audit()[0])
        self.assertEqual(self.client.get('/api/publications/' + pub.id).status_code, 404)

    def test_lists_validate_status_and_paginate(self):
        self.sign_in()
        graph = self.copy()
        self.assertEqual(self.submit(graph).status_code, 201)
        duplicate = self.submit(graph)
        self.assertEqual(duplicate.status_code, 409)
        self.assertEqual(duplicate.json()['code'], 'DUPLICATE_SUBMISSION')
        self.assertEqual(self.submit(self.copy()).status_code, 201)
        first = self.client.get('/api/me/submissions?limit=1').json()
        self.assertIsNotNone(first['next_cursor'])
        self.assertTrue(first['categories'])
        second = self.client.get('/api/me/submissions', {'limit': 1, 'cursor': first['next_cursor']}).json()
        self.assertNotEqual(first['items'][0]['id'], second['items'][0]['id'])
        self.assertEqual(self.client.get('/api/me/submissions?status=active').status_code, 422)
        self.assertEqual(self.client.get('/api/me/submissions?status=approved').json()['items'], [])

    def test_oversized_legacy_submission_reports_actual_limit_without_changing_copy(self):
        self.sign_in()
        row = self.submit().json()
        saved = PublicationSubmission.objects.get(pk=row['id'])
        original = deepcopy(saved.payload)
        template = original['graph']['nodes'][0]
        original['graph'] = {'nodes': [{**template, 'id': str(i), 'source_ids': [], 'evidence_status': 'insufficient'} for i in range(59)], 'edges': [], 'sources': []}
        from nexus.services.submissions import digest
        saved.payload = original
        saved.digest = digest(original, saved.source_version)
        saved.save()
        row['digest'] = saved.digest
        self.sign_in('admin')
        response = self.review(row)
        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json()['code'], 'GRAPH_NODE_LIMIT')
        self.assertIn('59', response.json()['message'])
        self.assertIn('50', response.json()['message'])
        self.assertEqual(response.json()['details']['node_count'], 59)
        self.assertEqual(response.json()['details']['max_nodes'], 50)
        self.assertNotIn('input', response.json()['details']['fields'][0])
        saved.refresh_from_db()
        self.assertEqual(saved.status, 'pending')
        self.assertEqual(saved.payload, original)
