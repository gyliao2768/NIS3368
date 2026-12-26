import { useCallback, useEffect, useState } from 'react'
import { ApiError, isDemo } from '../../services/api/client'
import { jobsApi } from '../../services/api/jobs'
import type { Job, JobAccepted } from '../../types/api'
import { jobPollDelay } from './jobPolling'

function stored(key: string) {
  try { return sessionStorage.getItem(key) } catch { return null }
}

function save(key: string, id: string | null) {
  try {
    if (id) sessionStorage.setItem(key, id)
    else sessionStorage.removeItem(key)
  } catch {
    // Job tracking still works in the active page.
  }
}

export function useTrackedJob(owner: string, kind: Job['type'], retainSuccess = false) {
  const storageKey = `nexus-job:${isDemo ? 'demo' : 'live'}:${owner}:${kind}`
  const [tracked, setTracked] = useState(() => ({ key: storageKey, id: stored(storageKey), delay: 0 }))
  const [result, setResult] = useState<{ id: string; job?: Job; error?: unknown } | null>(null)
  const [revision, retry] = useState(0)
  const id = tracked.key === storageKey ? tracked.id : null
  const state = result?.id === id ? result : null
  const forget = useCallback(() => save(storageKey, null), [storageKey])

  useEffect(() => {
    if (tracked.key !== storageKey) setTracked({ key: storageKey, id: stored(storageKey), delay: 0 })
  }, [storageKey, tracked.key])

  useEffect(() => {
    if (!id) return
    const controller = new AbortController()
    let previous: Job | undefined
    let unchanged = 0
    let timer: ReturnType<typeof setTimeout>
    async function poll() {
      if (!id) return
      try {
        const job = await jobsApi.get(id, controller.signal)
        if (controller.signal.aborted) return
        if (job.type !== kind) throw new Error('任务类型与当前页面不一致。')
        setResult({ id, job })
        if (job.status === 'succeeded' || job.status === 'failed') {
          if (job.status === 'failed' || !retainSuccess) save(storageKey, null)
        } else {
          unchanged = previous?.status === job.status && previous.stage === job.stage ? unchanged + 1 : 0
          previous = job
          timer = setTimeout(() => void poll(), jobPollDelay(job, unchanged))
        }
      } catch (error) {
        if (controller.signal.aborted) return
        setResult(previous => ({ id, job: previous?.id === id ? previous.job : undefined, error }))
        if (error instanceof ApiError && [401, 403, 404].includes(error.status)) save(storageKey, null)
      }
    }
    timer = setTimeout(() => void poll(), tracked.delay)
    return () => { controller.abort(); clearTimeout(timer) }
  }, [id, kind, retainSuccess, revision, storageKey, tracked.delay])

  function start(accepted: Pick<JobAccepted, 'job_id' | 'poll_after_ms'>) {
    save(storageKey, accepted.job_id)
    setResult(null)
    setTracked({ key: storageKey, id: accepted.job_id, delay: accepted.poll_after_ms })
    retry(value => value + 1)
  }

  function dismiss() {
    save(storageKey, null)
    setTracked({ key: storageKey, id: null, delay: 0 })
    setResult(null)
  }

  return {
    id, job: state?.job, error: state?.error, start, dismiss, retry: () => retry(value => value + 1),
    forget,
    running: Boolean(id && state?.job?.status !== 'succeeded' && state?.job?.status !== 'failed'),
  }
}
