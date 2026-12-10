import { useEffect, useState } from 'react'
import { BookOpen, LoaderCircle } from 'lucide-react'
import { Link } from 'react-router-dom'
import type { GraphNode, GraphResponse } from '../../types/api'
import { request, isDemo } from '../../services/api/client'
import { SafeMarkdown } from '../../components/common/SafeMarkdown'
import { useAuth } from '../auth/AuthProvider'

type Article = { node_id: string; article: string }
const pending = new Map<string, Promise<Article>>()

export function NodeArticle({ graph, node, offline }: { graph: GraphResponse; node: GraphNode; offline?: boolean }) {
  const { session } = useAuth()
  const identity = JSON.stringify([session?.user.id, graph.graph_id, graph.topic_id, graph.snapshot_id, graph.updated_at, graph.version, node])
  return <ArticleContent key={identity} graph={graph} node={node} owner={session?.user.id} offline={offline} identity={identity} />
}

function ArticleContent({ graph, node, owner, offline, identity }: {
  graph: GraphResponse; node: GraphNode; owner?: string; offline?: boolean; identity: string
}) {
  const [article, setArticle] = useState<string>()
  const [error, setError] = useState<string>()
  const [attempt, setAttempt] = useState(0)
  const unavailable = offline || isDemo

  useEffect(() => {
    if (!owner || unavailable) return
    let active = true
    // Briefly wait for selection to settle, avoiding calls while users scan nodes.
    const timer = window.setTimeout(() => {
      let promise = pending.get(identity)
      if (!promise) {
        const body = graph.mode === 'live'
          ? { graph_id: graph.graph_id, node_id: node.id }
          : { topic_id: graph.topic_id, snapshot_id: graph.snapshot_id, node_id: node.id }
        promise = request<Article>('/api/graphs/node-article', { method: 'POST', body })
        pending.set(identity, promise)
        const cleanup = () => { pending.delete(identity) }
        void promise.then(cleanup, cleanup)
      }
      void promise.then(result => {
        if (active) setArticle(result.article)
      }, reason => {
        if (active) setError(reason instanceof Error ? reason.message : '详细解读暂时无法加载。')
      })
    }, 500)
    return () => { active = false; window.clearTimeout(timer) }
  }, [identity, attempt, owner, unavailable, graph, node.id])

  return <section className="sidebar-section node-article" aria-label={`${node.label}的详细解读`}>
    <div className="sidebar-kicker"><BookOpen size={15} />详细解读</div>
    {article ? <article><SafeMarkdown text={article} /></article>
      : unavailable ? <p className="article-hint">当前离线，联网后可阅读这个节点的详细介绍。</p>
      : !owner ? <p className="article-hint"><Link to="/login">登录</Link>后可阅读这个节点的详细介绍。</p>
      : error ? <div role="alert"><p className="article-hint">{error}</p><button type="button" className="button small" onClick={() => { setError(undefined); setAttempt(value => value + 1) }}>重新加载</button></div>
      : <p className="article-loading" role="status"><LoaderCircle size={16} className="article-spinner" />正在整理「{node.label}」的详细介绍…</p>}
  </section>
}
