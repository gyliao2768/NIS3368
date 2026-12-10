import type {
  AdminStatus, AuditLog, DraftTopicInput, DraftTopicPatch, GraphCard, GraphDelta, GraphNode, GraphOperation,
  Job, JobAccepted, JobStage, Page, PrivateGraph, PublicGraph, RefreshInput, Repository, SessionResponse,
  Snapshot, SnapshotStatus, TopicCard, User,
} from '../../types/api'
import { checkDraftGraph } from '../../utils/content'
import { operationId } from '../api/client'
import { categories, createCatalog, demoPublishedAt, demoSnapshotId, getTopicDetail, recommend, topicMatches, type CatalogEntry } from './catalog'

const storageKey = 'nexus-demo-state-v1'
const now = () => new Date().toISOString()
type DemoSnapshot = { snapshot: Snapshot; entries: CatalogEntry[] }
type DemoJob = {
  job: Job
  owner: string
  input: { repository_id: string; topic: string } | RefreshInput
}
type Replay = { route: string; signature: string; status: number; value: unknown; expires: number }
interface DemoState {
  session: SessionResponse | null
  repositories: Repository[]
  graphs: PrivateGraph[]
  snapshots: DemoSnapshot[]
  active: string
  jobs: DemoJob[]
  audit: AuditLog[]
  replay: Record<string, Replay>
}

const users: Record<string, User> = {
  demo: { id: 'demo-user', username: 'demo', role: 'user' },
  admin: { id: 'demo-admin', username: 'admin', role: 'admin' },
}
let memory: DemoState | null = null

function load(): DemoState {
  try {
    const stored = localStorage.getItem(storageKey)
    if (stored) return JSON.parse(stored) as DemoState
  } catch { /* The in-memory copy handles unavailable browser storage. */ }
  if (memory) return structuredClone(memory)
  const entries = createCatalog(demoSnapshotId)
  return {
    session: null, graphs: [], jobs: [], audit: [], replay: {}, active: demoSnapshotId,
    repositories: Object.values(users).map(user => ({
      id: `repo-${user.id}`, owner_id: user.id, name: '我的图谱', visibility: 'private', created_at: demoPublishedAt,
    })),
    snapshots: [{
      entries,
      snapshot: {
        id: demoSnapshotId, status: 'published', mode: 'collect', schema_version: 1, content_digest: 'a'.repeat(64),
        topic_count: entries.length, base_snapshot_id: null, generated_at: demoPublishedAt,
        updated_at: demoPublishedAt, approved_at: demoPublishedAt, published_at: demoPublishedAt,
      },
    }],
  }
}

function save(state: DemoState) {
  memory = structuredClone(state)
  try { localStorage.setItem(storageKey, JSON.stringify(state)) } catch { /* Keep the current tab usable. */ }
}

class DemoError extends Error {
  constructor(readonly status: number, readonly code: string, message: string, readonly details?: Record<string, unknown>) {
    super(message)
  }
}

const fail = (status: number, code: string, message: string, details?: Record<string, unknown>): never => {
  throw new DemoError(status, code, message, details)
}
function required<T>(value: T | undefined | null): T {
  return value ?? fail(404, 'RESOURCE_NOT_FOUND', '找不到该资源。')
}
function flagSnapshot(expected: string | null, state: DemoState) {
  if (expected !== state.active) fail(409, 'SNAPSHOT_CHANGED', '公开快照已切换，请重新加载。')
}
function guardVersion(graph: PrivateGraph, version: number) {
  if (graph.version !== version) fail(409, 'VERSION_CONFLICT', '图谱已更新，请重新加载。', { current_version: graph.version })
}

function page<T>(items: T[], query: URLSearchParams, fallback = 20): Page<T> {
  const limit = Number(query.get('limit') ?? fallback)
  const cursor = query.get('cursor')
  const offset = cursor === null ? 0 : cursor.startsWith('demo-') ? Number(cursor.slice(5)) : NaN
  if (!Number.isInteger(offset) || offset < 0 || offset > items.length) fail(422, 'INVALID_CURSOR', '分页游标已失效。')
  return {
    items: items.slice(offset, offset + limit),
    next_cursor: offset + limit < items.length ? `demo-${offset + limit}` : null,
  }
}

