from copy import deepcopy
from django.conf import settings
from django.utils import timezone
from pydantic import ValidationError
from ..http import APIError
from ..models import Graph, Repository, new_id
from ..schemas import GraphContent
from .audit import audit


def check_capacity(user):
    if Graph.objects.filter(repository__owner=user).count() >= settings.MAX_PRIVATE_GRAPHS:
        raise APIError(429, 'RATE_LIMITED', '私有图谱数量已达到上限，请先删除不需要的图谱')


def owned_repository(request, repository_id):
    row = Repository.objects.filter(pk=repository_id, owner=request.user).first()
    if row is None:
        raise APIError(404, 'RESOURCE_NOT_FOUND', '资源不存在')
    return row


def owned_graph(request, graph_id):
    return get_owned_graph(request.user, graph_id, request.request_id)


def get_owned_graph(user, graph_id, request_id):
    row = Graph.objects.filter(pk=graph_id, repository__owner=user).first()
    if row is None:
        audit(user, 'graph.access_denied', 'graph', graph_id, request_id, 'denied')
        raise APIError(404, 'RESOURCE_NOT_FOUND', '资源不存在')
    return row


def check_version(row, expected):
    if row.version != expected:
        raise APIError(409, 'VERSION_CONFLICT', '图谱已更新，请重新读取', {'current_version': row.version})


def validate(content):
    if isinstance(content, dict) and isinstance(content.get('nodes'), list) and len(content['nodes']) > 50:
        raise APIError(409, 'GRAPH_NODE_LIMIT', '单张图谱最多 50 个节点')
    try:
        return GraphContent.model_validate(content).model_dump()
    except ValidationError:
        raise APIError(422, 'INVALID_GRAPH', '图谱结构或证据引用无效') from None


def apply_operations(row, operations):
    # Keep the original records untouched until the whole batch validates.
    nodes = {node['id']: node for node in row.content['nodes']}
    edges = {edge['id']: edge for edge in row.content['edges']}
    incident = {}

    def index_edge(edge):
        for endpoint in (edge['source_node_id'], edge['target_node_id']):
            incident.setdefault(endpoint, set()).add(edge['id'])

    def remove_edge(edge_id):
        edge = edges.pop(edge_id)
        for endpoint in (edge['source_node_id'], edge['target_node_id']):
            incident[endpoint].discard(edge_id)

    for edge in edges.values():
        index_edge(edge)
    for operation in operations:
        values = operation.model_dump(exclude_unset=True)
        op = values.pop('op')
        if op == 'set_metadata':
            for key, value in values.items():
                setattr(row, key, value)
        elif op == 'upsert_node':
            node = values['node']
            # Replacing an item moves it to the end, just like the old list edit.
            nodes.pop(node['id'], None)
            nodes[node['id']] = node
        elif op == 'upsert_edge':
            edge = values['edge']
            if edge['id'] in edges:
                remove_edge(edge['id'])
            edges[edge['id']] = edge
            index_edge(edge)
        elif op == 'remove_node' and values['node_id'] in nodes:
            node_id = values['node_id']
            del nodes[node_id]
            for edge_id in tuple(incident.get(node_id, ())):
                remove_edge(edge_id)
        elif op == 'remove_edge' and values['edge_id'] in edges:
            remove_edge(values['edge_id'])
        else:
            raise APIError(422, 'INVALID_GRAPH', '删除对象不存在')
    return {**row.content, 'nodes': list(nodes.values()), 'edges': list(edges.values())}


def edit(row, operations):
    row.content = validate(apply_operations(row, operations))
    row.version += 1
    row.updated_at = timezone.now()
    row.save()
    return row


def merge_expansion(row, generated, anchor_id):
    generated = validate(generated)
    content = deepcopy(row.content)
    delta = {'nodes': [], 'edges': [], 'sources': []}

    def unique_id(candidate, used):
        while candidate in used:
            candidate = new_id()
        used.add(candidate)
        return candidate
    # Match equivalent nodes and canonical source URLs; rewrite candidate references.
    node_map = {}
    by_label = {x['label'].casefold(): x['id'] for x in content['nodes']}
    anchor = next(node for node in content['nodes'] if node['id'] == anchor_id)
    by_label[anchor['label'].casefold()] = anchor_id
    used_nodes = {x['id'] for x in content['nodes']}
    for node in generated['nodes']:
        existing = by_label.get(node['label'].casefold())
        if existing:
            node_map[node['id']] = existing
            continue
        if len(content['nodes']) + len(delta['nodes']) >= 50:
            continue
        added = deepcopy(node)
        added['id'] = unique_id(node['id'], used_nodes)
        node_map[node['id']] = added['id']
        delta['nodes'].append(added)
        by_label[node['label'].casefold()] = added['id']
    # A completely duplicate candidate is a no-op.
    if not delta['nodes']:
        return delta
    source_map = {}
    by_url = {x['url']: x['id'] for x in content['sources']}
    used_sources = {x['id'] for x in content['sources']}
    for source in generated['sources']:
        if source['url'] in by_url:
            source_map[source['id']] = by_url[source['url']]
            continue
        added = deepcopy(source)
        added['id'] = unique_id(source['id'], used_sources)
        source_map[source['id']] = added['id']
        delta['sources'].append(added)
        by_url[source['url']] = added['id']
    for node in delta['nodes']:
        node['source_ids'] = list(dict.fromkeys(source_map[x] for x in node['source_ids']))
    edge_ids = {x['id'] for x in content['edges']}
    edge_keys = {(x['source_node_id'], x['target_node_id'], x['relation']) for x in content['edges']}
    available = used_nodes
    for candidate in generated['edges']:
        edge = deepcopy(candidate)
        edge['source_node_id'] = node_map.get(edge['source_node_id'])
        edge['target_node_id'] = node_map.get(edge['target_node_id'])
        if edge['source_node_id'] not in available or edge['target_node_id'] not in available:
            continue
        key = (edge['source_node_id'], edge['target_node_id'], edge['relation'])
        if key in edge_keys:
            continue
        edge['id'] = unique_id(edge['id'], edge_ids)
        edge['source_ids'] = list(dict.fromkeys(source_map[x] for x in edge['source_ids']))
        delta['edges'].append(edge)
        edge_ids.add(edge['id'])
        edge_keys.add(key)
    # Include a transparent, unsupported navigation relation if model supplied none.
    if not any(anchor_id in (x['source_node_id'], x['target_node_id']) for x in delta['edges']):
        delta['edges'].append({'id': unique_id(new_id(), edge_ids), 'source_node_id': anchor_id, 'target_node_id': delta['nodes'][0]['id'],
                               'relation': '探索关联', 'description': '探索入口，尚无直接关系证据', 'source_ids': [], 'evidence_status': 'insufficient'})
    for kind in delta:
        content[kind].extend(delta[kind])
    row.content = validate(content)
    row.version += 1
    row.updated_at = timezone.now()
    row.save()
    return delta
