import type { Job } from '../../types/api'
import { request, segment } from './client'

export const jobsApi = {
  get: (jobId: string, signal?: AbortSignal) => request<Job>(`/api/jobs/${segment(jobId)}`, { signal }),
}
