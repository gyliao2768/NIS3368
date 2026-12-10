from .models import Snapshot


def iso(value):
    return value.isoformat().replace('+00:00', 'Z') if value else None


def active_snapshot():
    return Snapshot.objects.filter(status='published').first()


def repository(row):
    return {'id': row.id, 'owner_id': row.owner_id, 'name': row.name, 'visibility': 'private', 'created_at': iso(row.created_at)}


def topic(row):
    return {**{k: getattr(row, k) for k in ('slug', 'title', 'summary', 'category', 'tags', 'cover_url')}, 'id': row.topic_id, 'updated_at': iso(row.updated_at), **submission_origin(row)}


def submission_origin(row):
    if not getattr(row, 'submission_id', None):
        return {}
    return {'submission_origin': {'submission_id': row.submission_id, 'author': row.submission.payload['author']}}


def graph(row):
    private = hasattr(row, 'repository_id')
    return {**row.content, 'mode': 'live' if private else 'snapshot', 'topic_id': row.topic_id,
            'snapshot_id': row.snapshot_id, 'graph_id': row.id if private else None,
            'repository_id': row.repository_id if private else None, 'version': row.version if private else None,
            'title': row.title, 'summary': row.summary, 'tags': row.tags,
            'generated_at': iso(row.generated_at if private else row.snapshot.generated_at), 'updated_at': iso(row.updated_at),
            **({'fork_origin': row.fork_origin} if private else submission_origin(row))}


def graph_card(row):
    return {**{k: getattr(row, k) for k in ('id', 'repository_id', 'topic_id', 'title', 'summary', 'tags', 'version')},
            'node_count': len(row.content['nodes']), 'updated_at': iso(row.updated_at), 'fork_origin': row.fork_origin}


def snapshot(row):
    return {**{k: getattr(row, k) for k in ('id', 'status', 'mode', 'schema_version', 'content_digest', 'base_snapshot_id')},
            'topic_count': row.topics.count(), **{k: iso(getattr(row, k)) for k in ('generated_at', 'updated_at', 'approved_at', 'published_at')}}


def job(row):
    return {**{k: getattr(row, k) for k in ('id', 'type', 'status', 'stage', 'result', 'error')},
            **{k: iso(getattr(row, k)) for k in ('created_at', 'updated_at', 'finished_at')},
            'poll_after_ms': 1500 if row.status in ('queued', 'running') else None}


def job_accepted(row):
    return {'job_id': row.id, 'status': 'queued', 'status_url': f'/api/jobs/{row.id}', 'poll_after_ms': 1500}


def audit_log(row):
    return {**{k: getattr(row, k) for k in ('id', 'actor_id', 'action', 'resource_type', 'resource_id', 'result', 'request_id', 'details')}, 'created_at': iso(row.created_at)}
