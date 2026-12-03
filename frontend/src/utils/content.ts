import type { GraphContent } from '../types/api'

export function webUrl(value: string | null | undefined, httpsOnly = false) {
  if (!value) return undefined
  try {
    const url = new URL(value)
    if (url.username || url.password) return undefined
    if (url.protocol === 'https:' || (!httpsOnly && url.protocol === 'http:')) return url.href
  } catch {
    // Invalid or relative URLs are unavailable for external navigation.
  }
  return undefined
}

export function formatDate(value: string | null | undefined, clock = false) {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.valueOf())) return '—'
  return new Intl.DateTimeFormat('zh-CN', {
    year: 'numeric', month: '2-digit', day: '2-digit',
    ...(clock ? { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' } : {}),
  }).format(date)
}

export function parseTags(value: string) {
  return [...new Set(value.split(/[,，]/).map(tag => tag.trim()).filter(Boolean))]
}

export function validateTags(tags: string[]) {
  if (tags.length > 12 || tags.some(tag => [...tag].length > 30)) throw new Error('最多填写 12 个标签，每个标签不超过 30 字。')
  return tags
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function text(value: unknown, min: number, max = Infinity): value is string {
  return typeof value === 'string' && [...value.trim()].length >= min && [...value.trim()].length <= max
}

function checkIds(items: unknown[], kind: string) {
  const ids = new Set<string>()
  for (const item of items) {
    if (!record(item) || !text(item.id, 1) || ids.has(item.id)) throw new Error(`${kind} ID 必须非空且唯一。`)
    ids.add(item.id)
  }
  return ids
}

function evidence(item: Record<string, unknown>, sources: Set<string>) {
  const references: unknown = item.source_ids
  return Array.isArray(references) && new Set(references).size === references.length &&
    references.every(id => typeof id === 'string' && sources.has(id)) &&
    (item.evidence_status === 'insufficient' || item.evidence_status === 'supported' && references.length > 0)
}

function dateOrNull(value: unknown) {
  return value === null || typeof value === 'string' && /Z$/.test(value) && Number.isFinite(Date.parse(value))
}

export function checkDraftGraph(value: unknown): GraphContent {
  if (!record(value) || !Array.isArray(value.nodes) || !Array.isArray(value.edges) || !Array.isArray(value.sources)) {
    throw new Error('图谱必须包含 nodes、edges 和 sources 三个数组。')
  }
  const { nodes, edges, sources } = value
  if (nodes.length < 1 || nodes.length > 80) throw new Error('草稿图谱必须有 1–80 个节点。')
  const nodeIds = checkIds(nodes, '节点')
  const sourceIds = checkIds(sources, '来源')
  checkIds(edges, '关系')
  for (const item of nodes) {
    if (!record(item) || !text(item.label, 1, 100) || !text(item.category, 1, 40) ||
        !text(item.description, 0, 2000) || !evidence(item, sourceIds)) {
      throw new Error('节点的名称、分类、说明或来源字段无效。')
    }
  }
  for (const item of edges) {
    if (!record(item) || typeof item.source_node_id !== 'string' || !nodeIds.has(item.source_node_id) ||
        typeof item.target_node_id !== 'string' || !nodeIds.has(item.target_node_id) ||
        !text(item.relation, 1, 80) || !text(item.description, 0, 2000) || !evidence(item, sourceIds)) {
      throw new Error('关系的起点、终点、名称、说明或来源字段无效。')
    }
  }
  for (const item of sources) {
    if (!record(item) || !text(item.title, 1, 300) || !text(item.url, 1, 2048) || !webUrl(item.url) ||
        !(item.publisher === null || text(item.publisher, 1, 160)) || !text(item.excerpt, 0, 2000) ||
        !dateOrNull(item.published_at) || !dateOrNull(item.fetched_at)) {
      throw new Error('来源的标题、链接、发布信息或摘要字段无效。')
    }
  }
  return {
    nodes: nodes.map(({ id, label, category, description, source_ids, evidence_status }) =>
      ({ id, label, category, description, source_ids, evidence_status })),
    edges: edges.map(({ id, source_node_id, target_node_id, relation, description, source_ids, evidence_status }) =>
      ({ id, source_node_id, target_node_id, relation, description, source_ids, evidence_status })),
    sources: sources.map(({ id, url, title, publisher, published_at, fetched_at, excerpt }) =>
      ({ id, url, title, publisher, published_at, fetched_at, excerpt })),
  }
}
