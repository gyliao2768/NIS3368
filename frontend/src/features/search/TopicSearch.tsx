import { Search, X } from 'lucide-react'
import { useEffect, useState } from 'react'

export function TopicSearch({ query, onChange, placeholder = '搜索主题、概念或关键词' }: {
  query: string; onChange: (value: string) => void; placeholder?: string
}) {
  const [text, setText] = useState(query)
  useEffect(() => setText(query), [query])
  return <form className="search-form" role="search" onSubmit={event => {
    event.preventDefault()
    onChange(text.trim())
  }}>
    <Search size={19} />
    <input aria-label={placeholder} placeholder={placeholder} type="search" maxLength={100} value={text} onChange={event => setText(event.target.value)} />
    {text && <button type="button" aria-label="清空搜索" className="search-clear" onClick={() => { setText(''); onChange('') }}>
      <X size={16} />
    </button>}
    <button className="button search-submit" type="submit">搜索</button>
  </form>
}
