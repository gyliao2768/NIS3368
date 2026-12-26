import { useEffect, useState } from 'react'
import { BookOpen, LoaderCircle } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useTrackedJob } from './useTrackedJob'
import type { GraphNode, GraphResponse, NodeArticleResult, JobAccepted } from '../../types/api'
import { ApiError, request, isDemo } from '../../services/api/client'
import { SafeMarkdown } from '../../components/common/SafeMarkdown'
import { useAuth } from '../auth/AuthProvider'

type Article = NodeArticleResult | JobAccepted
const pending = new Map<string, Promise<Article>>()

export function NodeArticle({ graph, node, offline }: { graph: GraphResponse; node: GraphNode; offline?: boolean }) {
  const { session } = useAuth()
  const identity = JSON.stringify([session?.user.id, graph.graph_id, graph.topic_id, graph.snapshot_id, graph.updated_at, graph.version, node])
  return <ArticleContent key={identity} graph={graph} node={node} owner={session?.user.id} offline={offline} identity={identity} />
}

function ArticleContent({ graph, node, owner, offline, identity }: {
  graph: GraphResponse; node: GraphNode; owner?: string; offline?: boolean; identity: string
}) {
  const [cached, setArticle] = useState<string>()
  const [submitError, setError] = useState<string>()
  const [attempt, setAttempt] = useState(0)
  const unavailable = offline || isDemo

  const task = useTrackedJob(unavailable ? '' : identity, 'node_article')
  const result = task.job?.result
  const article = cached ?? (result && 'article' in result ? result.article : undefined)
  const error = submitError ?? task.job?.error?.message ?? (task.error instanceof Error ? task.error.message : undefined)

  useEffect(() => {
    if (!owner || unavailable || task.id || cached || submitError) return
    let active = true
    // Briefly wait for selection to settle, avoiding calls while users scan nodes.
    const timer = window.setTimeout(() => {
      let promise = pending.get(identity)
      if (!promise) {
        const body = graph.mode === 'live'
          ? { graph_id: graph.graph_id, node_id: node.id }
          : { topic_id: graph.topic_id, snapshot_id: graph.snapshot_id, node_id: node.id }
        promise = request<Article>('/api/graphs/node-article/jobs', { method: 'POST', body })
        pending.set(identity, promise)
        const cleanup = () => { pending.delete(identity) }
        void promise.then(cleanup, cleanup)
      }
      void promise.then(result => {
        if (!active) return
        if ('job_id' in result) task.start(result)
        else setArticle(result.article)
      }, reason => {
        if (active) setError(reason instanceof Error ? reason.message : '详细解读暂时无法加载。')
      })
    }, 500)
    return () => { active = false; window.clearTimeout(timer) }
  }, [identity, attempt, owner, unavailable, graph, node.id, task.id, cached, submitError])

  function retryArticle() {
    if (task.error && !(task.error instanceof ApiError && [401, 403, 404, 409].includes(task.error.status))) {
      task.retry()
      return
    }
    task.dismiss()
    setError(undefined)
    setAttempt(value => value + 1)
  }

  return <section className="sidebar-section node-article" aria-label={`${node.label}的详细解读`}>
    <div className="sidebar-kicker"><BookOpen size={15} />详细解读</div>
    {article ? <article><SafeMarkdown text={article} /></article>
      : unavailable ? <p className="article-hint">当前离线，联网后可阅读这个节点的详细介绍。</p>
      : !owner ? <p className="article-hint"><Link to="/login">登录</Link>后可阅读这个节点的详细介绍。</p>
      : error ? <div role="alert"><p className="article-hint">{error}</p><button type="button" className="button small" onClick={retryArticle}>重新加载</button></div>
      : <p className="article-loading" role="status"><LoaderCircle size={16} className="article-spinner" />正在整理「{node.label}」的详细介绍…</p>}
  </section>
}