function createGraph(repositoryId: string, topic: string): PrivateGraph {
  const id = operationId()
  const timestamp = now()
  const items = [topic, '基本概念', '研究方法', '应用与展望']
  return {
    mode: 'live', version: 1, graph_id: id, repository_id: repositoryId, topic_id: null, snapshot_id: null,
    title: topic, summary: '本地图谱演示，可在私有仓库中编辑和继续展开。', tags: ['工程', '材料'],
    generated_at: timestamp, updated_at: timestamp, sources: [],
    nodes: items.map((label, index) => ({
      id: `n${index + 1}`, label, category: index === 0 ? '核心主题' : '待研究',
      description: index === 0 ? '这是本地演示生成的主题。' : '在联调环境中，此处显示模型检索并校验后的信息。',
      source_ids: [], evidence_status: 'insufficient',
    })),
    edges: items.slice(1).map((label, index) => ({
      id: `e${index + 1}`, source_node_id: 'n1', target_node_id: `n${index + 2}`,
      relation: label, description: '', source_ids: [], evidence_status: 'insufficient',
    })),
  }
}

async function digest(entries: CatalogEntry[]) {
  const input = new TextEncoder().encode(JSON.stringify(entries))
  if (!crypto.subtle) return operationId().replaceAll('-', '').repeat(2)
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', input))
  return Array.from(hash, byte => byte.toString(16).padStart(2, '0')).join('')
}

async function tickJob(state: DemoState, entry: DemoJob) {
  if (entry.job.finished_at) return
  const input = entry.input
  const stages: JobStage[] = 'repository_id' in input ? ['searching', 'analyzing', 'validating']
    : input.mode === 'clone' ? ['cloning', 'validating'] : ['collecting', 'processing', 'validating']
  const index = Math.floor((Date.now() - Date.parse(entry.job.created_at) - 450) / 1350)
  if (index < 0) return
  entry.job.status = 'running'
  entry.job.updated_at = now()
  entry.job.stage = stages[index] ?? null
  if (index < stages.length) return

  if ('repository_id' in input) {
    const graph = createGraph(input.repository_id, input.topic)
    state.graphs.unshift(graph)
    entry.job.result = { repository_id: input.repository_id, graph_id: graph.graph_id }
  } else {
    const id = operationId()
    const parent = input.mode === 'clone' ? required(state.snapshots.find(item => item.snapshot.id === input.base_snapshot_id)) : null
    const entries = parent ? parent.entries.map(item => ({
      topic: { ...item.topic }, graph: { ...item.graph, snapshot_id: id },
    })) : createCatalog(id)
    state.snapshots.unshift({
      entries,
      snapshot: {
        id, status: 'draft', mode: input.mode, schema_version: 1, content_digest: await digest(entries),
        topic_count: entries.length, base_snapshot_id: parent?.snapshot.id ?? null,
        generated_at: now(), updated_at: now(), approved_at: null, published_at: null,
      },
    })
    entry.job.result = { snapshot_id: id }
  }
  entry.job.status = 'succeeded'
  entry.job.finished_at = now()
  entry.job.poll_after_ms = null
}

function upsert<T extends { id: string }>(list: T[], item: T) {
  const index = list.findIndex(old => old.id === item.id)
  if (index < 0) list.push(item)
  else list[index] = item
}

function applyOperations(graph: PrivateGraph, operations: GraphOperation[]) {
  for (const operation of operations) {
    switch (operation.op) {
      case 'set_metadata':
        if (operation.title !== undefined) graph.title = operation.title
        if (operation.summary !== undefined) graph.summary = operation.summary
        if (operation.tags !== undefined) graph.tags = operation.tags
        break
      case 'upsert_node':
        upsert(graph.nodes, operation.node)
        break
      case 'remove_node':
        graph.nodes = graph.nodes.filter(node => node.id !== operation.node_id)
        graph.edges = graph.edges.filter(edge => edge.source_node_id !== operation.node_id && edge.target_node_id !== operation.node_id)
        break
      case 'upsert_edge':
        upsert(graph.edges, operation.edge)
        break
      case 'remove_edge':
        graph.edges = graph.edges.filter(edge => edge.id !== operation.edge_id)
        break
    }
  }
  if (graph.nodes.length > 50) fail(409, 'GRAPH_NODE_LIMIT', '图谱已达到 50 个节点的上限。')
  if (graph.nodes.length) {
    try { checkDraftGraph(graph) } catch (error) { fail(422, 'INVALID_GRAPH', (error as Error).message) }
  }
  graph.version++
  graph.updated_at = now()
}

