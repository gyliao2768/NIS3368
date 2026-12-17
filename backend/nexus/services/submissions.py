"""A submission freezes private content; approval alone never makes it public."""
from copy import deepcopy
import hashlib
from django.conf import settings
from django.utils import timezone
from pydantic import ValidationError
from .. import schemas as S
from ..http import APIError, rate_limit
from ..models import PublicationSubmission
from ..serialization import iso, snapshot as snapshot_response, topic as topic_response
from . import graphs, snapshots
from .audit import audit, canonical


def digest(payload, source_version):
    return hashlib.sha256(canonical({'source_version': source_version, 'payload': payload}).encode()).hexdigest()


def get_submission(request, submission_id, admin=False):
    query = PublicationSubmission.objects.select_related('submitter', 'reviewed_by', 'included_snapshot')
    if not admin:
        query = query.filter(submitter=request.user)
    row = query.filter(pk=submission_id).first()
    if row is None:
        raise APIError(404, 'RESOURCE_NOT_FOUND', '投稿不存在')
    return row


def serialize(row, admin=False):
    value = {
        'id': row.id, 'submitter': row.payload['author'], 'source_version': row.source_version,
        'payload': row.payload, 'digest': row.digest, 'status': row.status,
        'review_comment': row.review_comment,
        'reviewed_by': {'id': row.reviewed_by_id, 'username': row.reviewed_by.username} if row.reviewed_by_id else None,
        'submitted_at': iso(row.submitted_at), 'reviewed_at': iso(row.reviewed_at),
        'included_snapshot_id': row.included_snapshot_id, 'included_topic_id': row.included_topic_id,
        'included_snapshot_status': row.included_snapshot.status if row.included_snapshot_id else None,
        'imported_from_legacy': row.legacy_revision_id is not None,
    }
    if not admin:
        value['source_graph_id'] = row.source_graph_id
    return value


def verify(row, expected_digest):
    if row.digest != expected_digest or digest(row.payload, row.source_version) != row.digest:
        raise APIError(409, 'DIGEST_MISMATCH', '投稿内容摘要不匹配，请重新读取')


def validated_topic(row):
    payload = row.payload
    try:
        return S.DraftTopicInput(slug='submission-' + row.id,
            **{key: payload[key] for key in ('title', 'summary', 'tags', 'category', 'cover_url', 'graph')})
    except ValidationError as exc:
        fields = [{'field': '.'.join(map(str, error['loc'])), 'message': error['msg']}
                  for error in exc.errors(include_input=False, include_context=False, include_url=False)]
        graph = payload.get('graph')
        nodes = graph.get('nodes') if isinstance(graph, dict) else None
        if isinstance(nodes, list) and len(nodes) > 50:
            raise APIError(409, 'GRAPH_NODE_LIMIT',
                f'本次投稿包含 {len(nodes)} 个节点，超过 50 个节点的上限。请精简私有图谱后重新投稿，原投稿副本保持不变。',
                {'node_count': len(nodes), 'max_nodes': 50, 'fields': fields}) from None
        names = {'title': '标题', 'summary': '摘要', 'tags': '标签', 'category': '分类', 'cover_url': '封面链接', 'graph': '图谱'}
        invalid = list(dict.fromkeys(names.get(field['field'].split('.')[0], field['field']) for field in fields))
        raise APIError(422, 'INVALID_GRAPH', '投稿的' + '、'.join(invalid) + '不符合要求，请修改私有图谱后重新投稿。', {'fields': fields}) from None
    except KeyError as exc:
        raise APIError(422, 'INVALID_GRAPH', '投稿副本缺少必要字段，请重新投稿。',
                       {'fields': [{'field': str(exc.args[0]), 'message': '缺少必要字段'}]}) from None


def create(request, graph_id, body):
    source = graphs.owned_graph(request, graph_id)
    graphs.check_version(source, body.expected_version)
    if PublicationSubmission.objects.filter(
        submitter=request.user,
        source_graph=source,
        status='pending',
    ).exists():
        raise APIError(409, 'DUPLICATE_SUBMISSION', '该图谱已有待审核投稿，请等待审核完成后再提交')
    if body.category not in {item['id'] for item in settings.CATEGORIES}:
        raise APIError(422, 'INVALID_INPUT', '分类不存在')
    rate_limit('submission:' + request.user.id, settings.SUBMISSION_RATE_LIMIT)
    if PublicationSubmission.objects.filter(submitter=request.user).count() >= settings.MAX_SUBMISSIONS:
        raise APIError(429, 'RATE_LIMITED', '投稿数量已达到上限')
    content = graphs.validate(deepcopy(source.content))
    if not content['nodes']:
        raise APIError(422, 'INVALID_GRAPH', '至少有一个节点才能投稿')
    payload = {'title': source.title, 'summary': source.summary, 'tags': deepcopy(source.tags),
        'category': body.category, 'cover_url': body.cover_url, 'graph': content,
        'attribution': deepcopy(source.fork_origin), 'generated_at': iso(source.generated_at),
        'author': {'id': request.user.id, 'username': request.user.username}}
    row = PublicationSubmission(submitter=request.user, source_graph=source, source_version=source.version,
        payload=payload, digest=digest(payload, source.version))
    validated_topic(row)
    row.save(force_insert=True)
    audit(request.user, 'submission.create', 'submission', row.id, request.request_id,
          details={'digest': row.digest, 'source_version': row.source_version})
    return serialize(row), 201, '/api/me/submissions'


def review(request, submission_id, body):
    row = get_submission(request, submission_id, admin=True)
    verify(row, body.expected_digest)
    if row.status != 'pending':
        raise APIError(409, 'INVALID_SUBMISSION_STATE', '这次投稿已经审核，请对修改后的内容另建投稿')
    if body.decision == 'approved':
        validated_topic(row)
    row.status, row.review_comment = body.decision, body.comment
    row.reviewed_by, row.reviewed_at = request.user, timezone.now()
    row.save(update_fields=['status', 'review_comment', 'reviewed_by', 'reviewed_at'])
    audit(request.user, 'submission.review', 'submission', row.id, request.request_id,
          details={'digest': row.digest, 'decision': body.decision, 'comment': body.comment})
    return serialize(row, admin=True), 200, ''


def include(request, snapshot_id, body):
    snapshot = snapshots.get_snapshot(snapshot_id)
    snapshots.check_draft(snapshot, body.expected_digest)
    row = get_submission(request, body.submission_id, admin=True)
    verify(row, body.expected_submission_digest)
    if row.status != 'approved':
        raise APIError(409, 'INVALID_SUBMISSION_STATE', '只有单独批准且尚未纳入的投稿可以加入草稿')
    topic = snapshots.save_topic(snapshot, validated_topic(row))
    topic.submission = row
    topic.save(update_fields=['submission'])
    row.status, row.included_snapshot, row.included_topic_id = 'included', snapshot, topic.topic_id
    row.save(update_fields=['status', 'included_snapshot', 'included_topic_id'])
    snapshots.update_digest(snapshot)
    audit(request.user, 'submission.include', 'submission', row.id, request.request_id,
          details={'digest': row.digest, 'snapshot_id': snapshot.id, 'topic_id': topic.topic_id, 'snapshot_digest': snapshot.content_digest})
    return {'submission': serialize(row, admin=True), 'snapshot': snapshot_response(snapshot), 'topic': topic_response(topic)}, 201, ''
