from copy import deepcopy
from django.utils import timezone
from pydantic import ValidationError
from ..http import APIError
from ..models import Graph, Repository
from ..schemas import GraphContent
from .audit import audit


def owned_repository(request, repository_id):
    row = Repository.objects.filter(pk=repository_id, owner=request.user).first()
    if row is None:
        raise APIError(404, 'RESOURCE_NOT_FOUND', '资源不存在')
    return row


def owned_graph(request, graph_id):
    row = Graph.objects.filter(pk=graph_id, repository__owner=request.user).first()
    if row is None:
        audit(request.user, 'graph.access_denied', 'graph', graph_id, request.request_id, 'denied')
        raise APIError(404, 'RESOURCE_NOT_FOUND', '资源不存在')
    return row


def check_version(row, expected):
    if row.version != expected:
        raise APIError(409, 'VERSION_CONFLICT', '图谱已更新，请重新读取', {'current_version': row.version})


def validate(content):
    if isinstance(content, dict) and isinstance(content.get('nodes'), list) and len(content['nodes']) > 80:
        raise APIError(409, 'GRAPH_NODE_LIMIT', '单张图谱最多 80 个节点')
    try:
        return GraphContent.model_validate(content).model_dump()
    except ValidationError:
        raise APIError(422, 'INVALID_GRAPH', '图谱结构或证据引用无效') from None


def edit(row, operations):
    content = deepcopy(row.content)
    for operation in operations:
        values = operation.model_dump(exclude_unset=True)
        op = values.pop('op')
        if op == 'set_metadata':
            for key, value in values.items():
                setattr(row, key, value)
        elif op in ('upsert_node', 'upsert_edge'):
            kind = 'nodes' if op == 'upsert_node' else 'edges'
            value = values['node' if kind == 'nodes' else 'edge']
            content[kind] = [x for x in content[kind] if x['id'] != value['id']] + [value]
        else:
            kind = 'nodes' if op == 'remove_node' else 'edges'
            item_id = values['node_id' if kind == 'nodes' else 'edge_id']
            if not any(x['id'] == item_id for x in content[kind]):
                raise APIError(422, 'INVALID_GRAPH', '删除对象不存在')
            content[kind] = [x for x in content[kind] if x['id'] != item_id]
            if kind == 'nodes':
                content['edges'] = [x for x in content['edges'] if item_id not in (x['source_node_id'], x['target_node_id'])]
    row.content = validate(content)
    row.version += 1
    row.updated_at = timezone.now()
    row.save()
    return row


def merge_expansion(row, generated, anchor_id):
    content = deepcopy(row.content)
    delta = {'nodes': [], 'edges': [], 'sources': []}
    # Match equivalent nodes and canonical source URLs; rewrite candidate references.
    node_map = {}
    by_label = {x['label'].casefold(): x['id'] for x in content['nodes']}
    used_nodes = {x['id'] for x in content['nodes']}
    for node in generated['nodes']:
        existing = by_label.get(node['label'].casefold())
        if existing:
            node_map[node['id']] = existing
            continue
        if len(content['nodes']) + len(delta['nodes']) >= 80:
            continue
        if node['id'] in used_nodes:
            raise APIError(502, 'UPSTREAM_ERROR', '模型节点 ID 冲突')
        node_map[node['id']] = node['id']
        delta['nodes'].append(deepcopy(node))
        used_nodes.add(node['id'])
        by_label[node['label'].casefold()] = node['id']
    # A completely duplicate candidate is a no-op.
    if not delta['nodes']:
        return delta
    source_map = {}
    by_url = {x['url']: x['id'] for x in content['sources']}
    for source in generated['sources']:
        source_map[source['id']] = by_url.get(source['url'], source['id'])
        if source['url'] not in by_url:
            if any(x['id'] == source['id'] for x in content['sources'] + delta['sources']):
                raise APIError(502, 'UPSTREAM_ERROR', '模型来源 ID 冲突')
            delta['sources'].append(deepcopy(source))
            by_url[source['url']] = source['id']
    for node in delta['nodes']:
        node['source_ids'] = list(dict.fromkeys(source_map[x] for x in node['source_ids']))
    edge_ids = {x['id'] for x in content['edges']}
    edge_keys = {(x['source_node_id'], x['target_node_id'], x['relation']) for x in content['edges']}
    available = used_nodes
    for candidate in generated['edges']:
        edge = deepcopy(candidate)
        edge['source_node_id'] = node_map.get(edge['source_node_id'], edge['source_node_id'])
        edge['target_node_id'] = node_map.get(edge['target_node_id'], edge['target_node_id'])
        if edge['source_node_id'] not in available or edge['target_node_id'] not in available:
            continue
        key = (edge['source_node_id'], edge['target_node_id'], edge['relation'])
        if key in edge_keys:
            continue
        if edge['id'] in edge_ids:
            raise APIError(502, 'UPSTREAM_ERROR', '模型关系 ID 冲突')
        edge['source_ids'] = list(dict.fromkeys(source_map[x] for x in edge['source_ids']))
        delta['edges'].append(edge)
        edge_ids.add(edge['id'])
        edge_keys.add(key)
    # Include a transparent, unsupported navigation relation if model supplied none.
    if not any(anchor_id in (x['source_node_id'], x['target_node_id']) for x in delta['edges']):
        from ..models import new_id
        delta['edges'].append({'id': new_id(), 'source_node_id': anchor_id, 'target_node_id': delta['nodes'][0]['id'],
                               'relation': '探索关联', 'description': '探索入口，尚无直接关系证据', 'source_ids': [], 'evidence_status': 'insufficient'})
    for kind in delta:
        content[kind].extend(delta[kind])
    row.content = validate(content)
    row.version += 1
    row.updated_at = timezone.now()
    row.save()
    return delta
