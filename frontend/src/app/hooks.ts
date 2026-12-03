import { useCallback, useEffect, useRef, useState } from 'react'
import { ApiError, operationId } from '../services/api/client'

export function useResource<T>(key: string | null, load: (signal: AbortSignal) => Promise<T>) {
  const loader = useRef(load)
  useEffect(() => { loader.current = load })
  const [revision, setRevision] = useState(0)
  const [state, setState] = useState<{ key: string; data?: T; error?: unknown; loading: boolean } | null>(null)

  useEffect(() => {
    if (key === null) return
    const controller = new AbortController()
    setState(previous => ({ key, data: previous?.key === key ? previous.data : undefined, loading: true }))
    void loader.current(controller.signal).then(
      data => { if (!controller.signal.aborted) setState({ key, data, loading: false }) },
      error => { if (!controller.signal.aborted) setState(previous => ({ key, data: previous?.key === key ? previous.data : undefined, error, loading: false })) },
    )
    return () => controller.abort()
  }, [key, revision])

  const reload = useCallback(() => setRevision(value => value + 1), [])
  const replace = useCallback((data: T) => { if (key !== null) setState({ key, data, loading: false }) }, [key])

  return {
    data: state?.key === key ? state.data : undefined,
    error: state?.key === key ? state.error : undefined,
    loading: key !== null && (state?.key !== key || state.loading),
    reload,
    replace,
  }
}

export function useAction() {
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<unknown>(undefined)
  const active = useRef(false)
  const run = async <T>(action: () => Promise<T>, onError?: (error: unknown) => void): Promise<T | undefined> => {
    if (active.current) return
    active.current = true
    setPending(true)
    setError(undefined)
    try {
      return await action()
    } catch (failure) {
      setError(failure)
      onError?.(failure)
    } finally {
      active.current = false
      setPending(false)
    }
  }
  return { pending, error, run, clear: () => setError(undefined) }
}

export function useIdempotency() {
  const attempts = useRef(new Map<string, string>())
  return async <T>(body: unknown, run: (key: string) => Promise<T>): Promise<T> => {
    const signature = JSON.stringify(body)
    const key = attempts.current.get(signature) ?? operationId()
    attempts.current.set(signature, key)
    try {
      const result = await run(key)
      attempts.current.delete(signature)
      return result
    } catch (error) {
      if (!(error instanceof ApiError) || !error.retryable && error.code !== 'REQUEST_IN_PROGRESS') {
        attempts.current.delete(signature)
      }
      throw error
    }
  }
}
