import { ExternalLink, FileText } from 'lucide-react'
import type { Source } from '../../types/api'
import { formatDate, webUrl } from '../../utils/content'
import { SafeMarkdown } from './SafeMarkdown'

export function SourceList({ sources, excerpts = false }: { sources: Source[]; excerpts?: boolean }) {
  if (!sources.length) return <p className="muted">暂无可核验的来源。</p>
  return <ul className="source-list">{sources.map(source => {
    const url = webUrl(source.url)
    return <li key={source.id}>
      <FileText size={17} />
      <div>
        {url
          ? <a href={url} rel="noopener noreferrer" target="_blank">{source.title} <ExternalLink size={13} /></a>
          : <span>{source.title}</span>}
        <small>{[source.publisher, source.published_at ? formatDate(source.published_at) : ''].filter(Boolean).join(' · ')}</small>
        {excerpts && source.excerpt && <SafeMarkdown text={source.excerpt} />}
      </div>
    </li>
  })}</ul>
}
