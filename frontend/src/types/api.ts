export type DateTime = string
export type Category = { id: string; label: string }
export type Role = 'user' | 'admin'
export type User = { id: string; username: string; role: Role }

export interface ErrorResponse {
  code: string
  message: string
  retryable: boolean
  request_id: string
  details?: Record<string, unknown>
}

export interface SessionResponse {
  user: User
  csrf_token: string
  expires_at: DateTime
}

export interface RegisterResponse {
  id: string
  username: string
  status: 'pending'
  message: string
}

export interface RegistrationRequest {
  id: string
  username: string
  created_at: DateTime
}

export interface Page<T> {
  items: T[]
  next_cursor: string | null
}

export interface Health {
  status: 'ok' | 'degraded'
  snapshot_id: string | null
  snapshot_updated_at: DateTime | null
}

export interface Repository {
  id: string
  owner_id: string
  name: string
  visibility: 'private'
  created_at: DateTime
}

export interface TopicCard {
  submission_origin?: { submission_id: string; author: PublicAuthor }
  id: string
  slug: string
  title: string
  summary: string
  category: string
  tags: string[]
  cover_url: string | null
  updated_at: DateTime
}

export interface TopicList extends Page<TopicCard> {
  categories: Category[]
  snapshot_id: string | null
  updated_at: DateTime | null
}

export interface TopicDetail {
  topic: TopicCard
  snapshot_id: string
  sources: Source[]
  related_topics: TopicCard[]
}

export interface Recommendations {
  items: { topic: TopicCard; matched_tags: string[] }[]
  snapshot_id: string | null
}

export interface GraphCard {
  fork_origin?: ForkOrigin | null
  id: string
  repository_id: string
  topic_id: string | null
  title: string
  summary: string
  tags: string[]
  version: number
  node_count: number
  updated_at: DateTime
}

export interface RepositoryGraphs extends Page<GraphCard> {
  repository_id: string
}

export interface Source {
  id: string
  url: string
  title: string
  publisher: string | null
  published_at: DateTime | null
  fetched_at: DateTime | null
  excerpt: string
}

type Evidence = 'supported' | 'insufficient'

export interface GraphNode {
  id: string
  label: string
  category: string
  description: string
  source_ids: string[]
  evidence_status: Evidence
}

export interface GraphEdge {
  id: string
  source_node_id: string
  target_node_id: string
  relation: string
  description: string
  source_ids: string[]
  evidence_status: Evidence
}

export interface GraphContent {
  nodes: GraphNode[]
  edges: GraphEdge[]
  sources: Source[]
}

type GraphIdentity =
  | { mode: 'snapshot'; topic_id: string; snapshot_id: string; graph_id: null; repository_id: null; version: null }
  | { mode: 'live'; topic_id: string | null; snapshot_id: string | null; graph_id: string; repository_id: string; version: number }

export type GraphResponse = GraphContent & GraphIdentity & {
  fork_origin?: ForkOrigin | null
  submission_origin?: { submission_id: string; author: PublicAuthor }
  title: string
  summary: string
  tags: string[]
  generated_at: DateTime
  updated_at: DateTime
}

export type PrivateGraph = Extract<GraphResponse, { mode: 'live' }>
export type PublicGraph = Extract<GraphResponse, { mode: 'snapshot' }>

export type ForkOrigin =
  | { kind: 'official'; topic_id: string; snapshot_id: string }
  | { kind: 'community'; publication_id: string; publication_version: number; title: string; author: PublicAuthor }

export interface PublicAuthor { id: string; username: string }
export type SubmissionStatus = 'pending' | 'changes_requested' | 'approved' | 'rejected' | 'included'
export interface PublicationSubmission {
  id: string
  submitter: PublicAuthor
  source_graph_id?: string | null
  source_version: number
  payload: {
    title: string
    summary: string
    tags: string[]
    category: string
    cover_url: string | null
    graph: GraphContent
    attribution: ForkOrigin | null
    generated_at: DateTime
    author: PublicAuthor
  }
  digest: string
  status: SubmissionStatus
  review_comment: string
  reviewed_by: PublicAuthor | null
  submitted_at: DateTime
  reviewed_at: DateTime | null
  included_snapshot_id: string | null
  included_topic_id: string | null
  included_snapshot_status: SnapshotStatus | null
  imported_from_legacy: boolean
}

export interface GraphDelta extends GraphContent {
  graph_id: string
  base_version: number
  version: number
  updated_at: DateTime
}

export type GraphOperation =
  | { op: 'set_metadata'; title?: string; summary?: string; tags?: string[] }
  | { op: 'upsert_node'; node: GraphNode }
  | { op: 'remove_node'; node_id: string }
  | { op: 'upsert_edge'; edge: GraphEdge }
  | { op: 'remove_edge'; edge_id: string }

export type JobStage = 'searching' | 'analyzing' | 'validating' | 'collecting' | 'processing' | 'cloning'
export type NodeResearchResult = { node_id: string; summary: string; sources: Source[] }
export type NodeArticleResult = { node_id: string; article: string }
export type JobResult = GraphDelta | NodeArticleResult | NodeResearchResult | { repository_id: string; graph_id: string } | { snapshot_id: string }

export interface JobAccepted {
  job_id: string
  status: 'queued'
  status_url: string
  poll_after_ms: number
}

export interface Job {
  id: string
  type: 'generate_graph' | 'refresh_snapshot' | 'node_research' | 'node_article' | 'expand_graph'
  status: 'queued' | 'running' | 'succeeded' | 'failed'
  stage: JobStage | null
  created_at: DateTime
  updated_at: DateTime
  finished_at: DateTime | null
  result: JobResult | null
  error: ErrorResponse | null
  poll_after_ms: number | null
}

export type SnapshotStatus = 'draft' | 'approved' | 'published' | 'archived'
export type RefreshInput = { mode: 'collect' } | { mode: 'clone'; base_snapshot_id: string }

export interface Snapshot {
  id: string
  status: SnapshotStatus
  mode: RefreshInput['mode']
  schema_version: number
  content_digest: string
  topic_count: number
  base_snapshot_id: string | null
  generated_at: DateTime
  updated_at: DateTime
  approved_at: DateTime | null
  published_at: DateTime | null
}

export interface SnapshotList extends Page<Snapshot> {
  active_snapshot_id: string | null
}

export interface SnapshotDetail {
  snapshot: Snapshot
  topics: TopicCard[]
  topic: TopicCard | null
  graph: PublicGraph | null
  active_snapshot_id: string | null
}

export interface SnapshotPublication {
  snapshot: Snapshot
  active_snapshot_id: string
  previous_snapshot_id: string | null
}

export interface AuditLog {
  id: string
  actor_id: string
  action: string
  resource_type: string
  resource_id: string
  result: 'success' | 'denied' | 'failure'
  request_id: string
  created_at: DateTime
  details: Record<string, unknown>
}

export interface DraftTopicInput {
  slug: string
  title: string
  summary: string
  category: string
  tags: string[]
  cover_url?: string | null
  graph: GraphContent
}

export type DraftTopicPatch = Partial<DraftTopicInput>

export interface DependencyStatus {
  status: 'ok' | 'degraded' | 'unknown'
  checked_at: DateTime | null
}

export interface AdminStatus {
  status: 'ok' | 'degraded'
  active_snapshot_id: string | null
  snapshot_updated_at: DateTime | null
  dependencies: { sqlite: DependencyStatus; search: DependencyStatus; llm: DependencyStatus }
  cache: { entries: number; expired_entries: number }
  jobs: { queued: number; running: number }
  categories: Category[]
  checked_at: DateTime
}
