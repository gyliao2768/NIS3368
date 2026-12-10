import type { Category, Page, PublicationSubmission, Snapshot, TopicCard } from '../../types/api'
import { isDemo, request, segment } from './client'

export const submissionsEnabled = !isDemo
interface Query { status?: string; source_graph_id?: string; cursor?: string }
function enabled() {
  if (!submissionsEnabled) throw new Error('投稿和审核需要连接真实后端，演示模式暂不支持。')
}

export const submissionsApi = {
  mine: (query: Query = {}, signal?: AbortSignal) => {
    enabled()
    return request<Page<PublicationSubmission> & { categories: Category[] }>('/api/me/submissions', { query: { ...query }, signal })
  },
  adminList: (query: Query = {}, signal?: AbortSignal) => {
    enabled()
    return request<Page<PublicationSubmission> & { categories: Category[] }>('/api/admin/submissions', { query: { ...query }, signal })
  },
  submit: (graphId: string, body: { expected_version: number; category: string; cover_url: string | null; confirm_submission: true }, key: string) => {
    enabled()
    return request<PublicationSubmission>(`/api/me/graphs/${segment(graphId)}/submissions`, { method: 'POST', body, key })
  },
  review: (id: string, digest: string, decision: 'approved' | 'rejected' | 'changes_requested', comment: string, key: string) => {
    enabled()
    return request<PublicationSubmission>(`/api/admin/submissions/${segment(id)}/review`, {
      method: 'POST', body: { expected_digest: digest, decision, comment }, key,
    })
  },
  include: (snapshotId: string, submission: PublicationSubmission, snapshotDigest: string, key: string) => {
    enabled()
    return request<{ submission: PublicationSubmission; snapshot: Snapshot; topic: TopicCard }>(`/api/admin/snapshots/${segment(snapshotId)}/submissions`, {
      method: 'POST', body: { submission_id: submission.id, expected_submission_digest: submission.digest, expected_digest: snapshotDigest }, key,
    })
  },
  createDraft: (key: string) => {
    enabled()
    return request<{ snapshot: Snapshot }>('/api/admin/snapshots', { method: 'POST', body: {}, key })
  },
}