function expand(graph: PrivateGraph, nodeId: string): GraphDelta {
  const parent = required(graph.nodes.find(node => node.id === nodeId))
  if (graph.nodes.length >= 50) fail(409, 'GRAPH_NODE_LIMIT', '图谱已达到 50 个节点的上限。')
  const labels = ['关键概念', '实验记录', '应用场景']
    .map(label => `${parent.label} · ${label}`)
    .filter(label => !graph.nodes.some(node => node.label === label))
    .slice(0, 50 - graph.nodes.length)
  const nodes: GraphNode[] = labels.map(label => ({
    id: operationId(), label, category: '待研究', description: '本地演示补充的探索分支。',
    source_ids: [], evidence_status: 'insufficient',
  }))
  const edges = nodes.map(node => ({
    id: operationId(), source_node_id: parent.id, target_node_id: node.id, relation: '可进一步探索',
    description: '演示关系，等待资料核验。', source_ids: [], evidence_status: 'insufficient' as const,
  }))
  const base = graph.version
  if (nodes.length) {
    graph.version++
    graph.updated_at = now()
    graph.nodes.push(...nodes)
    graph.edges.push(...edges)
  }
  return { graph_id: graph.graph_id, base_version: base, version: graph.version, updated_at: graph.updated_at, nodes, edges, sources: [] }
}

function jobAccepted(entry: DemoJob): JobAccepted {
  return { job_id: entry.job.id, status: 'queued', status_url: `/api/jobs/${entry.job.id}`, poll_after_ms: 750 }
}

