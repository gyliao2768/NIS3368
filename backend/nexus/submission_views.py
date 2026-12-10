from django.conf import settings
from django.http import JsonResponse
from . import schemas as S
from .http import APIError, endpoint, parse, query_text, paginate, idempotent
from .models import PublicationSubmission
from .services import graphs, submissions as service


@endpoint(['POST'], auth=True)
def create(request, graph_id):
    graphs.owned_graph(request, graph_id)
    body = parse(request, S.SubmitGraph)
    return idempotent(request, body.model_dump(), lambda: service.create(request, graph_id, body))


def listing(request, admin=False):
    rows = PublicationSubmission.objects.select_related('submitter', 'reviewed_by', 'included_snapshot').order_by('-submitted_at', 'id')
    if not admin:
        rows = rows.filter(submitter=request.user)
        source_id = query_text(request, 'source_graph_id')
        if source_id:
            rows = rows.filter(source_graph_id=source_id)
    status = query_text(request, 'status', 24)
    if status:
        if status not in ('pending', 'changes_requested', 'approved', 'rejected', 'included'):
            raise APIError(422, 'INVALID_INPUT', '投稿状态无效')
        rows = rows.filter(status=status)
    result = paginate(request, rows, lambda row: service.serialize(row, admin=admin))
    result['categories'] = settings.CATEGORIES
    return JsonResponse(result)


@endpoint(['GET'], auth=True)
def mine(request):
    return listing(request)


@endpoint(['GET'], admin=True)
def admin_list(request):
    return listing(request, admin=True)


@endpoint(['POST'], admin=True)
def review(request, submission_id):
    service.get_submission(request, submission_id, admin=True)
    body = parse(request, S.ReviewSubmission)
    return idempotent(request, body.model_dump(), lambda: service.review(request, submission_id, body))


@endpoint(['POST'], admin=True)
def include(request, snapshot_id):
    service.snapshots.get_snapshot(snapshot_id)
    body = parse(request, S.IncludeSubmission)
    service.get_submission(request, body.submission_id, admin=True)
    return idempotent(request, body.model_dump(), lambda: service.include(request, snapshot_id, body))
