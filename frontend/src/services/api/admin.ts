import type {
  AdminStatus, AuditLog, DraftTopicInput, DraftTopicPatch, Health, JobAccepted, Page, RefreshInput,
  RegistrationRequest, Snapshot, SnapshotDetail, SnapshotList, SnapshotPublication, SnapshotStatus, TopicCard,
} from '../../types/api'
import { request, segment } from './client'

const snapshotPath = (id: string) => `/api/admin/snapshots/${segment(id)}` as const
export interface AuditQuery {
  actor_id?: string
  action?: string
  resource_type?: string
  resource_id?: string
  request_id?: string
  result?: AuditLog['result']
  from?: string
  to?: string
  cursor?: string
}

export const adminApi = {
  health: (signal?: AbortSignal) => request<Health>('/api/health', { signal }),
  status: (signal?: AbortSignal) => request<AdminStatus>('/api/admin/status', { signal }),
  refresh: (body: RefreshInput, key: string) =>
    request<JobAccepted>('/api/admin/refresh', { method: 'POST', body, key }),
  snapshots: (status?: SnapshotStatus, cursor?: string, signal?: AbortSignal) =>
    request<SnapshotList>('/api/admin/snapshots', { query: { status, cursor }, signal }),
  snapshot: (id: string, topicId?: string, signal?: AbortSignal) =>
    request<SnapshotDetail>(snapshotPath(id), { query: { topic_id: topicId }, signal }),
  deleteSnapshot: (id: string, digest: string, status: SnapshotStatus) =>
    request<{ deleted_snapshot_id: string }>(snapshotPath(id), {
      method: 'DELETE', query: { expected_digest: digest, expected_status: status },
    }),
  approve: (id: string, digest: string, reason?: string) =>
    request<{ snapshot: Snapshot }>(`${snapshotPath(id)}/approve`, {
      method: 'POST', body: { expected_digest: digest, reason },
    }),
  publish: (id: string, digest: string, activeId: string | null) =>
    request<SnapshotPublication>(`${snapshotPath(id)}/publish`, {
      method: 'POST', body: { expected_digest: digest, expected_active_snapshot_id: activeId },
    }),
  rollback: (id: string, activeId: string, reason: string) =>
    request<SnapshotPublication>(`${snapshotPath(id)}/rollback`, {
      method: 'POST', body: { expected_active_snapshot_id: activeId, reason },
    }),
  audit: (query: AuditQuery, signal?: AbortSignal) =>
    request<Page<AuditLog>>('/api/admin/audit-logs', { query: { ...query }, signal }),
  registrations: (signal?: AbortSignal) =>
    request<{ items: RegistrationRequest[] }>('/api/admin/registrations', { signal }),
  reviewRegistration: (id: string, decision: 'approved' | 'rejected', reason = '') =>
    request<{ id: string; username: string; decision: 'approved' | 'rejected' }>(`/api/admin/registrations/${segment(id)}/review`, {
      method: 'POST', body: { decision, reason },
    }),
  addTopic: (id: string, digest: string, topic: DraftTopicInput) =>
    request<{ snapshot: Snapshot; topic: TopicCard }>(`${snapshotPath(id)}/topics`, {
      method: 'POST', body: { expected_digest: digest, topic },
    }),
  editTopic: (id: string, topicId: string, digest: string, changes: DraftTopicPatch) =>
    request<{ snapshot: Snapshot; topic: TopicCard }>(`${snapshotPath(id)}/topics/${segment(topicId)}`, {
      method: 'PATCH', body: { expected_digest: digest, changes },
    }),
  removeTopic: (id: string, topicId: string, digest: string) =>
    request<{ snapshot: Snapshot; deleted_topic_id: string }>(`${snapshotPath(id)}/topics/${segment(topicId)}`, {
      method: 'DELETE', query: { expected_digest: digest },
    }),
}
