import { useEffect, useMemo } from 'react'
import { isDemo } from '../../services/api/client'
import type { GraphResponse } from '../../types/api'

export function useExploredTopics(graph: GraphResponse, offline: boolean) {
  const { mode, snapshot_id, topic_id } = graph
  const key = mode === 'snapshot' ? `nexus-explore:${offline ? 'offline' : isDemo ? 'demo' : 'live'}:${snapshot_id}` : null
  const topics = useMemo(() => {
    if (!key || !topic_id) return []
    try {
      const stored: unknown = JSON.parse(sessionStorage.getItem(key) ?? '[]')
      const history = Array.isArray(stored) ? stored.filter((id): id is string => typeof id === 'string') : []
      return [...new Set([topic_id, ...history])].slice(0, 10)
    } catch {
      return [topic_id]
    }
  }, [key, topic_id])

  useEffect(() => {
    if (!key) return
    try { sessionStorage.setItem(key, JSON.stringify(topics)) } catch { /* Recommendations still use the current topic. */ }
  }, [key, topics])

  return topics
}
