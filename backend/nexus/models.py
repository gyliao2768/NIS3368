import uuid
from django.contrib.auth.models import AbstractUser
from django.db import models
from django.db.models.functions import Lower
from django.utils import timezone


def new_id():
    return uuid.uuid4().hex


class User(AbstractUser):
    id = models.CharField(primary_key=True, max_length=32, default=new_id, editable=False)

    @property
    def role(self):
        return 'admin' if self.is_staff or self.is_superuser else 'user'


class SessionRecord(models.Model):
    digest = models.CharField(primary_key=True, max_length=64)
    data = models.TextField()
    expires_at = models.DateTimeField(db_index=True)


class Repository(models.Model):
    id = models.CharField(primary_key=True, max_length=32, default=new_id, editable=False)
    owner = models.ForeignKey(User, on_delete=models.CASCADE)
    name = models.CharField(max_length=60)
    created_at = models.DateTimeField(default=timezone.now)

    class Meta:
        constraints = [models.UniqueConstraint(Lower('name'), 'owner', name='unique_owner_repository_name')]


class Snapshot(models.Model):
    id = models.CharField(primary_key=True, max_length=32, default=new_id, editable=False)
    status = models.CharField(max_length=16, default='draft')
    mode = models.CharField(max_length=16, default='collect')
    schema_version = models.PositiveIntegerField(default=1)
    content_digest = models.CharField(max_length=64, default='')
    base_snapshot = models.ForeignKey('self', null=True, on_delete=models.PROTECT)
    generated_at = models.DateTimeField(default=timezone.now)
    updated_at = models.DateTimeField(default=timezone.now)
    approved_at = models.DateTimeField(null=True)
    published_at = models.DateTimeField(null=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=['status'], condition=models.Q(status='published'), name='one_published_snapshot')]


class Topic(models.Model):
    # Stable topic ID across snapshot versions; each version has its own row.
    id = models.CharField(primary_key=True, max_length=32, default=new_id, editable=False)
    topic_id = models.CharField(max_length=32, default=new_id)
    snapshot = models.ForeignKey(Snapshot, on_delete=models.CASCADE, related_name='topics')
    slug = models.SlugField(max_length=80)
    title = models.CharField(max_length=100)
    summary = models.TextField(blank=True)
    category = models.CharField(max_length=40)
    tags = models.JSONField(default=list)
    cover_url = models.URLField(max_length=2048, null=True)
    content = models.JSONField()
    submission = models.ForeignKey('PublicationSubmission', null=True, on_delete=models.PROTECT, related_name='topic_versions')
    updated_at = models.DateTimeField(default=timezone.now)

    class Meta:
        constraints = [models.UniqueConstraint(fields=['snapshot', 'slug'], name='unique_snapshot_slug'), models.UniqueConstraint(fields=['snapshot', 'topic_id'], name='unique_snapshot_topic')]


class Graph(models.Model):
    id = models.CharField(primary_key=True, max_length=32, default=new_id, editable=False)
    repository = models.ForeignKey(Repository, on_delete=models.CASCADE, related_name='graphs')
    topic_id = models.CharField(max_length=32, null=True)
    snapshot_id = models.CharField(max_length=32, null=True)
    title = models.CharField(max_length=100)
    summary = models.TextField(blank=True)
    tags = models.JSONField(default=list)
    content = models.JSONField()
    fork_origin = models.JSONField(null=True, default=None)
    version = models.PositiveIntegerField(default=1)
    generated_at = models.DateTimeField(default=timezone.now)
    updated_at = models.DateTimeField(default=timezone.now)


class Publication(models.Model):
    id = models.CharField(primary_key=True, max_length=32, default=new_id, editable=False)
    author = models.ForeignKey(User, on_delete=models.PROTECT)
    source_graph = models.OneToOneField(Graph, null=True, on_delete=models.SET_NULL, related_name='publication')
    status = models.CharField(max_length=16, default='active')
    latest_version = models.PositiveIntegerField(default=1)
    state_version = models.PositiveIntegerField(default=1)
    state_before_hide = models.CharField(max_length=16, null=True)
    created_at = models.DateTimeField(default=timezone.now)
    updated_at = models.DateTimeField(default=timezone.now)
    withdrawn_at = models.DateTimeField(null=True)
    hidden_at = models.DateTimeField(null=True)

    class Meta:
        indexes = [models.Index(fields=['status', 'updated_at'], name='publication_status_updated')]
        constraints = [
            models.CheckConstraint(condition=models.Q(status__in=['active', 'withdrawn', 'hidden']), name='valid_publication_status'),
            models.CheckConstraint(condition=models.Q(latest_version__gte=1, state_version__gte=1), name='positive_publication_versions'),
        ]


