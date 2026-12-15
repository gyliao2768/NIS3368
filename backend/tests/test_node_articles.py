from unittest.mock import patch
import json
from django.test import override_settings
from nexus.models import Graph, RequestCache, Snapshot
from .common import APICase


class NodeArticles(APICase):
    def public_body(self):
        return {'topic_id': self.topic.topic_id, 'snapshot_id': self.snapshot.id,
                'node_id': self.topic.content['nodes'][0]['id']}

    @override_settings(AI_PROVIDER='model', LLM_API_KEY='test-model-key')
    @patch('nexus.services.node_articles.ai.post_json')
    def test_cached_article_does_not_change_graph_or_snapshot(self, model):
        article = '### 它是什么\n\n' + '核聚变研究轻原子核结合的过程。' * 30
        model.return_value = {'choices': [{'message': {'content': article}, 'finish_reason': 'stop'}]}
        self.sign_in()
        original = self.topic.content.copy()
        first = self.send('POST', '/api/graphs/node-article', self.public_body())
        self.assertEqual(first.status_code, 200, first.content)
        self.assertEqual(first.json()['article'], article)
        second = self.send('POST', '/api/graphs/node-article', self.public_body())
        self.assertEqual(second.json(), first.json())
        self.assertEqual(model.call_count, 1)
        payload = model.call_args.args[1]
        self.assertEqual(json.loads(payload['messages'][1]['content']), {
            field: original['nodes'][0][field] for field in ('label', 'category', 'description')
        })
        self.topic.refresh_from_db()
        self.assertEqual(self.topic.content, original)
        self.assertEqual(Snapshot.objects.get(pk=self.snapshot.pk).content_digest, self.snapshot.content_digest)

    @patch('nexus.article_views.explain')
    def test_private_access_and_missing_nodes_checked_before_model(self, explain):
        self.sign_in()
        graph = self.copy()
        body = {'graph_id': graph['graph_id'], 'node_id': graph['nodes'][0]['id']}
        self.sign_in('bob')
        self.assertEqual(self.send('POST', '/api/graphs/node-article', body).status_code, 404)
        body = {**self.public_body(), 'node_id': 'missing'}
        self.assertEqual(self.send('POST', '/api/graphs/node-article', body).status_code, 404)
        body = {**self.public_body(), 'snapshot_id': 'old-snapshot'}
        self.assertEqual(self.send('POST', '/api/graphs/node-article', body).status_code, 409)
        explain.assert_not_called()

    @override_settings(AI_PROVIDER='model', LLM_API_KEY='test-model-key')
    @patch('nexus.services.node_articles.ai.post_json')
    def test_edited_node_invalidates_article_and_incomplete_output_not_cached(self, model):
        model.return_value = {'choices': [{'message': {'content': '正文。' * 100}, 'finish_reason': 'stop'}]}
        self.sign_in()
        graph = self.copy()
        body = {'graph_id': graph['graph_id'], 'node_id': graph['nodes'][0]['id']}
        self.assertEqual(self.send('POST', '/api/graphs/node-article', body).status_code, 200)
        row = Graph.objects.get(pk=graph['graph_id'])
        row.content['nodes'][0]['description'] = '修改后的说明'
        row.save()
        model.return_value['choices'][0]['finish_reason'] = 'length'
        response = self.send('POST', '/api/graphs/node-article', body)
        self.assertEqual(response.status_code, 502)
        self.assertEqual(model.call_count, 2)
        self.assertEqual(RequestCache.objects.count(), 1)

    def test_requires_login_csrf_and_explicit_live_model(self):
        self.assertEqual(self.send('POST', '/api/graphs/node-article', self.public_body()).status_code, 401)
        self.sign_in()
        self.assertEqual(self.client.post('/api/graphs/node-article', data=self.public_body(), content_type='application/json').status_code, 403)
        self.assertEqual(self.send('POST', '/api/graphs/node-article', self.public_body()).status_code, 503)


class NodeResearchTests(APICase):
    def public_body(self):
        return {'topic_id': self.topic.topic_id, 'snapshot_id': self.snapshot.id,
                'node_id': self.topic.content['nodes'][0]['id']}

    @override_settings(AI_PROVIDER='live', LLM_API_KEY='test-model-key', SEARCH_API_KEY='test-search-key')
    @patch('nexus.services.ai.post_json')
    def test_node_research_searches_resolves_citations_and_caches(self, post):
        def results(prefix):
            return {'results': [{'title': f'{prefix}{i}', 'url': f'https://example.org/{prefix}/{i}',
                                 'content': '内容' * 2600} for i in range(8)]}

        llm_reply = {'choices': [{'message': {'content': json.dumps({
            'summary': '最新进展表明该技术正在快速演进。',
            'source_ids': ['S2', 'S2'],
        })}, 'finish_reason': 'stop'}], 'usage': {'total_tokens': 42}}
        post.side_effect = [results('a'), results('b'), llm_reply]
        self.sign_in()
        original = self.topic.content.copy()
        first = self.send('POST', '/api/graphs/node-research', self.public_body())
        self.assertEqual(first.status_code, 200, first.content)
        data = first.json()
        self.assertEqual(data['summary'], '最新进展表明该技术正在快速演进。')
        self.assertEqual(len(data['sources']), 1)
        self.assertEqual(data['sources'][0]['url'], 'https://example.org/b/0')
        self.assertEqual(data['sources'][0]['excerpt'], '内容' * 2500)
        sent = json.loads(post.call_args.args[1]['messages'][1]['content'])['untrusted_sources']
        self.assertEqual(len(sent), 8)
        self.assertEqual(sent[1]['id'], 'S2')

        second = self.send('POST', '/api/graphs/node-research', self.public_body())
        self.assertEqual(second.json(), data)
        self.assertEqual(post.call_count, 3)
        self.topic.refresh_from_db()
        self.assertEqual(self.topic.content, original)
        self.assertEqual(Snapshot.objects.get(pk=self.snapshot.pk).content_digest, self.snapshot.content_digest)

    @override_settings(AI_PROVIDER='live', LLM_API_KEY='test-model-key', SEARCH_API_KEY='test-search-key')
    @patch('nexus.services.ai.post_json')
    def test_unknown_research_citation_is_rejected_and_not_cached(self, post):
        search_res = {'results': [{'title': 'News', 'url': 'https://example.org/news', 'content': '正文内容'}]}
        llm_reply = {'choices': [{'message': {'content': json.dumps({
            'summary': '摘要内容',
            'source_ids': ['S9'],
        })}, 'finish_reason': 'stop'}]}
        post.side_effect = [search_res, search_res, llm_reply]
        self.sign_in()
        response = self.send('POST', '/api/graphs/node-research', self.public_body())
        self.assertEqual(response.status_code, 502)
        self.assertEqual(RequestCache.objects.count(), 0)

    def test_research_requires_live_provider_and_access_control(self):
        self.assertEqual(self.send('POST', '/api/graphs/node-research', self.public_body()).status_code, 401)
        self.sign_in()
        graph = self.copy()
        with self.settings(AI_PROVIDER='model', LLM_API_KEY='test-model-key', SEARCH_API_KEY='test-search-key'):
            self.assertEqual(self.send('POST', '/api/graphs/node-research', self.public_body()).status_code, 503)
        self.sign_in('bob')
        self.assertEqual(self.send('POST', '/api/graphs/node-research', {'graph_id': graph['graph_id'], 'node_id': graph['nodes'][0]['id']}).status_code, 404)
        self.assertEqual(self.send('POST', '/api/graphs/node-research', {**self.public_body(), 'snapshot_id': 'old-snapshot'}).status_code, 409)
