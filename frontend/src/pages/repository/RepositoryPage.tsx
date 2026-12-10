import { Calendar, Database, Folder, Network, Plus, ShieldCheck } from 'lucide-react'
import { type FormEvent, useCallback, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useAction, useResource } from '../../app/hooks'
import { privateGraphPath } from '../../app/paths'
import { Dialog } from '../../components/common/Dialog'
import { Empty, ErrorNotice, Loading } from '../../components/common/Feedback'
import { useAuth } from '../../features/auth/AuthProvider'
import { GenerateGraphForm } from '../../features/graph/GenerateGraphForm'
import { TopicSearch } from '../../features/search/TopicSearch'
import { repositoriesApi } from '../../services/api/repositories'
import type { Page, Repository, RepositoryGraphs } from '../../types/api'
import { formatDate } from '../../utils/content'

export function RepositoryPage() {
  const owner = useAuth().session!.user.id
  const [params, setParams] = useSearchParams()
  const requested = params.get('repository') ?? ''
  const q = params.get('q') ?? ''
  const repositories = useResource(owner, signal => repositoriesApi.list(undefined, signal))
  const [addedRepositories, setAddedRepositories] = useState<Page<Repository> | null>(null)
  const repositoryPage = addedRepositories ?? repositories.data
  const items = repositoryPage?.items ?? []
  const repositoryId = requested || items[0]?.id
  const key = repositoryId ? JSON.stringify([owner, repositoryId, q]) : null
  const graphs = useResource(key, signal => repositoriesApi.graphs(repositoryId!, { q }, signal))
  const [moreGraphs, setMoreGraphs] = useState<{ key: string; page: RepositoryGraphs } | null>(null)
  const graphPage = moreGraphs?.key === key ? moreGraphs.page : graphs.data
  const [createOpen, openCreate] = useState(false)
  const create = useAction()
  const more = useAction()
  const select = (selectRepo: string) => {
    setMoreGraphs(null)
    setParams({ repository: selectRepo })
  }
  const refreshGraphs = useCallback(() => { setMoreGraphs(null); graphs.reload() }, [graphs.reload])

  function createRepository(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const name = String(new FormData(event.currentTarget).get('name') ?? '').trim()
    void create.run(async () => {
      if (!name) throw new Error('请输入仓库名称。')
      const created = await repositoriesApi.create(name)
      setAddedRepositories({ items: [created, ...items], next_cursor: repositoryPage?.next_cursor ?? null })
      select(created.id)
      openCreate(false)
    })
  }

  return <div className="shell page">
    <header className="page-heading">
      <div><div className="eyebrow"><ShieldCheck size={16} /> 私有空间</div><h1>我的仓库</h1><p>管理保存的知识图谱，或从一个新主题开始。</p></div>
      <div className="page-actions"><Link className="button" to="/my-submissions">投稿记录</Link>
      <button className="button primary" onClick={() => { create.clear(); openCreate(true) }}><Plus size={17} />新建仓库</button></div>
    </header>
    <div className="repository-layout">
      <aside className="side-panel">
        <div className="panel-heading"><span className="panel-icon"><Database size={18} /></span><div><h2>仓库列表</h2></div></div>
        {repositories.loading && !repositoryPage && <Loading>正在读取仓库…</Loading>}
        <ErrorNotice error={repositories.error} retry={repositories.reload} />
        <div className="repository-list">{items.map(repo => <button key={repo.id} className="repository-choice"
          aria-pressed={repo.id === repositoryId} onClick={() => select(repo.id)}><Folder size={17} /><span>{repo.name}</span></button>)}</div>
        {repositoryPage && !items.length && <p className="muted">还没有创建仓库。</p>}
        {repositoryPage?.next_cursor && <button className="button small" disabled={more.pending} onClick={() => void more.run(async () => {
          const next = await repositoriesApi.list(repositoryPage.next_cursor!)
          setAddedRepositories({ ...next, items: [...new Map([...items, ...next.items].map(item => [item.id, item])).values()] })
        })}>加载更多仓库</button>}
      </aside>
      <section className="repository-content" aria-labelledby="repository-heading">
        <div className="section-heading"><h2 id="repository-heading">{items.find(repo => repo.id === repositoryId)?.name ?? '仓库图谱'}</h2>
          {repositoryId && <span className="privacy-label"><ShieldCheck size={14} />私有</span>}</div>
        {repositoryId && <TopicSearch query={q} placeholder="搜索仓库中的图谱" onChange={value => {
          setMoreGraphs(null)
          setParams(value ? { repository: repositoryId, q: value } : { repository: repositoryId })
        }} />}
        {graphs.loading && !graphPage && <Loading>正在读取图谱…</Loading>}
        <ErrorNotice error={graphs.error} retry={refreshGraphs} />
        {!repositoryId && !repositories.loading && <Empty title="先创建一个私有仓库"><button className="button" onClick={() => openCreate(true)}>新建仓库</button></Empty>}
        {graphPage && !graphs.loading && !graphPage.items.length && <Empty title={q ? '没有匹配的图谱' : '这个仓库还没有图谱'}>
          {q ? <button className="button" onClick={() => select(repositoryId!)}>清除搜索</button>
            : <div className="empty-copy">试着生成新图谱，或前往 <Link to="/" className="text-link">公共广场</Link> 复制一个主题。</div>}
        </Empty>}
        <div className="private-graph-list">{graphPage?.items.map(graph => <Link className="private-graph-card" key={graph.id}
          to={privateGraphPath(graph.repository_id, graph.id)}>
          <span className="graph-list-icon"><Network size={21} /></span>
          <span className="graph-list-text"><strong>{graph.title}</strong><small>{graph.summary || '暂无摘要'}</small></span>
          <span className="graph-list-meta"><span>{graph.node_count} 个节点</span><time dateTime={graph.updated_at}><Calendar size={13} />{formatDate(graph.updated_at)}</time></span>
        </Link>)}</div>
        {graphPage?.next_cursor && repositoryId && key && <button className="button" disabled={more.pending} onClick={() => void more.run(async () => {
          const next = await repositoriesApi.graphs(repositoryId, { q, cursor: graphPage.next_cursor! })
          setMoreGraphs({ key, page: { ...next, items: [...new Map([...graphPage.items, ...next.items].map(item => [item.id, item])).values()] } })
        })}>加载更多图谱</button>}
        <ErrorNotice error={more.error} />
      </section>
      <GenerateGraphForm owner={owner} repositoryId={repositoryId} onSaved={refreshGraphs} />
    </div>
    {createOpen && <Dialog title="新建私有仓库" onClose={() => openCreate(false)} pending={create.pending}>
      <form className="form-stack" onSubmit={createRepository}>
        <label>仓库名称<input name="name" maxLength={60} placeholder="例如：能源研究" required /></label>
        <ErrorNotice error={create.error} />
        <button type="submit" className="button primary" disabled={create.pending}>{create.pending ? '创建中…' : '创建仓库'}</button>
      </form>
    </Dialog>}
  </div>
}