class PublicationRevision(models.Model):
    id = models.CharField(primary_key=True, max_length=32, default=new_id, editable=False)
    publication = models.ForeignKey(Publication, on_delete=models.PROTECT, related_name='revisions')
    version = models.PositiveIntegerField()
    source_graph_version = models.PositiveIntegerField()
    title = models.CharField(max_length=100)
    summary = models.TextField(blank=True)
    tags = models.JSONField(default=list)
    category = models.CharField(max_length=40)
    cover_url = models.URLField(max_length=2048, null=True)
    content = models.JSONField()
    attribution = models.JSONField(null=True)
    content_digest = models.CharField(max_length=64)
    generated_at = models.DateTimeField()
    published_at = models.DateTimeField(default=timezone.now, db_index=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=['publication', 'version'], name='unique_publication_revision'),
            models.CheckConstraint(condition=models.Q(version__gte=1), name='positive_public_revision'),
        ]


class PublicationSubmission(models.Model):
    id = models.CharField(primary_key=True, max_length=32, default=new_id, editable=False)
    submitter = models.ForeignKey(User, on_delete=models.PROTECT, related_name='submissions')
    source_graph = models.ForeignKey(Graph, null=True, on_delete=models.SET_NULL, related_name='submissions')
    source_version = models.PositiveIntegerField()
    payload = models.JSONField()
    digest = models.CharField(max_length=64)
    status = models.CharField(max_length=24, default='pending', db_index=True)
    review_comment = models.TextField(blank=True)
    reviewed_by = models.ForeignKey(User, null=True, on_delete=models.PROTECT, related_name='reviewed_submissions')
    submitted_at = models.DateTimeField(default=timezone.now)
    reviewed_at = models.DateTimeField(null=True)
    included_snapshot = models.ForeignKey(Snapshot, null=True, on_delete=models.PROTECT)
    included_topic_id = models.CharField(max_length=32, null=True)
    legacy_revision = models.OneToOneField(PublicationRevision, null=True, on_delete=models.PROTECT)

    class Meta:
        constraints = [
            models.CheckConstraint(condition=models.Q(status__in=['pending', 'changes_requested', 'approved', 'rejected', 'included']), name='valid_submission_status'),
            models.CheckConstraint(condition=models.Q(source_version__gte=1), name='positive_submission_version'),
        ]


class Approval(models.Model):
    snapshot = models.OneToOneField(Snapshot, primary_key=True, on_delete=models.PROTECT)
    approver = models.ForeignKey(User, on_delete=models.PROTECT)
    digest = models.CharField(max_length=64)
    signature = models.CharField(max_length=64)
    approved_at = models.DateTimeField(default=timezone.now)


class AuditLog(models.Model):
    id = models.CharField(primary_key=True, max_length=32, default=new_id, editable=False)
    actor_id = models.CharField(max_length=32)
    action = models.CharField(max_length=80)
    resource_type = models.CharField(max_length=32)
    resource_id = models.CharField(max_length=100)
    result = models.CharField(max_length=16)
    request_id = models.CharField(max_length=64)
    created_at = models.DateTimeField(default=timezone.now, db_index=True)
    details = models.JSONField(default=dict)
    previous_signature = models.CharField(max_length=64, default='')
    signature = models.CharField(max_length=64)


class Job(models.Model):
    id = models.CharField(primary_key=True, max_length=32, default=new_id, editable=False)
    owner = models.ForeignKey(User, on_delete=models.CASCADE)
    type = models.CharField(max_length=32)
    status = models.CharField(max_length=16, default='queued', db_index=True)
    stage = models.CharField(max_length=16, null=True)
    payload = models.JSONField()
    result = models.JSONField(null=True)
    error = models.JSONField(null=True)
    request_id = models.CharField(max_length=64)
    created_at = models.DateTimeField(default=timezone.now)
    updated_at = models.DateTimeField(default=timezone.now)
    finished_at = models.DateTimeField(null=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=['owner', 'type'], condition=models.Q(type='generate_graph', status__in=['queued', 'running']), name='one_generation_per_user'),
            models.UniqueConstraint(fields=['type'], condition=models.Q(type='refresh_snapshot', status__in=['queued', 'running']), name='one_global_refresh'),
        ]


class IdempotencyRecord(models.Model):
    scope = models.CharField(primary_key=True, max_length=64)
    fingerprint = models.CharField(max_length=64)
    response = models.JSONField(null=True)
    status_code = models.PositiveIntegerField(null=True)
    location = models.TextField(default='')
    expires_at = models.DateTimeField(db_index=True)


class RequestCache(models.Model):
    key = models.CharField(primary_key=True, max_length=64)
    payload = models.JSONField()
    expires_at = models.DateTimeField(db_index=True)


class Counter(models.Model):
    key = models.CharField(primary_key=True, max_length=160)
    count = models.PositiveIntegerField(default=0)
    expires_at = models.DateTimeField(db_index=True)


class UsageQuota(models.Model):
    key = models.CharField(primary_key=True, max_length=100)
    calls = models.PositiveIntegerField(default=0)
    tokens = models.PositiveIntegerField(default=0)
    reserved_cost = models.DecimalField(max_digits=12, decimal_places=6, default=0)


class AILease(models.Model):
    id = models.CharField(primary_key=True, max_length=32, default=new_id)
    user = models.ForeignKey(User, on_delete=models.CASCADE)
    expires_at = models.DateTimeField(db_index=True)


class Dependency(models.Model):
    name = models.CharField(primary_key=True, max_length=16)
    status = models.CharField(max_length=16)
    checked_at = models.DateTimeField(default=timezone.now)
