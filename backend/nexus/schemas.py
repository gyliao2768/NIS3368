"""Strict request schemas; all graph writes pass the same referential validator."""
import re
from datetime import datetime, timezone as datetime_timezone
from typing import Annotated, Literal, Union
from urllib.parse import urlsplit
from pydantic import BaseModel, ConfigDict, Field, StringConstraints, field_validator, model_validator

Text100 = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]
ID = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]
Summary = Annotated[str, StringConstraints(strip_whitespace=True, max_length=2000)]
Tags = Annotated[list[Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=30)]], Field(max_length=12)]
Version = Annotated[int, Field(strict=True, ge=1)]
Digest = Annotated[str, StringConstraints(pattern=r'^[a-f0-9]{64}$')]


class Strict(BaseModel):
    model_config = ConfigDict(extra='forbid', strict=True)

    @model_validator(mode='before')
    @classmethod
    def trim_text(cls, value):
        if isinstance(value, dict):
            return {
                key: item.strip() if isinstance(item, str) and key not in ('password', 'password_confirm') else item
                for key, item in value.items()
            }
        return value

    @field_validator('*')
    @classmethod
    def unique_tags(cls, value, info):
        if info.field_name == 'tags' and value is not None:
            return list(dict.fromkeys(value))
        return value


def safe_url(value, https_only=False):
    try:
        url = urlsplit(value)
        if (len(value) > 2048 or url.scheme not in (('https',) if https_only else ('http', 'https'))
                or not url.hostname or url.username or url.password or url.fragment or url.port not in (None, 80, 443)):
            raise ValueError('Invalid HTTP(S) URL')
        if any(ord(c) <= 32 or c == '\\' for c in value):
            raise ValueError('Invalid URL characters')
    except (ValueError, TypeError) as exc:
        raise ValueError('Invalid HTTP(S) URL') from exc
    return value


SOURCE_EXCERPT_LIMIT = 5000


class Source(Strict):
    id: ID
    url: str
    title: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=300)]
    publisher: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=160)] | None
    published_at: str | None
    fetched_at: str | None
    excerpt: Annotated[str, StringConstraints(strip_whitespace=True, max_length=SOURCE_EXCERPT_LIMIT)]

    @field_validator('url')
    @classmethod
    def url_check(cls, value):
        return safe_url(value)

    @field_validator('published_at', 'fetched_at')
    @classmethod
    def timestamp(cls, value):
        if value is not None:
            dt = datetime.fromisoformat(value.replace('Z', '+00:00'))
            if dt.tzinfo is None:
                raise ValueError('Timestamp must have timezone')
            return dt.astimezone(datetime_timezone.utc).isoformat().replace('+00:00', 'Z')
        return value


class Node(Strict):
    id: ID
    label: Text100
    category: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=40)]
    description: Summary
    source_ids: Annotated[list[ID], Field(max_length=100)]
    evidence_status: Literal['supported', 'insufficient']


class Edge(Strict):
    id: ID
    source_node_id: ID
    target_node_id: ID
    relation: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)]
    description: Summary
    source_ids: Annotated[list[ID], Field(max_length=100)]
    evidence_status: Literal['supported', 'insufficient']


class GraphContent(Strict):
    nodes: Annotated[list[Node], Field(max_length=50)]
    edges: Annotated[list[Edge], Field(max_length=640)]
    sources: Annotated[list[Source], Field(max_length=100)]

    @model_validator(mode='after')
    def references(self):
        for values in (self.nodes, self.edges, self.sources):
            if len({x.id for x in values}) != len(values):
                raise ValueError('Duplicate graph ID')
        node_ids = {x.id for x in self.nodes}
        source_ids = {x.id for x in self.sources}
        if len({x.url for x in self.sources}) != len(self.sources):
            raise ValueError('Duplicate source URL')
        for item in [*self.nodes, *self.edges]:
            item.source_ids = list(dict.fromkeys(item.source_ids))
            if not set(item.source_ids) <= source_ids:
                raise ValueError('Unknown source reference')
            if item.evidence_status == 'supported' and not item.source_ids:
                raise ValueError('Supported evidence requires a source')
        for edge in self.edges:
            if edge.source_node_id not in node_ids or edge.target_node_id not in node_ids:
                raise ValueError('Dangling edge')
        return self


class Login(Strict):
    username: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=64)]
    password: Annotated[str, StringConstraints(min_length=1, max_length=256)]


RESERVED_USERNAMES = frozenset({'admin', 'administrator', 'root', 'system', 'nexus', 'support', 'moderator'})


class Register(Strict):
    username: Annotated[str, StringConstraints(strip_whitespace=True, min_length=3, max_length=32, pattern=r'^[A-Za-z0-9_.-]+$')]
    password: Annotated[str, StringConstraints(min_length=10, max_length=256)]
    password_confirm: Annotated[str, StringConstraints(min_length=10, max_length=256)]

    @model_validator(mode='after')
    def check_registration(self):
        if self.username.casefold() in RESERVED_USERNAMES:
            raise ValueError('该用户名不可用')
        if self.password != self.password_confirm:
            raise ValueError('两次输入的密码不一致')
        return self


class ReviewRegistration(Strict):
    decision: Literal['approved', 'rejected']
    reason: Annotated[str, StringConstraints(strip_whitespace=True, max_length=300)] = ''


