import type { Page, PrivateGraph, Repository, RepositoryGraphs } from '../../types/api'
import { request, segment } from './client'

export const repositoriesApi = {
  list: (cursor?: string, signal?: AbortSignal) =>
    request<Page<Repository>>('/api/me/repositories', { query: { cursor }, signal }),
  create: (name: string) =>
    request<Repository>('/api/me/repositories', { method: 'POST', body: { name } }),
  remove: (repositoryId: string) =>
    request<void>(`/api/me/repositories/${segment(repositoryId)}`, { method: 'DELETE' }),
  graphs: (repositoryId: string, query: { q?: string; cursor?: string }, signal?: AbortSignal) =>
    request<RepositoryGraphs>(`/api/me/repositories/${segment(repositoryId)}/graphs`, { query, signal }),
  copy: (repositoryId: string, topicId: string, snapshotId: string, key: string) =>
    request<PrivateGraph>(`/api/me/repositories/${segment(repositoryId)}/graphs`, {
      method: 'POST', body: { public_topic_id: topicId, snapshot_id: snapshotId }, key,
    }),
}