async function route(url: URL, init: RequestInit, state: DemoState, requestId: string): Promise<[number, unknown]> {
  const path = url.pathname
  const [, , group, first, second, third, fourth] = path.split('/').map(decodeURIComponent)
  const query = url.searchParams
  const method = init.method ?? 'GET'
  const headers = new Headers(init.headers)
  const data = typeof init.body === 'string' ? JSON.parse(init.body) : {}
  const publicSnapshot = required(state.snapshots.find(item => item.snapshot.id === state.active))
  const entries = publicSnapshot.entries

  if (path === '/api/auth/login' && method === 'POST') {
    const user = users[data.username]
    if (!user || data.password !== 'nexus-demo') fail(401, 'INVALID_CREDENTIALS', '账号或密码不正确。')
    state.session = { user, csrf_token: operationId(), expires_at: new Date(Date.now() + 8 * 3600_000).toISOString() }
    return [200, state.session]
  }
  if (path === '/api/health') {
    return [200, { status: 'ok', snapshot_id: state.active, snapshot_updated_at: publicSnapshot.snapshot.published_at }]
  }
  if (group === 'topics') {
    if (!first) {
      const category = query.get('category')
      const matches = entries.map(item => item.topic).filter(topic =>
        (!category || category === topic.category) && topicMatches(topic, query.get('q') ?? ''))
        .sort((a, b) => b.updated_at.localeCompare(a.updated_at) || a.id.localeCompare(b.id))
      return [200, { ...page(matches, query, 12), categories, snapshot_id: state.active, updated_at: publicSnapshot.snapshot.published_at }]
    }
    if (query.has('snapshot_id')) flagSnapshot(query.get('snapshot_id'), state)
    const entry = required(entries.find(item => item.topic.id === first))
    return [200, second === 'graph' ? entry.graph : getTopicDetail(entry, entries)]
  }

  const graphContext = query.get('graph_id')
  const publicRecommendation = group === 'recommendations' && !graphContext
  const session = state.session && Date.parse(state.session.expires_at) > Date.now() ? state.session : null
  if (!session && !publicRecommendation) fail(401, 'UNAUTHENTICATED', '请先登录。')
  if (method !== 'GET' && headers.get('X-CSRF-Token') !== session?.csrf_token) fail(403, 'CSRF_INVALID', '会话校验失败，请重试。')
  const user = session?.user
  if (group === 'admin' && user?.role !== 'admin') fail(403, 'FORBIDDEN', '需要管理员权限。')
  const owner = user?.id ?? ''
  const repository = (id: string) => required(state.repositories.find(item => item.id === id && item.owner_id === owner))
  const graph = (id: string) => required(state.graphs.find(item => item.graph_id === id && state.repositories.some(repo => repo.id === item.repository_id && repo.owner_id === owner)))
  const audit = (action: string, resource_type: string, resource_id: string, details: Record<string, unknown> = {}) => {
    state.audit.unshift({ id: operationId(), actor_id: owner, action, resource_type, resource_id, result: 'success', request_id: requestId, created_at: now(), details })
  }

  if (group === 'auth') {
    if (first === 'me') return [200, session]
    state.session = null
    return [204, null]
  }
  if (group === 'recommendations') {
    const ids = query.getAll('topic_ids')
    if (!graphContext && !ids.length) fail(422, 'INVALID_INPUT', '请选择推荐上下文。')
    for (const id of ids) required(entries.find(item => item.topic.id === id))
    return [200, recommend(entries, state.active, ids, graphContext ? graph(graphContext) : undefined, Number(query.get('limit') ?? 6))]
  }
  if (group === 'jobs') {
    const entry = required(state.jobs.find(item => item.job.id === first && item.owner === owner))
    if (entry.job.type === 'refresh_snapshot' && user?.role !== 'admin') fail(403, 'FORBIDDEN', '需要管理员权限。')
    return [200, entry.job]
  }

  const startJob = (type: Job['type'], input: DemoJob['input']) => {
    const current = state.jobs.find(item => item.job.type === type && !item.job.finished_at && (type !== 'generate_graph' || item.owner === owner))
    if (current) fail(409, 'JOB_ALREADY_RUNNING', '已有任务正在处理。', current.owner === owner ? { job_id: current.job.id } : undefined)
    const entry: DemoJob = {
      input, owner,
      job: { id: operationId(), type, status: 'queued', stage: null, created_at: now(), updated_at: now(), finished_at: null, result: null, error: null, poll_after_ms: 750 },
    }
    state.jobs.unshift(entry)
    return entry
  }

  const mutateOnce = async (run: () => [number, unknown] | Promise<[number, unknown]>): Promise<[number, unknown]> => {
    const key = headers.get('Idempotency-Key')
    if (!key) return fail(422, 'INVALID_INPUT', '缺少幂等键。')
    const replayKey = `${owner}:${key}`
    const signature = JSON.stringify(data)
    const existing = state.replay[replayKey]
    if (existing && existing.expires > Date.now()) {
      if (existing.route !== path || existing.signature !== signature) return fail(409, 'IDEMPOTENCY_CONFLICT', '幂等键已用于其他请求。')
      return [existing.status, existing.value]
    }
    const [status, value] = await run()
    state.replay[replayKey] = { route: path, signature, status, value: structuredClone(value), expires: Date.now() + 86400_000 }
    return [status, value]
  }

  if (group === 'graphs') {
    if (first === 'generate') {
      repository(data.repository_id)
      return mutateOnce(() => [202, jobAccepted(startJob('generate_graph', data))])
    }
    const item = graph(data.graph_id)
    return mutateOnce(() => {
      guardVersion(item, data.expected_version)
      return [200, expand(item, data.node_id)]
    })
  }
  if (group === 'me' && first === 'repositories') {
    if (!second && method === 'GET') {
      return [200, page(state.repositories.filter(item => item.owner_id === owner).sort((a, b) => b.created_at.localeCompare(a.created_at)), query)]
    }
    if (!second) {
      if (state.repositories.some(item => item.owner_id === owner && item.name.toLowerCase() === String(data.name).toLowerCase())) {
        return fail(409, 'DUPLICATE_NAME', '已有同名私有仓库。')
      }
      const created: Repository = { id: operationId(), owner_id: owner, name: data.name, visibility: 'private', created_at: now() }
      state.repositories.unshift(created)
      return [201, created]
    }
    const repo = repository(second)
    if (method === 'GET') {
      const cards: GraphCard[] = state.graphs.filter(item => item.repository_id === repo.id && topicMatches(item, query.get('q') ?? ''))
        .sort((a, b) => b.updated_at.localeCompare(a.updated_at) || a.graph_id.localeCompare(b.graph_id))
        .map(item => ({
          id: item.graph_id, repository_id: item.repository_id, topic_id: item.topic_id, title: item.title,
          summary: item.summary, tags: item.tags, node_count: item.nodes.length, updated_at: item.updated_at, version: item.version,
        }))
      return [200, { ...page(cards, query), repository_id: repo.id }]
    }
    return mutateOnce(() => {
      flagSnapshot(data.snapshot_id, state)
      const original = required(entries.find(item => item.topic.id === data.public_topic_id)).graph
      const copy: PrivateGraph = {
        ...structuredClone(original), mode: 'live', graph_id: operationId(), repository_id: repo.id, version: 1, updated_at: now(),
      }
      state.graphs.unshift(copy)
      return [201, copy]
    })
  }
  if (group === 'me' && first === 'graphs') {
    const item = graph(second)
    if (method === 'GET') return [200, item]
    guardVersion(item, method === 'DELETE' ? Number(query.get('expected_version')) : data.expected_version)
    if (method === 'PATCH') {
      applyOperations(item, data.operations)
      return [200, item]
    }
    state.graphs = state.graphs.filter(other => other.graph_id !== item.graph_id)
    audit('graph.delete', 'graph', item.graph_id)
    return [204, null]
  }

  if (group === 'admin') {
    if (first === 'status') {
      const unknown = { status: 'unknown', checked_at: null } as const
      const result: AdminStatus = {
        status: 'ok', active_snapshot_id: state.active, snapshot_updated_at: publicSnapshot.snapshot.published_at,
        dependencies: { sqlite: { status: 'ok', checked_at: now() }, search: unknown, llm: unknown },
        cache: { entries: 0, expired_entries: 0 },
        jobs: { queued: state.jobs.filter(item => item.job.status === 'queued').length, running: state.jobs.filter(item => item.job.status === 'running').length },
        categories, checked_at: now(),
      }
      return [200, result]
    }
    if (first === 'refresh') {
      return mutateOnce(() => {
        if (data.mode === 'clone') {
          const base = required(state.snapshots.find(item => item.snapshot.id === data.base_snapshot_id))
          if (!['published', 'archived'].includes(base.snapshot.status)) fail(409, 'INVALID_SNAPSHOT_STATE', '只能复制已发布或已归档的快照。')
        }
        const entry = startJob('refresh_snapshot', { mode: 'collect', ...data })
        audit('snapshot.refresh', 'job', entry.job.id)
        return [202, jobAccepted(entry)]
      })
    }
    if (first === 'audit-logs') {
      const keys = ['actor_id', 'action', 'resource_type', 'resource_id', 'request_id', 'result'] as const
      const items = state.audit.filter(item => keys.every(key => !query.has(key) || query.get(key) === item[key]) &&
        (!query.has('from') || Date.parse(item.created_at) >= Date.parse(query.get('from')!)) &&
        (!query.has('to') || Date.parse(item.created_at) < Date.parse(query.get('to')!)))
      return [200, page(items, query)]
    }
    if (!second) {
      const list = state.snapshots.map(item => item.snapshot).filter(item => !query.has('status') || query.get('status') === item.status)
      return [200, { ...page(list, query), active_snapshot_id: state.active }]
    }
    const entry = required(state.snapshots.find(item => item.snapshot.id === second))
    const snapshot = entry.snapshot
    if (method === 'GET') {
      const topic = query.has('topic_id') ? required(entry.entries.find(item => item.topic.id === query.get('topic_id'))) : null
      return [200, { snapshot, topics: entry.entries.map(item => item.topic), topic: topic?.topic ?? null, graph: topic?.graph ?? null, active_snapshot_id: state.active }]
    }
    const demandStatus = (status: SnapshotStatus) => {
      if (snapshot.status !== status) fail(409, 'INVALID_SNAPSHOT_STATE', '快照状态不符合该操作。')
    }
    const demandDigest = (expected: string | null) => {
      if (snapshot.content_digest !== expected) fail(409, 'DIGEST_MISMATCH', '草稿内容已变化，请重新加载。')
    }
    if (!third && method === 'DELETE') {
      const status = query.get('expected_status')
      const expectedDigest = query.get('expected_digest')
      if (!expectedDigest || (status !== 'draft' && status !== 'approved')) {
        return fail(422, 'INVALID_INPUT', '需要有效的快照状态和摘要。')
      }
      demandStatus(status)
      demandDigest(expectedDigest)
      state.snapshots = state.snapshots.filter(item => item !== entry)
      audit('snapshot.delete', 'snapshot', snapshot.id, { status, digest: expectedDigest })
      return [200, { deleted_snapshot_id: snapshot.id }]
    }
    if (third === 'approve') {
      demandStatus('draft')
      demandDigest(data.expected_digest)
      if (!entry.entries.length) fail(422, 'INVALID_GRAPH', '空快照无法审批。')
      snapshot.status = 'approved'
      snapshot.approved_at = now()
      snapshot.updated_at = now()
      audit('snapshot.approve', 'snapshot', snapshot.id, { reason: data.reason, digest: snapshot.content_digest })
      return [200, { snapshot }]
    }
    if (third === 'publish' || third === 'rollback') {
      demandStatus(third === 'publish' ? 'approved' : 'archived')
      flagSnapshot(data.expected_active_snapshot_id, state)
      if (third === 'publish') demandDigest(data.expected_digest)
      publicSnapshot.snapshot.status = 'archived'
      publicSnapshot.snapshot.updated_at = now()
      snapshot.status = 'published'
      snapshot.published_at = now()
      snapshot.updated_at = now()
      const previous = state.active
      state.active = snapshot.id
      audit(`snapshot.${third}`, 'snapshot', snapshot.id, { previous_snapshot_id: previous, reason: data.reason })
      return [200, { snapshot, active_snapshot_id: state.active, previous_snapshot_id: previous }]
    }
    if (third === 'topics') {
      demandStatus('draft')
      demandDigest(method === 'DELETE' ? query.get('expected_digest') : data.expected_digest)
      const current = fourth ? required(entry.entries.find(item => item.topic.id === fourth)) : null
      const changes: DraftTopicInput | DraftTopicPatch = method === 'POST' ? data.topic : data.changes
      const topicId = current?.topic.id ?? operationId()
      if (method === 'DELETE') {
        entry.entries = entry.entries.filter(item => item.topic.id !== topicId)
      } else {
        const { graph: newGraph, ...fields } = changes
        if (fields.slug && entry.entries.some(item => item.topic.slug === fields.slug && item.topic.id !== topicId)) {
          fail(409, 'DUPLICATE_SLUG', '此快照内已有相同的 slug。')
        }
        const card = {
          id: topicId, cover_url: null, ...current?.topic, ...fields, updated_at: now(),
        } as TopicCard
        const content = newGraph ?? required(current?.graph)
        const nextGraph: PublicGraph = {
          nodes: content.nodes, edges: content.edges, sources: content.sources,
          mode: 'snapshot', topic_id: topicId, snapshot_id: snapshot.id, version: null, graph_id: null, repository_id: null,
          title: card.title, summary: card.summary, tags: card.tags,
          generated_at: current?.graph.generated_at ?? now(), updated_at: now(),
        }
        entry.entries = [...entry.entries.filter(item => item.topic.id !== topicId), { topic: card, graph: nextGraph }]
      }
      snapshot.content_digest = await digest(entry.entries)
      snapshot.updated_at = now()
      snapshot.topic_count = entry.entries.length
      audit(`snapshot.topic.${method === 'POST' ? 'create' : method === 'PATCH' ? 'update' : 'delete'}`, 'topic', topicId, { snapshot_id: snapshot.id })
      if (method === 'DELETE') return [200, { snapshot, deleted_topic_id: topicId }]
      return [method === 'POST' ? 201 : 200, { snapshot, topic: entry.entries.find(item => item.topic.id === topicId)?.topic }]
    }
  }
  return fail(404, 'RESOURCE_NOT_FOUND', '找不到该接口。')
}

let queue = Promise.resolve()

export function demoRequest(path: string, init: RequestInit): Promise<Response> {
  const handle = async () => {
    init.signal?.throwIfAborted()
    const id = `demo-${operationId().slice(0, 8)}`
    const headers = { 'Content-Type': 'application/json', 'X-Request-ID': id }
    try {
      const state = load()
      for (const item of state.jobs) await tickJob(state, item)
      const [status, value] = await route(new URL(path, 'http://localhost'), init, state, id)
      save(state)
      return new Response(status === 204 ? null : JSON.stringify(value), { status, headers })
    } catch (error) {
      const issue = error instanceof DemoError ? error : new DemoError(500, 'INTERNAL_ERROR', '演示服务处理失败。')
      return new Response(JSON.stringify({
        code: issue.code, message: issue.message, retryable: issue.code === 'REQUEST_IN_PROGRESS', request_id: id, details: issue.details,
      }), { status: issue.status, headers })
    }
  }
  const result = queue.then(handle)
  queue = result.then(() => undefined, () => undefined)
  return result
}
