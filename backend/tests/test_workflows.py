import uuid
from django.core.management import call_command
from django.utils import timezone
from nexus.models import Graph, Job, Snapshot, Topic, Approval, IdempotencyRecord
from nexus.services import snapshots as service
from nexus.services.audit import verify_audit
from .common import APICase


class PublicAPI(APICase):
    def test_health_topics_detail_and_graph_contract(self):
        response = self.client.get('/api/health')
        self.assertEqual(response.json()['status'], 'ok')
        response = self.client.get('/api/topics')
        self.assertEqual(response.json()['snapshot_id'], self.snapshot.id)
        self.assertEqual(response.json()['categories'][0]['id'], 'science')
        detail = self.client.get(f'/api/topics/{self.topic.topic_id}').json()
        self.assertIn('related_topics', detail)
        graph = self.client.get(f'/api/topics/{self.topic.topic_id}/graph').json()
        self.assertEqual(graph['mode'], 'snapshot')
        self.assertIsNone(graph['graph_id'])
        self.assertIsNone(graph['version'])
        self.assertEqual(len(graph['nodes']), 8)

    def test_empty_install_health_is_degraded(self):
        Snapshot.objects.filter(pk=self.snapshot.pk).update(status='archived')
        response = self.client.get('/api/health')
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()['status'], 'degraded')
        listing = self.client.get('/api/topics').json()
        self.assertEqual(listing['items'], [])
        self.assertIsNone(listing['snapshot_id'])

    def test_public_snapshot_filter_and_invalid_query(self):
        response = self.client.get(f'/api/topics/{self.topic.topic_id}?snapshot_id=old')
        self.assertEqual(response.status_code, 409)
        self.assertEqual(self.client.get('/api/topics?category=unknown').json()['items'], [])
        self.assertEqual(self.client.get('/api/topics?limit=0').status_code, 422)
        self.assertEqual(self.client.get('/api/topics?q=').status_code, 422)
        self.assertEqual(self.client.get('/api/topics?cursor=forged').json()['code'], 'INVALID_CURSOR')

    def test_recommendations_exclude_input_and_use_tags(self):
        other = Topic.objects.create(snapshot=self.snapshot, slug='robot', title='机器人', summary='', category='technology', tags=['演示'], content=self.topic.content)
        response = self.client.get('/api/recommendations', {'topic_ids': self.topic.topic_id})
        self.assertEqual(response.json()['items'][0]['topic']['id'], other.topic_id)
        self.assertEqual(self.client.get('/api/recommendations').status_code, 422)

    def test_cursor_is_bound_to_filter_and_snapshot(self):
        Topic.objects.create(snapshot=self.snapshot, slug='other', title='Other', summary='', category='science', tags=[], content=self.topic.content)
        first = self.client.get('/api/topics?limit=1').json()
        cursor = first['next_cursor']
        self.assertIsNotNone(cursor)
        second = self.client.get('/api/topics', {'limit': 1, 'cursor': cursor})
        self.assertEqual(len(second.json()['items']), 1)
        self.assertNotEqual(first['items'][0]['id'], second.json()['items'][0]['id'])
        self.assertEqual(self.client.get('/api/topics', {'cursor': cursor, 'q': 'other'}).status_code, 422)
        Snapshot.objects.filter(pk=self.snapshot.id).update(status='archived')
        self.assertEqual(self.client.get('/api/topics', {'cursor': cursor}).status_code, 422)