class RepositoryInput(Strict):
    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=60)]


class Generate(Strict):
    repository_id: ID
    topic: Text100
    source_urls: Annotated[list[str], Field(max_length=3)] = Field(default_factory=list)

    @field_validator('source_urls')
    @classmethod
    def urls(cls, values):
        values = [x.strip() for x in values]
        if len(set(values)) != len(values):
            raise ValueError('Duplicate source URL')
        return values  # URL policy maps unsafe targets to SOURCE_URL_REJECTED at admission.


class Expand(Strict):
    graph_id: ID
    node_id: ID
    expected_version: Version


class CopyGraph(Strict):
    public_topic_id: ID
    snapshot_id: ID


class SubmitGraph(Strict):
    expected_version: Version
    category: Annotated[str, StringConstraints(min_length=1, max_length=40)]
    cover_url: str | None = None
    confirm_submission: Literal[True]

    @field_validator('confirm_submission', mode='before')
    @classmethod
    def explicit_confirmation(cls, value):
        if value is not True:
            raise ValueError('Explicit submission confirmation is required')
        return value

    @field_validator('cover_url')
    @classmethod
    def cover_check(cls, value):
        return safe_url(value, https_only=True) if value is not None else None


class ReviewSubmission(Strict):
    expected_digest: Digest
    decision: Literal['approved', 'rejected', 'changes_requested']
    comment: Annotated[str, StringConstraints(max_length=500)] = ''

    @model_validator(mode='after')
    def require_comment(self):
        if self.decision != 'approved' and not self.comment:
            raise ValueError('拒绝或要求修改时需要审核意见')
        return self


class IncludeSubmission(Strict):
    submission_id: ID
    expected_digest: Digest
    expected_submission_digest: Digest


class Empty(Strict):
    pass


class Metadata(Strict):
    op: Literal['set_metadata']
    title: Text100 | None = None
    summary: Summary | None = None
    tags: Tags | None = None

    @model_validator(mode='after')
    def supplied(self):
        fields = self.model_fields_set - {'op'}
        if not fields or any(getattr(self, f) is None for f in fields):
            raise ValueError('Supply at least one non-null metadata field')
        return self


class UpsertNode(Strict):
    op: Literal['upsert_node']
    node: Node


class UpsertEdge(Strict):
    op: Literal['upsert_edge']
    edge: Edge


class RemoveNode(Strict):
    op: Literal['remove_node']
    node_id: ID


class RemoveEdge(Strict):
    op: Literal['remove_edge']
    edge_id: ID


Operation = Annotated[Union[Metadata, UpsertNode, UpsertEdge, RemoveNode, RemoveEdge], Field(discriminator='op')]


class EditGraph(Strict):
    expected_version: Version
    operations: Annotated[list[Operation], Field(min_length=1, max_length=100)]


class Refresh(Strict):
    mode: Literal['collect', 'clone'] = 'collect'
    base_snapshot_id: ID | None = None

    @model_validator(mode='after')
    def combination(self):
        if (self.mode == 'clone' and self.base_snapshot_id is None) or (self.mode == 'collect' and 'base_snapshot_id' in self.model_fields_set):
            raise ValueError('base_snapshot_id is required only in clone mode')
        return self


class Approve(Strict):
    expected_digest: Digest
    reason: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=500)] = '审核通过'


class Publish(Strict):
    expected_digest: Digest
    expected_active_snapshot_id: ID | None


class Rollback(Strict):
    expected_active_snapshot_id: ID
    reason: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=500)]


class DraftTopicInput(Strict):
    slug: Annotated[str, StringConstraints(min_length=1, max_length=80, pattern=r'^[a-z0-9]+(?:-[a-z0-9]+)*$')]
    title: Text100
    summary: Summary
    category: Annotated[str, StringConstraints(min_length=1, max_length=40)]
    tags: Tags
    cover_url: str | None = None
    graph: GraphContent

    @field_validator('graph')
    @classmethod
    def nonempty_graph(cls, value):
        if not value.nodes:
            raise ValueError('Draft graph must contain at least one node')
        return value

    @field_validator('cover_url')
    @classmethod
    def cover(cls, value):
        return safe_url(value, True) if value is not None else None

    @field_validator('category')
    @classmethod
    def category_check(cls, value):
        from django.conf import settings
        if value not in {x['id'] for x in settings.CATEGORIES}:
            raise ValueError('Unknown category')
        return value


class CreateTopic(Strict):
    expected_digest: Digest
    topic: DraftTopicInput


class PatchTopic(Strict):
    expected_digest: Digest
    changes: dict

    @field_validator('changes')
    @classmethod
    def changes_check(cls, value):
        allowed = set(DraftTopicInput.model_fields)
        if not value or not set(value) <= allowed or any(v is None and k != 'cover_url' for k, v in value.items()):
            raise ValueError('Invalid draft changes')
        return value


class GeneratedGraph(Strict):
    @field_validator('graph', check_fields=False)
    @classmethod
    def nonempty(cls, value):
        if not value.nodes:
            raise ValueError('Generated graph must contain at least one node')
        return value

    title: Text100
    summary: Summary
    tags: Tags
    graph: GraphContent


class NodeResearch(Strict):
    summary: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=2500)]
    source_ids: Annotated[list[ID], Field(max_length=8)]
