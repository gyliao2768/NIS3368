from django.http import JsonResponse
from pydantic import model_validator
from .http import APIError, endpoint, parse
from .schemas import Strict, ID
from .models import Topic
from .serialization import active_snapshot
from .services.graphs import owned_graph
from .services.node_articles import explain, research


class ArticleInput(Strict):
    node_id: ID
    graph_id: ID | None = None
    topic_id: ID | None = None
    snapshot_id: ID | None = None

    @model_validator(mode='after')
    def identity(self):
        if self.graph_id:
            if self.topic_id or self.snapshot_id:
                raise ValueError('Provide either a private graph or a public topic')
        elif not self.topic_id or not self.snapshot_id:
            raise ValueError('Public topics require topic_id and snapshot_id')
        return self


def _resolve_node(request):
    value = parse(request, ArticleInput)
    if value.graph_id:
        row = owned_graph(request, value.graph_id)
        scope = 'private:' + str(request.user.pk) + ':' + row.id
    else:
        active = active_snapshot()
        if not active or active.id != value.snapshot_id:
            raise APIError(409, 'SNAPSHOT_CHANGED', '公共版本已切换，请刷新图谱')
        row = Topic.objects.filter(snapshot=active, topic_id=value.topic_id).first()
        if row is None:
            raise APIError(404, 'RESOURCE_NOT_FOUND', '主题不存在')
        scope = 'public:' + active.id + ':' + row.topic_id
    node = next((n for n in row.content['nodes'] if n['id'] == value.node_id), None)
    if node is None:
        raise APIError(404, 'RESOURCE_NOT_FOUND', '节点不存在')
    return node, row.title, scope


@endpoint(['POST'], auth=True)
def node_article(request):
    node, _, scope = _resolve_node(request)
    return JsonResponse(explain(node, request.user, scope))


@endpoint(['POST'], auth=True)
def node_research(request):
    node, topic_title, scope = _resolve_node(request)
    return JsonResponse(research(node, topic_title, request.user, scope))
