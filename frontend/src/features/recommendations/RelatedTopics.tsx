import { BookOpen, Layers3 } from 'lucide-react'
import { Link } from 'react-router-dom'
import { topicPath } from '../../app/paths'
import { categoryLabels, TopicCover } from '../../components/common/TopicCard'
import type { TopicCard } from '../../types/api'

export function RelatedTopics({ topics, offline = false, snapshotId, currentId }: {
  topics: TopicCard[]; offline?: boolean; snapshotId?: string | null; currentId?: string
}) {
  return topics.length > 0 ? <ul className="related-list">{topics.map(topic => <li key={topic.id}>
    <Link className="related-topic" aria-current={currentId === topic.id ? 'page' : undefined}
      to={topicPath(topic.id, { graph: true, offline, snapshot: snapshotId })}>
      <span className={`related-icon theme-${topic.category}`}><TopicCover topic={topic} /><BookOpen size={15} /></span>
      <span><strong>{topic.title}</strong><small>{categoryLabels[topic.category] ?? topic.category}</small></span>
      <Layers3 size={14} className="related-end" />
    </Link>
  </li>)}</ul> : <p className="muted">暂无关联主题。</p>
}
