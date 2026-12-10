import { Link } from 'react-router-dom'
import { topicPath } from '../../app/paths'
import type { ForkOrigin } from '../../types/api'

export function ForkAttribution({ origin }: { origin?: ForkOrigin | null }) {
  if (!origin) return null
  return <p className="muted fork-attribution">Fork 自 {origin.kind === 'community'
    ? <span>{origin.author.username} 的历史社区作品「{origin.title}」· v{origin.publication_version}（旧入口已归档）</span>
    : <Link className="text-link" to={topicPath(origin.topic_id, { snapshot: origin.snapshot_id })}>已发布公共主题</Link>}。来源不可访问时，已保存的副本仍可独立使用。</p>
}