class PrivateWorkflow(APICase):
    def test_repository_create_list_and_case_insensitive_uniqueness(self):
        self.sign_in()
        created = self.send('POST', '/api/me/repositories', {'name': '  My Notes  '})
        self.assertEqual(created.status_code, 201)
        self.assertEqual(created.json()['name'], 'My Notes')
        self.assertEqual(created.json()['visibility'], 'private')
        self.assertEqual(self.send('POST', '/api/me/repositories', {'name': 'my notes'}).status_code, 409)
        self.assertEqual(len(self.client.get('/api/me/repositories').json()['items']), 2)

    def test_copy_edit_delete_and_export(self):
        self.sign_in()
        copied = self.copy()
        graph_id = copied['graph_id']
        self.assertEqual(copied['topic_id'], self.topic.topic_id)
        self.assertEqual(copied['version'], 1)
        updated = self.send('PATCH', f'/api/me/graphs/{graph_id}', {'expected_version': 1, 'operations': [{'op': 'set_metadata', 'title': '私有修改'}]})
        self.assertEqual(updated.status_code, 200, updated.content)
        self.assertEqual(updated.json()['version'], 2)
        self.assertEqual(self.client.get(f'/api/topics/{self.topic.topic_id}/graph').json()['title'], self.topic.title)
        self.assertEqual(self.client.get(f'/api/me/graphs/{graph_id}').json()['title'], '私有修改')
        listing = self.client.get(f'/api/me/repositories/{self.repository.id}/graphs?q=私有').json()
        self.assertEqual(listing['items'][0]['node_count'], 8)
        conflict = self.send('DELETE', f'/api/me/graphs/{graph_id}?expected_version=1')
        self.assertEqual(conflict.json()['details']['current_version'], 2)
        deleted = self.send('DELETE', f'/api/me/graphs/{graph_id}?expected_version=2')
        self.assertEqual(deleted.status_code, 204)
        self.assertEqual(deleted.content, b'')
        self.assertEqual(self.client.get(f'/api/me/graphs/{graph_id}').status_code, 404)
        self.assertTrue(verify_audit()[0])

    def test_invalid_graph_edit_rolls_back_metadata_and_version(self):
        self.sign_in()
        copied = self.copy()
        edge = {'id': 'bad', 'source_node_id': 'missing', 'target_node_id': copied['nodes'][0]['id'], 'relation': 'link', 'description': '', 'source_ids': [], 'evidence_status': 'insufficient'}
        response = self.send('PATCH', f"/api/me/graphs/{copied['graph_id']}", {'expected_version': 1, 'operations': [{'op': 'set_metadata', 'title': 'Should rollback'}, {'op': 'upsert_edge', 'edge': edge}]})
        self.assertEqual(response.json()['code'], 'INVALID_GRAPH')
        row = Graph.objects.get(pk=copied['graph_id'])
        self.assertEqual(row.version, 1)
        self.assertEqual(row.title, copied['title'])

    def test_remove_node_also_removes_incident_edges(self):
        self.sign_in()
        copied = self.copy()
        response = self.send('PATCH', f"/api/me/graphs/{copied['graph_id']}", {'expected_version': 1, 'operations': [{'op': 'remove_node', 'node_id': copied['nodes'][0]['id']}]})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()['edges'], [])

    def test_copy_idempotency_and_conflict(self):
        self.sign_in()
        key = str(uuid.uuid4())
        url = f'/api/me/repositories/{self.repository.id}/graphs'
        data = {'public_topic_id': self.topic.topic_id, 'snapshot_id': self.snapshot.id}
        first = self.send('POST', url, data, key=key)
        replay = self.send('POST', url, data, key=key)
        self.assertEqual(first.json(), replay.json())
        self.assertEqual(Graph.objects.count(), 1)
        self.assertEqual(first['Location'], replay['Location'])
        # Valid but different input on the same route is a conflict.
        other = Topic.objects.create(snapshot=self.snapshot, slug='second', title='Second', summary='', category='science', tags=[], content=self.topic.content)
        conflict = self.send('POST', url, {**data, 'public_topic_id': other.topic_id}, key=key)
        self.assertEqual(conflict.json()['code'], 'IDEMPOTENCY_CONFLICT')

    def test_generate_queue_poll_and_worker_success(self):
        self.sign_in()
        body = {'repository_id': self.repository.id, 'topic': '量子计算'}
        key = str(uuid.uuid4())
        response = self.send('POST', '/api/graphs/generate', body, key=key)
        self.assertEqual(response.status_code, 202, response.content)
        self.assertEqual(response.json()['status'], 'queued')
        self.assertEqual(self.send('POST', '/api/graphs/generate', body, key=key).json(), response.json())
        duplicate = self.send('POST', '/api/graphs/generate', body, key=str(uuid.uuid4()))
        self.assertEqual(duplicate.json()['code'], 'JOB_ALREADY_RUNNING')
        url = response.json()['status_url']
        self.assertEqual(self.client.get(url).json()['status'], 'queued')
        call_command('runworker', once=True, verbosity=0)
        finished = self.client.get(url).json()
        self.assertEqual(finished['status'], 'succeeded', finished)
        self.assertIsNone(finished['poll_after_ms'])
        graph = self.client.get('/api/me/graphs/' + finished['result']['graph_id']).json()
        self.assertEqual(graph['version'], 1)
        self.assertIsNone(graph['topic_id'])
        self.assertIn('离线演示', graph['summary'])

    def test_expand_versions_replay_and_duplicate_noop(self):
        self.sign_in()
        copied = self.copy()
        payload = {'graph_id': copied['graph_id'], 'node_id': copied['nodes'][0]['id'], 'expected_version': 1}
        key = str(uuid.uuid4())
        first = self.send('POST', '/api/graphs/expand', payload, key=key)
        self.assertEqual(first.status_code, 200, first.content)
        self.assertEqual(first.json()['base_version'], 1)
        self.assertEqual(first.json()['version'], 2)
        self.assertGreater(len(first.json()['nodes']), 0)
        self.assertEqual(self.send('POST', '/api/graphs/expand', payload, key=key).json(), first.json())
        duplicate = self.send('POST', '/api/graphs/expand', {**payload, 'expected_version': 2}, key=str(uuid.uuid4()))
        self.assertEqual(duplicate.status_code, 200, duplicate.content)
        self.assertEqual(duplicate.json()['nodes'], [])
        self.assertEqual(duplicate.json()['version'], 2)


