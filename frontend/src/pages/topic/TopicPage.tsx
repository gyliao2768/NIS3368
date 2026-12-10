import { BookOpen, Calendar, ChevronRight, Network } from 'lucide-react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useResource } from '../../app/hooks'
import { topicPath } from '../../app/paths'
import { ErrorNotice, Loading, OfflineNotice } from '../../components/common/Feedback'
import { SafeMarkdown } from '../../components/common/SafeMarkdown'
import { SourceList } from '../../components/common/SourceList'
import { categoryLabels, TopicCover } from '../../components/common/TopicCard'
import { RelatedTopics } from '../../features/recommendations/RelatedTopics'
import { ApiError } from '../../services/api/client'
import { topicsApi } from '../../services/api/topics'
import { formatDate } from '../../utils/content'

export function TopicPage() {
  const { topicId = '' } = useParams()
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const snapshot = params.get('snapshot') ?? undefined
  const offline = params.get('offline') === '1'
  const result = useResource(JSON.stringify([topicId, snapshot, offline]), signal =>
    topicsApi.detail(topicId, snapshot, signal, offline))
  const topic = result.data?.value.topic
  const onLatest = () => { if (snapshot || offline) navigate(topicPath(topicId), { replace: true }); else result.reload() }
  return <div className="shell page topic-page">
    <nav className="breadcrumb" aria-label="页面路径"><Link to="/">发现</Link><ChevronRight size={15} /><span>主题详情</span></nav>
    {result.loading && !result.data && <Loading>正在读取主题…</Loading>}
    <ErrorNotice error={result.error} retry={result.error instanceof ApiError && result.error.code === 'SNAPSHOT_CHANGED' ? onLatest : result.reload} />
    {result.data?.offline && <OfflineNotice onRetry={onLatest} />}
    {topic && result.data && <>
      <header className="topic-hero">
        <TopicCover topic={topic} /><div className="card-shade" />
        <div className="topic-hero-copy">
          <span className={`category-tag theme-${topic.category}`}><BookOpen size={15} />{categoryLabels[topic.category] ?? topic.category}</span>
          <h1>{topic.title}</h1><SafeMarkdown text={topic.summary} />
          {topic.submission_origin && <p>投稿作者：{topic.submission_origin.author.username} · 管理员审核发布</p>}
          <div className="page-actions">
            <Link to={topicPath(topic.id, { graph: true, offline: result.data.offline, snapshot: result.data.value.snapshot_id })} className="button primary"><Network size={17} />打开知识图谱</Link>
            <span className="updated"><Calendar size={15} />更新于 {formatDate(topic.updated_at)}</span>
          </div>
        </div>
      </header>
      <div className="topic-detail-grid">
        <section className="side-panel">
          <h2>相关资讯</h2><SourceList sources={result.data.value.sources} excerpts />
        </section>
        <aside className="side-panel">
          <h2>关联主题</h2>
          <RelatedTopics topics={result.data.value.related_topics} offline={result.data.offline} snapshotId={result.data.value.snapshot_id} />
        </aside>
      </div>
    </>}
  </div>
}
