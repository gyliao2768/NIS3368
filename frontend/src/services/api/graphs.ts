import type { GraphDelta, GraphOperation, JobAccepted, PrivateGraph } from '../../types/api'
import { isDemo, request, segment } from './client'

export const graphsApi = {
  get: (graphId: string, signal?: AbortSignal) =>
    request<PrivateGraph>(`/api/me/graphs/${segment(graphId)}`, { signal }),
  generate: (body: { repository_id: string; topic: string; source_urls?: string[] }, key: string) =>
    request<JobAccepted>('/api/graphs/generate', { method: 'POST', body, key }),
  expand: (graphId: string, nodeId: string, version: number, key: string) =>
    request<GraphDelta | JobAccepted>(isDemo ? '/api/graphs/expand' : '/api/graphs/expand/jobs', {
      method: 'POST', body: { graph_id: graphId, node_id: nodeId, expected_version: version }, key,
    }),
  update: (graphId: string, version: number, operations: GraphOperation[]) =>
    request<PrivateGraph>(`/api/me/graphs/${segment(graphId)}`, {
      method: 'PATCH', body: { expected_version: version, operations },
    }),
  remove: (graphId: string, version: number) =>
    request<void>(`/api/me/graphs/${segment(graphId)}`, { method: 'DELETE', query: { expected_version: version } }),
}