class AdminWorkflow(APICase):
    def clone_draft(self):
        response = self.send('POST', '/api/admin/refresh', {'mode': 'clone', 'base_snapshot_id': self.snapshot.id}, key=str(uuid.uuid4()))
        self.assertEqual(response.status_code, 202, response.content)
        call_command('runworker', once=True, verbosity=0)
        result = self.client.get(response.json()['status_url']).json()
        self.assertEqual(result['status'], 'succeeded', result)
        return self.client.get('/api/admin/snapshots/' + result['result']['snapshot_id']).json()['snapshot']

    def test_clone_edit_approve_publish_rollback_and_audit(self):
        self.sign_in('admin')
        draft = self.clone_draft()
        preview = self.client.get('/api/admin/snapshots/' + draft['id'], {'topic_id': self.topic.topic_id}).json()
        self.assertEqual(preview['graph']['mode'], 'snapshot')
        url = f"/api/admin/snapshots/{draft['id']}/topics/{self.topic.topic_id}"
        changed = self.send('PATCH', url, {'expected_digest': draft['content_digest'], 'changes': {'title': '核聚变新版', 'cover_url': None}})
        self.assertEqual(changed.status_code, 200, changed.content)
        digest = changed.json()['snapshot']['content_digest']
        self.assertNotEqual(digest, draft['content_digest'])
        self.assertEqual(self.send('PATCH', url, {'expected_digest': draft['content_digest'], 'changes': {'title': 'Stale'}}).json()['code'], 'DIGEST_MISMATCH')
        approved = self.send('POST', f"/api/admin/snapshots/{draft['id']}/approve", {'expected_digest': digest})
        self.assertEqual(approved.json()['snapshot']['status'], 'approved')
        locked = self.send('PATCH', url, {'expected_digest': digest, 'changes': {'title': 'Locked'}})
        self.assertEqual(locked.json()['code'], 'INVALID_SNAPSHOT_STATE')
        published = self.send('POST', f"/api/admin/snapshots/{draft['id']}/publish", {'expected_digest': digest, 'expected_active_snapshot_id': self.snapshot.id})
        self.assertEqual(published.status_code, 200, published.content)
        self.assertEqual(self.client.get(f'/api/topics/{self.topic.topic_id}').json()['topic']['title'], '核聚变新版')
        rollback = self.send('POST', f'/api/admin/snapshots/{self.snapshot.id}/rollback', {'expected_active_snapshot_id': draft['id'], 'reason': '验证回滚'})
        self.assertEqual(rollback.status_code, 200, rollback.content)
        self.assertEqual(rollback.json()['active_snapshot_id'], self.snapshot.id)
        logs = self.client.get('/api/admin/audit-logs?action=snapshot.publish').json()['items']
        self.assertTrue(logs)
        self.assertTrue(verify_audit()[0])
        self.assertEqual(self.client.get('/api/admin/status').status_code, 200)
        self.assertEqual(self.client.get('/api/admin/snapshots').status_code, 200)

    def test_create_delete_topic_updates_digest_and_count(self):
        self.sign_in('admin')
        draft = self.clone_draft()
        body = {'expected_digest': draft['content_digest'], 'topic': {'slug': 'new-topic', 'title': 'New Topic', 'summary': '', 'category': 'science', 'tags': [], 'graph': self.topic.content}}
        response = self.send('POST', f"/api/admin/snapshots/{draft['id']}/topics", body)
        self.assertEqual(response.status_code, 201, response.content)
        self.assertEqual(response.json()['snapshot']['topic_count'], 2)
        topic_id = response.json()['topic']['id']
        digest = response.json()['snapshot']['content_digest']
        deleted = self.send('DELETE', f"/api/admin/snapshots/{draft['id']}/topics/{topic_id}?expected_digest={digest}")
        self.assertEqual(deleted.status_code, 200)
        self.assertEqual(deleted.json()['snapshot']['topic_count'], 1)

    def test_empty_draft_and_invalid_approval_signature(self):
        self.sign_in('admin')
        empty = Snapshot.objects.create()
        service.update_digest(empty)
        response = self.send('POST', f'/api/admin/snapshots/{empty.id}/approve', {'expected_digest': empty.content_digest})
        self.assertEqual(response.json()['code'], 'INVALID_GRAPH')
        draft = self.clone_draft()
        self.send('POST', f"/api/admin/snapshots/{draft['id']}/approve", {'expected_digest': draft['content_digest']})
        Approval.objects.filter(snapshot_id=draft['id']).update(signature='0'*64)
        response = self.send('POST', f"/api/admin/snapshots/{draft['id']}/publish", {'expected_digest': draft['content_digest'], 'expected_active_snapshot_id': self.snapshot.id})
        self.assertEqual(response.json()['code'], 'INVALID_SNAPSHOT_STATE')
        self.assertEqual(Snapshot.objects.get(pk=self.snapshot.id).status, 'published')

    def test_collection_job_and_failed_provider_job(self):
        self.sign_in('admin')
        response = self.send('POST', '/api/admin/refresh', {}, key=str(uuid.uuid4()))
        call_command('runworker', once=True, verbosity=0)
        result = self.client.get(response.json()['status_url']).json()
        self.assertEqual(result['status'], 'succeeded', result)
        self.assertEqual(Snapshot.objects.get(pk=result['result']['snapshot_id']).topics.count(), 6)
        with self.settings(AI_PROVIDER='disabled'):
            response = self.send('POST', '/api/graphs/generate', {'repository_id': RepositoryForAdmin(self.admin).id, 'topic': 'Disabled provider'}, key=str(uuid.uuid4()))
            call_command('runworker', once=True, verbosity=0)
            result = self.client.get(response.json()['status_url']).json()
            self.assertEqual(result['status'], 'failed')
            self.assertEqual(result['error']['code'], 'SERVICE_UNAVAILABLE')


def RepositoryForAdmin(admin):
    from nexus.models import Repository
    return Repository.objects.create(owner=admin, name='Admin personal repository')
