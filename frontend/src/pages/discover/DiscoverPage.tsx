import { Atom, Binary, Clock3, Cpu, Database, Grid2X2, Layers3, Orbit, Radio, Zap } from 'lucide-react'
import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useAction, useResource } from '../../app/hooks'
import { Empty, ErrorNotice, Loading, OfflineNotice } from '../../components/common/Feedback'
import { TopicCard } from '../../components/common/TopicCard'
import { TopicSearch } from '../../features/search/TopicSearch'
import { topicsApi } from '../../services/api/topics'
import { formatDate } from '../../utils/content'

const categoryIcons = { energy: Zap, computing: Binary, space: Orbit, materials: Layers3, physics: Atom }

function NetworkIllustration() {
  return <div className="hero-network" aria-hidden="true">
    <div className="network-grid" />
    <div className="network-orbit orbit-one" /><div className="network-orbit orbit-two" /><div className="network-orbit orbit-three" />
    <i className="network-wire wire-one" /><i className="network-wire wire-two" /><i className="network-wire wire-three" /><i className="network-wire wire-four" /><i className="network-wire wire-five" />
    <span className="hero-node center-node"><Atom size={38} strokeWidth={1.55} /></span>
    <span className="hero-node node-top"><Radio size={21} /></span><span className="hero-node node-right"><Cpu size={21} /></span>
    <span className="hero-node node-bottom"><Layers3 size={21} /></span><span className="hero-node node-left"><Database size={20} /></span>
    <span className="hero-node node-small"><span /></span>
  </div>
}

export function DiscoverPage() {
  const [params, setParams] = useSearchParams()
  const query = params.get('q') ?? ''
  const category = params.get('category') ?? ''
  const key = JSON.stringify([category, query])
  const resource = useResource(key, signal => topicsApi.list({ q: query, category }, signal))
  const more = useAction()
  const [extra, setExtra] = useState<{ key: string; page: NonNullable<typeof resource.data>['value']; offline: boolean } | null>(null)
  const results = resource.data
  const base = results?.value
  const visible = extra?.key === key && extra.page.snapshot_id === base?.snapshot_id && extra.offline === results?.offline ? extra.page : base
  const items = visible?.items ?? []
  const update = (name: string, value: string) => {
    const next = new URLSearchParams(params)
    if (value) next.set(name, value)
    else next.delete(name)
    setExtra(null)
    more.clear()
    setParams(next)
  }

  async function loadMore() {
    if (!visible?.next_cursor || !results) return
    const next = await more.run(() => topicsApi.list({ q: query, category, cursor: visible.next_cursor! }, undefined, results.offline))
    if (!next) return
    if (next.offline !== results.offline || next.value.snapshot_id !== visible.snapshot_id) {
      setExtra(null)
      resource.reload()
      return
    }
    setExtra({ key, offline: next.offline, page: { ...next.value, items: [...new Map([...items, ...next.value.items].map(item => [item.id, item])).values()] } })
  }

  return <div className="shell discover">
    <section className="discover-hero">
      <div className="hero-copy">
        <div className="hero-kicker"><span /><span>科技知识图谱</span></div>
        <h1>探索科技前沿<span>。</span></h1>
        <p>从一个主题出发，沿着概念之间的联系，找到每条知识背后的来源。</p>
        <TopicSearch query={query} onChange={value => update('q', value)} />
      </div>
      <NetworkIllustration />
    </section>

    {results?.offline && <OfflineNotice onRetry={() => { setExtra(null); resource.reload() }} />}
    <section className="topic-section" aria-labelledby="topics-heading">
      <div className="section-heading">
        <div><h2 id="topics-heading">{query ? `搜索「${query}」` : '发现主题'}</h2>
          <p>{query ? `已加载 ${items.length} 个匹配主题` : '浏览精选主题，进入交互式知识图谱。'}</p></div>
        {visible?.updated_at && <div className="updated"><Clock3 size={15} /><span>更新于 <time dateTime={visible.updated_at}>{formatDate(visible.updated_at, true)}</time></span></div>}
      </div>
      <div className="filter-bar" aria-label="按分类筛选">
        <button className="filter-chip" aria-pressed={!category} onClick={() => update('category', '')}><Grid2X2 size={15} />全部</button>
        {visible?.categories.map(item => {
          const Icon = categoryIcons[item.id as keyof typeof categoryIcons] ?? Layers3
          return <button key={item.id} className="filter-chip" aria-pressed={category === item.id} onClick={() => update('category', item.id)}><Icon size={15} />{item.label}</button>
        })}
      </div>
      {resource.loading && !results && <Loading>正在加载主题…</Loading>}
      <ErrorNotice error={resource.error} retry={() => { setExtra(null); resource.reload() }} />
      {!resource.loading && results && !items.length && <Empty title={query || category ? '未找到匹配的主题' : '暂未发布公共主题'}>
        {(query || category) && <button className="button" onClick={() => { setExtra(null); setParams({}) }}>清除筛选</button>}
      </Empty>}
      {items.length > 0 && <div className="topic-grid">{items.map((topic, index) => <TopicCard key={topic.id}
        topic={topic} snapshotId={visible?.snapshot_id} offline={results?.offline}
        category={visible?.categories.find(item => item.id === topic.category)?.label}
        featured={index === 0 && !query && !category && items.length >= 3}
      />)}</div>}
      <ErrorNotice error={more.error} retry={() => { setExtra(null); resource.reload() }} />
      {visible?.next_cursor && <div className="load-more"><button className="button" disabled={more.pending} onClick={() => void loadMore()}>{more.pending ? '加载中…' : '加载更多主题'}</button></div>}
    </section>
  </div>
}
