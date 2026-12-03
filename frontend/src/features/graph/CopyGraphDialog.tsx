import { Copy, FolderPlus } from 'lucide-react'
import { type FormEvent, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAction, useIdempotency, useResource } from '../../app/hooks'
import { privateGraphPath } from '../../app/paths'
import { Dialog } from '../../components/common/Dialog'
import { ErrorNotice, Loading } from '../../components/common/Feedback'
import { repositoriesApi } from '../../services/api/repositories'
import type { Page, PublicGraph, Repository } from '../../types/api'

export function CopyGraphDialog({ graph, onClose, onSnapshotChange }: {
  graph: PublicGraph; onClose: () => void; onSnapshotChange: () => void
}) {
  const navigate = useNavigate()
  const resource = useResource('copy-repositories', signal => repositoriesApi.list(undefined, signal))
  const action = useAction()
  const send = useIdempotency()
  const [selected, select] = useState('')
  const [creating, setCreating] = useState(false)
  const [additional, setAdditional] = useState<Page<Repository> | null>(null)
  const page = additional ?? resource.data
  const current = selected || page?.items[0]?.id || ''

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    void action.run(async () => {
      let target = current
      if (creating || !target) {
        const name = String(form.get('name') ?? '').trim()
        if (!name) throw new Error('请输入新仓库的名称。')
        const repository = await repositoriesApi.create(name)
        target = repository.id
        setAdditional({ items: [repository, ...page?.items ?? []], next_cursor: page?.next_cursor ?? null })
        select(target)
        setCreating(false)
      }
      const copy = await send([target, graph.topic_id, graph.snapshot_id], key => repositoriesApi.copy(target, graph.topic_id, graph.snapshot_id, key))
      onClose()
      navigate(privateGraphPath(copy.repository_id, copy.graph_id))
    }, error => {
      if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'SNAPSHOT_CHANGED') onSnapshotChange()
    })
  }
  return <Dialog title="复制到我的仓库" onClose={onClose} pending={action.pending}>
    <p className="muted">将「{graph.title}」保存为可独立编辑的私有图谱。</p>
    {resource.loading && <Loading>正在读取仓库…</Loading>}
    <ErrorNotice error={resource.error} retry={resource.reload} />
    {page && <form className="form-stack" onSubmit={submit}>
      {Boolean(page.items.length && !creating) && <label>目标仓库<select value={current} onChange={event => select(event.target.value)}>
        {page.items.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
      </select></label>}
      {page.next_cursor && !creating && <button type="button" className="button small" disabled={action.pending} onClick={() => void action.run(async () => {
        const next = await repositoriesApi.list(page.next_cursor!)
        setAdditional({ ...next, items: [...new Map([...page.items, ...next.items].map(item => [item.id, item])).values()] })
      })}>加载更多仓库</button>}
      {(creating || !page.items.length) && <label>新仓库名称<input name="name" maxLength={60} placeholder="例如：我的科技主题" required /></label>}
      {page.items.length > 0 && <button type="button" className="button" disabled={action.pending} onClick={() => setCreating(value => !value)}>
        <FolderPlus size={16} />{creating ? '选择已有仓库' : '创建新仓库'}
      </button>}
      <ErrorNotice error={action.error} />
      <button type="submit" className="button primary" disabled={action.pending}><Copy size={16} />{action.pending ? '保存中…' : '复制图谱'}</button>
    </form>}
  </Dialog>
}
