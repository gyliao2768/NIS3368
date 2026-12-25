import { useEffect, useState } from 'react'
import { ExternalLink, Globe, LoaderCircle } from 'lucide-react'
import { Link } from 'react-router-dom'
import type { GraphNode, GraphResponse, JobAccepted, NodeResearchResult } from '../../types/api'
import { isDemo, request } from '../../services/api/client'
import { SafeMarkdown } from '../../components/common/SafeMarkdown'
import { webUrl } from '../../utils/content'
import { useTrackedJob } from './useTrackedJob'
import { useAuth } from '../auth/AuthProvider'

const resolvedCache = new Map<string, NodeResearchResult>()

function formatDate(value: string | null) {
  if (!value) return null
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? null : date.toLocaleDateString('zh-CN')
}

export function NodeResearch({ graph, node, offline }: { graph: GraphResponse; node: GraphNode; offline?: boolean }) {
  const { session } = useAuth()
  const identity = JSON.stringify([session?.user.id, graph.graph_id, graph.topic_id, graph.snapshot_id, graph.updated_at, graph.version, node.id, node.label, node.description])
  return <ResearchContent key={identity} graph={graph} node={node} owner={session?.user.id} offline={offline} identity={identity} />
}

function ResearchContent({ graph, node, owner, offline, identity }: {
  graph: GraphResponse; node: GraphNode; owner?: string; offline?: boolean; identity: string
}) {
  const [submitting, setSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState<string>()
  const unavailable = offline || isDemo
  const task = useTrackedJob(unavailable ? '' : identity, 'node_research')
  const completed = task.job?.result
  const result = completed && 'summary' in completed ? completed : resolvedCache.get(identity)
  const loading = submitting || (task.running && !task.error)
  const error = submitError ?? task.job?.error?.message
    ?? (task.error instanceof Error ? task.error.message : undefined)

  useEffect(() => {
    if (completed && 'summary' in completed) resolvedCache.set(identity, completed)
  }, [completed, identity])

  async function fetchResearch() {
    if (!owner || unavailable || loading) return
    if (task.running && task.error) {
      task.retry()
      return
    }
    setSubmitError(undefined)
    setSubmitting(true)
    const body = graph.mode === 'live'
      ? { graph_id: graph.graph_id, node_id: node.id }
      : { topic_id: graph.topic_id, snapshot_id: graph.snapshot_id, node_id: node.id }
    try {
      const accepted = await request<JobAccepted>('/api/graphs/node-research/jobs', { method: 'POST', body })
      task.start(accepted)
    } catch (reason) {
      setSubmitError(reason instanceof Error ? reason.message : '相关资讯暂时无法检索。')
    } finally {
      setSubmitting(false)
    }
  }

  return <section className="sidebar-section node-research" aria-label={`${node.label}的相关资讯`}>
    <div className="sidebar-kicker"><Globe size={15} />相关资讯与来源</div>
    {result ? <>
      <article className="research-summary"><SafeMarkdown text={result.summary} /></article>
      {result.sources.length > 0 && <ul className="research-sources">
        {result.sources.map(source => {
          const safeHref = webUrl(source.url) ? source.url : null
          const published = formatDate(source.published_at)
          const snippet = source.excerpt.length > 180 ? `${source.excerpt.slice(0, 180)}…` : source.excerpt
          return <li key={source.id} className="research-source-item">
            <div className="research-source-title">
              {safeHref
                ? <a href={safeHref} target="_blank" rel="noopener noreferrer">{source.title}<ExternalLink size={13} /></a>
                : <span>{source.title}</span>}
            </div>
            {(source.publisher || published) && <div className="research-source-meta">
              {source.publisher && <span>{source.publisher}</span>}
              {source.publisher && published && <span> · </span>}
              {published && <span>{published}</span>}
            </div>}
            {snippet && <p className="research-source-excerpt">{snippet}</p>}
          </li>
        })}
      </ul>}
    </>
      : unavailable ? <p className="article-hint">当前离线，联网后可检索这个节点的相关资讯。</p>
      : !owner ? <p className="article-hint"><Link to="/login">登录</Link>后可检索这个节点的相关资讯。</p>
      : loading ? <p className="article-loading" role="status"><LoaderCircle size={16} className="article-spinner" />正在检索「{node.label}」的相关资讯…</p>
      : error ? <div role="alert"><p className="article-hint">{error}</p><button type="button" className="button small" onClick={fetchResearch}><Globe size={14} />重新检索</button></div>
      : <div className="research-trigger">
          <p className="article-hint">按需联网检索该节点的最新资讯并生成参考来源摘要。</p>
          <button type="button" className="button small" onClick={fetchResearch}><Globe size={14} />检索相关资讯</button>
        </div>}
  </section>
}
