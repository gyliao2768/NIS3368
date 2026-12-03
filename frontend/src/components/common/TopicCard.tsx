import { Atom, Binary, BookOpen, Layers3, Orbit, Zap } from 'lucide-react'
import type { CSSProperties } from 'react'
import { Link } from 'react-router-dom'
import { topicPath } from '../../app/paths'
import type { TopicCard as Topic } from '../../types/api'
import { formatDate, webUrl } from '../../utils/content'

export const categoryLabels: Record<string, string> = {
  science: '科学', technology: '科技',
  energy: '能源', computing: '计算', space: '航天', materials: '材料', physics: '物理',
}
const icons = { science: Atom, technology: Binary, energy: Zap, computing: Binary, space: Orbit, materials: Layers3, physics: Atom }
const atlas: Record<string, [string, string]> = {
  fusion: ['0%', '0%'], chips: ['100%', '0%'], space: ['0%', '50%'],
  materials: ['100%', '50%'], sodium: ['0%', '100%'], quantum: ['100%', '100%'],
}
const categoryArt: Record<string, string> = { energy: 'sodium', computing: 'chips', space: 'space', materials: 'materials', physics: 'quantum' }

export function TopicCover({ topic }: { topic: Topic }) {
  const url = webUrl(topic.cover_url)
  const position = atlas[topic.slug] ?? atlas[categoryArt[topic.category]]
  return <span className={`topic-cover theme-${topic.category}`} aria-hidden="true">
    {position && <span className="cover-atlas" style={{ '--image-x': position[0], '--image-y': position[1] } as CSSProperties} />}
    {url && <img src={url} key={url} loading="lazy" referrerPolicy="no-referrer" alt="" onError={event => { event.currentTarget.hidden = true }} />}
  </span>
}

export function TopicCard({ topic, offline, snapshotId, featured = false, category }: {
  topic: Topic; offline?: boolean; snapshotId?: string | null; featured?: boolean; category?: string
}) {
  const Icon = icons[topic.category as keyof typeof icons] ?? BookOpen
  return <article className={featured ? 'topic-card featured-card' : 'topic-card'}>
    <TopicCover topic={topic} />
    <div className="card-shade" />
    <div className="topic-card-body">
      <span className={`category-tag theme-${topic.category}`}><Icon size={14} />{category ?? categoryLabels[topic.category] ?? topic.category}</span>
      <div>
        <h3><Link to={topicPath(topic.id, { graph: true, snapshot: snapshotId, offline })} className="card-link">{topic.title}</Link></h3>
        <p>{topic.summary}</p>
        <div className="card-meta"><time dateTime={topic.updated_at}>{formatDate(topic.updated_at)}</time><span>浏览图谱</span></div>
      </div>
    </div>
  </article>
}
