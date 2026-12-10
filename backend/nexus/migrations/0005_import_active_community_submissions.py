"""Keep old tables; only the latest active community copy becomes pending review."""
import hashlib
import hmac
import json
import uuid
from django.conf import settings
from django.db import migrations
from django.db.models import F
from django.utils import timezone


def canonical(value):
    return json.dumps(value, sort_keys=True, ensure_ascii=False, separators=(',', ':'), default=str)


def import_active(apps, schema_editor):
    alias = schema_editor.connection.alias
    Revision = apps.get_model('nexus', 'PublicationRevision')
    Submission = apps.get_model('nexus', 'PublicationSubmission')
    Audit = apps.get_model('nexus', 'AuditLog')
    rows = Revision.objects.using(alias).filter(publication__status='active', version=F('publication__latest_version')).select_related('publication__author')
    for rev in rows.iterator():
        pub = rev.publication
        payload = {key: getattr(rev, key) for key in ('title', 'summary', 'tags', 'category', 'cover_url', 'attribution')}
        payload.update(graph=rev.content, author={'id': pub.author_id, 'username': pub.author.username},
                       generated_at=rev.generated_at.isoformat().replace('+00:00', 'Z'))
        digest = hashlib.sha256(canonical({'source_version': rev.source_graph_version, 'payload': payload}).encode()).hexdigest()
        row, created = Submission.objects.using(alias).get_or_create(legacy_revision_id=rev.id, defaults={
            'id': uuid.uuid4().hex, 'submitter_id': pub.author_id, 'source_graph_id': pub.source_graph_id,
            'source_version': rev.source_graph_version, 'payload': payload, 'digest': digest,
            'status': 'pending', 'submitted_at': rev.published_at,
        })
        if not created:
            continue
        previous = Audit.objects.using(alias).order_by('-created_at', '-id').first()
        record = {'id': uuid.uuid4().hex, 'actor_id': pub.author_id, 'action': 'submission.migrate',
            'resource_type': 'submission', 'resource_id': row.id, 'result': 'success',
            'request_id': 'community-to-submissions-migration', 'created_at': timezone.now(),
            'details': {'legacy_publication_id': pub.id, 'legacy_revision_id': rev.id, 'digest': digest},
            'previous_signature': previous.signature if previous else ''}
        signature = hmac.new(settings.AUDIT_SIGNING_KEY.encode(), canonical(record).encode(), hashlib.sha256).hexdigest()
        Audit.objects.using(alias).create(**record, signature=signature)


class Migration(migrations.Migration):
    dependencies = [('nexus', '0004_publicationsubmission_topic_submission_and_more')]
    operations = [migrations.RunPython(import_active, migrations.RunPython.noop)]
