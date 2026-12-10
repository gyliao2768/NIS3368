from copy import deepcopy
from django.test import TestCase
from django.contrib.auth import get_user_model
from nexus.models import Graph, Repository
from nexus.schemas import GraphContent
from nexus.services.graphs import merge_expansion


def node(id, label, source_ids=None):
    return {'id': id, 'label': label, 'category': 'concept', 'description': '', 'source_ids': source_ids or [], 'evidence_status': 'insufficient'}


def edge(id, source, target, source_ids=None):
    return {'id': id, 'source_node_id': source, 'target_node_id': target, 'relation': '关联', 'description': '', 'source_ids': source_ids or [], 'evidence_status': 'insufficient'}


def source(id, path):
    return {'id': id, 'url': 'https://www.energy.gov/' + path, 'title': path, 'publisher': None, 'published_at': None, 'fetched_at': None, 'excerpt': ''}


class ExpansionMergeTests(TestCase):
    def setUp(self):
        user = get_user_model().objects.create_user(username='owner')
        repository = Repository.objects.create(owner=user, name='test')
        self.graph = Graph.objects.create(repository=repository, title='主题', content={
            'nodes': [node('n1', '主题'), node('n2', '已有概念')],
            'edges': [edge('e1', 'n1', 'n2')], 'sources': [source('s1', 'existing')]})

    def test_colliding_node_edge_and_source_ids_are_remapped_together(self):
        generated = {'nodes': [node('n1', '新增概念', ['s1']), node('n2', '已有概念')],
                     'edges': [edge('e1', 'n2', 'n1', ['s1'])], 'sources': [source('s1', 'new')]}
        original = deepcopy(generated)
        delta = merge_expansion(self.graph, generated, 'n2')
        self.assertEqual(generated, original)
        self.graph.refresh_from_db()
        self.assertEqual(self.graph.version, 2)
        self.assertEqual(len(delta['nodes']), 1)
        self.assertNotEqual(delta['nodes'][0]['id'], 'n1')
        self.assertNotEqual(delta['sources'][0]['id'], 's1')
        self.assertNotEqual(delta['edges'][0]['id'], 'e1')
        self.assertEqual(delta['edges'][0]['source_node_id'], 'n2')
        self.assertEqual(delta['edges'][0]['target_node_id'], delta['nodes'][0]['id'])
        self.assertEqual(delta['nodes'][0]['source_ids'], [delta['sources'][0]['id']])
        self.assertEqual(delta['edges'][0]['source_ids'], [delta['sources'][0]['id']])
        GraphContent.model_validate(self.graph.content)

    def test_model_ids_do_not_accidentally_reference_original_nodes(self):
        self.graph.content['nodes'] += [node('fill'+str(i), '填充'+str(i)) for i in range(47)]
        self.graph.save()
        # Capacity is one node. n1 collides with an existing ID but the candidate is skipped.
        generated = {'nodes': [node('new', '新增概念'), node('n1', '被上限截断的概念')],
                     'edges': [edge('e2', 'new', 'n1')], 'sources': []}
        delta = merge_expansion(self.graph, generated, 'n2')
        self.assertEqual(len(self.graph.content['nodes']), 50)
        self.assertFalse(any(e['id'] == 'e2' for e in delta['edges']))
        self.assertEqual(delta['edges'][0]['source_node_id'], 'n2')
        self.assertEqual(delta['edges'][0]['target_node_id'], 'new')
        GraphContent.model_validate(self.graph.content)

    def test_duplicate_label_reuses_existing_node_without_version_change(self):
        delta = merge_expansion(self.graph, {'nodes': [node('n1', '已有概念')], 'edges': [], 'sources': []}, 'n2')
        self.assertEqual(delta, {'nodes': [], 'edges': [], 'sources': []})
        self.assertEqual(self.graph.version, 1)
