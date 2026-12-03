import type { PublicGraph, Recommendations, TopicDetail, TopicList } from '../../types/api'
import { ApiError, isDemo, request, segment } from './client'

export interface PublicResult<T> {
  value: T
  offline: boolean
}

interface TopicsQuery {
  category?: string
  q?: string
  limit?: number
  cursor?: string
}

async function publicRead<T>(load: () => Promise<T>, fallback: () => Promise<T>, offline = false): Promise<PublicResult<T>> {
  if (!offline || isDemo) {
    try {
      return { value: await load(), offline: false }
    } catch (error) {
      if (isDemo || !(error instanceof ApiError) || error.code !== 'SERVICE_UNAVAILABLE' && ![0, 502, 503, 504].includes(error.status)) {
        throw error
      }
    }
  }
  return { value: await fallback(), offline: true }
}

function missing(): never {
  throw new ApiError(404, { code: 'RESOURCE_NOT_FOUND', message: '离线快照中没有这个主题。', retryable: false, request_id: '' })
}

export const topicsApi = {
  list: (query: TopicsQuery, signal?: AbortSignal, offline = false) => publicRead(
    () => request<TopicList>('/api/topics', { query: { ...query }, signal }),
    async () => {
      const { categories, offlineCatalog, demoPublishedAt, demoSnapshotId, topicMatches } = await import('../demo/catalog')
      const matching = offlineCatalog.map(entry => entry.topic).filter(topic =>
        (!query.category || topic.category === query.category) && topicMatches(topic, query.q ?? ''))
      const offset = query.cursor?.startsWith('offline-') ? Number(query.cursor.slice(8)) || 0 : 0
      const limit = query.limit ?? 12
      return {
        items: matching.slice(offset, offset + limit),
        categories,
        next_cursor: offset + limit < matching.length ? `offline-${offset + limit}` : null,
        snapshot_id: demoSnapshotId, updated_at: demoPublishedAt,
      }
    }, offline,
  ),
  detail: (id: string, snapshotId?: string, signal?: AbortSignal, offline = false) => publicRead(
    () => request<TopicDetail>(`/api/topics/${segment(id)}`, { query: { snapshot_id: snapshotId }, signal }),
    async () => {
      const { offlineCatalog, getTopicDetail } = await import('../demo/catalog')
      const entry = offlineCatalog.find(({ topic }) => topic.id === id) ?? missing()
      return getTopicDetail(entry, offlineCatalog)
    }, offline,
  ),
  graph: (id: string, snapshotId?: string, signal?: AbortSignal, offline = false) => publicRead(
    () => request<PublicGraph>(`/api/topics/${segment(id)}/graph`, { query: { snapshot_id: snapshotId }, signal }),
    async () => (await import('../demo/catalog')).offlineCatalog.find(({ topic }) => topic.id === id)?.graph ?? missing(), offline,
  ),
  recommend: (query: { topic_ids?: string[]; graph_id?: string; limit?: number }, signal?: AbortSignal, offline = false) => {
    const load = () => request<Recommendations>('/api/recommendations', { query, signal })
    if (query.graph_id) return load().then(value => ({ value, offline: false }))
    return publicRead(load, async () => {
      const { recommend, offlineCatalog, demoSnapshotId } = await import('../demo/catalog')
      return recommend(offlineCatalog, demoSnapshotId, query.topic_ids ?? [], undefined, query.limit)
    }, offline)
  },
}
