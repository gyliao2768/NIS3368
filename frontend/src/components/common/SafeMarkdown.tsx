import { memo } from 'react'
import Markdown from 'react-markdown'
import { webUrl } from '../../utils/content'

export const SafeMarkdown = memo(function SafeMarkdown({ text }: { text: string }) {
  return <div className="markdown">
    <Markdown
      skipHtml
      urlTransform={url => webUrl(url) ?? ''}
      components={{
        a: ({ href, children }) => href ? <a href={href} target="_blank" rel="noopener noreferrer">{children}</a> : <span>{children}</span>,
        img: ({ alt }) => alt ? <span>{alt}</span> : null,
      }}
    >{text}</Markdown>
  </div>
})
