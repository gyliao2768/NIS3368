from django.http import JsonResponse
from pydantic import model_validator
from .http import APIError, endpoint, parse
from .schemas import Strict, ID
from .models import Topic
from .serialization import active_snapshot, job_accepted
from .services.graphs import get_owned_graph
from .services import jobs
from .services.node_articles import article_cache, explain, require_article_provider, research, require_research_provider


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
    return resolve_node(request.user, parse(request, ArticleInput), request.request_id)


def resolve_node(user, value, request_id):
    if value.graph_id:
        row = get_owned_graph(user, value.graph_id, request_id)
        scope = 'private:' + str(user.pk) + ':' + row.id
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


@endpoint(['POST'], auth=True)
def enqueue_node_research(request):
    value = parse(request, ArticleInput)
    resolve_node(request.user, value, request.request_id)
    require_research_provider()
    row = jobs.enqueue_node_research(request.user, value.model_dump(), request.request_id)
    body = job_accepted(row)
    return JsonResponse(body, status=202, headers={'Location': body['status_url']})


@endpoint(['POST'], auth=True)
def enqueue_node_article(request):
    value = parse(request, ArticleInput)
    node, _, scope = resolve_node(request.user, value, request.request_id)
    _, _, cached = article_cache(node, scope)
    if cached:
        return JsonResponse(cached)
    require_article_provider()
    row = jobs.enqueue_node_task(request.user, 'node_article', value.model_dump(), request.request_id)
    body = job_accepted(row)
    return JsonResponse(body, status=202, headers={'Location': body['status_url']})
