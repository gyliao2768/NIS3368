import json
from unittest.mock import patch
from django.test import override_settings
from nexus.http import APIError
from nexus.services import ai
from .common import APICase


@override_settings(AI_PROVIDER='model', LLM_API_KEY='test-model-credential', SEARCH_API_KEY='')
class ModelProviderTests(APICase):
    @patch('nexus.services.ai.search')
    @patch('nexus.services.ai.post_json')
    def test_model_only_skips_search_and_validates_graph(self, post, search):
        import json
        generated = ai.demo_graph('量子计算')
        post.return_value = {'choices': [{'message': {'content': json.dumps(generated)}}], 'usage': {'total_tokens': 23}}
        result = ai.generate('量子计算', self.user)
        self.assertEqual(result['title'], '量子计算')
        self.assertEqual(result['graph']['sources'], [])
        search.assert_not_called()
        payload = post.call_args.args[1]
        self.assertEqual(json.loads(payload['messages'][1]['content'])['untrusted_sources'], [])
        self.assertIn('Do not add disclaimers', payload['messages'][0]['content'])
        self.assertEqual(payload['response_format'], {'type': 'json_object'})
        schema = ai.inline_schema(ai.GeneratedGraph.model_json_schema())
        self.assertNotIn('$defs', schema)
        self.assertNotIn('$ref', json.dumps(schema))
        self.assertEqual(schema['properties']['graph']['properties']['nodes']['items']['type'], 'object')
        self.assertEqual(schema['properties']['graph']['properties']['edges']['items']['type'], 'object')

    @patch('nexus.services.ai.post_json')
    def test_model_only_rejects_invented_sources(self, post):
        import json
        generated = ai.demo_graph('量子计算')
        generated['graph']['sources'] = [{'id': 'invented', 'url': 'https://www.energy.gov/fake'}]
        post.return_value = {'choices': [{'message': {'content': json.dumps(generated)}}]}
        with self.assertRaises(APIError) as caught:
            ai.generate('量子计算', self.user)
        self.assertEqual(caught.exception.code, 'UPSTREAM_ERROR')

    @patch('nexus.services.ai.post_json')
    def test_model_only_cannot_claim_source_support_without_evidence(self, post):
        import json
        generated = ai.demo_graph('量子计算')
        generated['graph']['nodes'][0]['evidence_status'] = 'supported'
        post.return_value = {'choices': [{'message': {'content': json.dumps(generated)}}]}
        with self.assertRaises(APIError) as caught:
            ai.generate('量子计算', self.user)
        self.assertEqual(caught.exception.code, 'UPSTREAM_ERROR')

    def test_interrupted_model_job_recovers_before_global_timeout(self):
        from datetime import timedelta
        from django.utils import timezone
        from nexus.models import Job
        from nexus.services.jobs import recover_stale
        old = timezone.now() - timedelta(seconds=240)
        job = Job.objects.create(owner=self.user, type='generate_graph', status='running', stage='analyzing', payload={}, request_id='interrupted', updated_at=old)
        recover_stale()
        job.refresh_from_db()
        self.assertEqual(job.status, 'failed')
        self.assertEqual(job.error['code'], 'SERVICE_UNAVAILABLE')

    def test_recent_model_job_is_not_interrupted(self):
        from nexus.models import Job
        from nexus.services.jobs import recover_stale
        job = Job.objects.create(owner=self.user, type='generate_graph', status='running', stage='analyzing', payload={}, request_id='recent')
        recover_stale()
        job.refresh_from_db()
        self.assertEqual(job.status, 'running')


@override_settings(AI_PROVIDER='live', LLM_API_KEY='test-model', SEARCH_API_KEY='test-search')
class LiveCitationTests(APICase):
    @patch('nexus.services.ai.search')
    @patch('nexus.services.ai.post_json')
    def test_live_graph_generation_uses_model_only_without_search(self, post, search):
        generated = ai.demo_graph('量子计算')
        post.return_value = {'choices': [{'message': {'content': json.dumps(generated)}}], 'usage': {'total_tokens': 25}}
        graph = ai.generate('量子计算', self.user)['graph']
        search.assert_not_called()
        self.assertEqual(graph['sources'], [])
        payload = post.call_args.args[1]
        self.assertEqual(json.loads(payload['messages'][1]['content'])['untrusted_sources'], [])

    def test_unknown_citations_are_rejected(self):
        graph = ai.demo_graph('量子计算')['graph']
        graph['nodes'][0]['source_ids'] = ['S9']
        with self.assertRaises(ValueError):
            ai.attach_citations(graph, [{'id': 'real'}])
