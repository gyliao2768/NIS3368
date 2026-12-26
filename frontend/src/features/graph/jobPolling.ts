import type { Job } from '../../types/api'

export function jobPollDelay(job: Pick<Job, 'poll_after_ms'>, unchanged: number) {
  const base = Math.max(250, job.poll_after_ms ?? 1500)
  return Math.max(base, Math.min(5000, base * 2 ** unchanged))
}
