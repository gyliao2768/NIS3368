import { BookOpen, Check, FileClock, Globe2, Pencil, Plus, RotateCcw, Trash2 } from 'lucide-react'
import { type FormEvent, useCallback, useState } from 'react'
import { useAction, useResource } from '../../app/hooks'
import { Dialog } from '../../components/common/Dialog'
import { Empty, ErrorNotice, Loading } from '../../components/common/Feedback'
import { SourceList } from '../../components/common/SourceList'
import { GraphCanvas, type GraphSelection } from '../../features/graph/GraphCanvas'
import { adminApi } from '../../services/api/admin'
import { ApiError } from '../../services/api/client'
import type { Category, DraftTopicInput, SnapshotList, SnapshotStatus } from '../../types/api'
import { formatDate } from '../../utils/content'
import { DraftTopicForm } from './DraftTopicForm'

export const snapshotLabels: Record<SnapshotStatus, string> = { draft: '草稿', approved: '已审批', published: '已发布', archived: '已归档' }
type SnapshotAction = 'approve' | 'publish' | 'rollback' | 'add' | 'edit' | 'remove' | 'deleteSnapshot'
const actionLabels = { approve: '审批快照', publish: '发布快照', rollback: '回滚快照', add: '新建草稿主题', edit: '编辑草稿主题', remove: '删除草稿主题', deleteSnapshot: '删除快照' }

export function SnapshotPanel({ selected, select, revision, categories, onChanged }: {
  selected: string; select: (id: string) => void; revision: number; categories: Category[]; onChanged: () => void
}) {
  const [status, setStatus] = useState<SnapshotStatus | ''>('')
  const [topicId, setTopicId] = useState('')
  const [modal, setModal] = useState<SnapshotAction | null>(null)
  const [selection, setSelection] = useState<GraphSelection | null>(null)
  const onSelect = useCallback((item: GraphSelection) => setSelection(item), [])
  const work = useAction()
  const more = useAction()
  const listKey = JSON.stringify([status, revision])
  const list = useResource(listKey, signal => adminApi.snapshots(status || undefined, undefined, signal))
  const [extra, setExtra] = useState<{ key: string; page: SnapshotList } | null>(null)
  const page = extra?.key === listKey ? extra.page : list.data
  const chosen = selected || page?.items[0]?.id || ''
  const [topicParent, setTopicParent] = useState('')
  const linkedTopic = topicParent === chosen ? topicId : ''
  const review = useResource(chosen ? JSON.stringify([chosen, linkedTopic, revision]) : null, signal => adminApi.snapshot(chosen, linkedTopic, signal))
  const detail = review.data
  const [deleteTarget, setDeleteTarget] = useState<typeof detail>()
  const activeSnapshotId = detail?.active_snapshot_id ?? page?.active_snapshot_id ?? null
  const [changed, setChanged] = useState('')

  function selectSnapshot(id: string) {
    setTopicId('')
    setTopicParent(id)
    setSelection(null)
    setChanged('')
    select(id)
  }

  function open(action: SnapshotAction) {
    work.clear()
    setChanged('')
    if (action === 'deleteSnapshot') setDeleteTarget(detail)
    setModal(action)
  }

  function refreshConflict(error: unknown) {
    if (error instanceof ApiError && ['SNAPSHOT_CHANGED', 'DIGEST_MISMATCH', 'INVALID_SNAPSHOT_STATE'].includes(error.code)) {
      setExtra(null)
      list.reload()
      review.reload()
    }
  }

  function complete(message: string) {
    setModal(null)
    setChanged(message)
    setExtra(null)
    onChanged()
  }

  function saveTopic(input: DraftTopicInput) {
    if (!detail) return
    const { id, content_digest: digest } = detail.snapshot
    void work.run(async () => {
      const response = modal === 'edit' && detail.topic
        ? await adminApi.editTopic(id, detail.topic.id, digest, input)
        : await adminApi.addTopic(id, digest, input)
      setTopicParent(id)
      setTopicId(response.topic.id)
      setSelection(null)
      complete('草稿主题已保存。')
    }, refreshConflict)
  }

  function confirm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!detail || !modal) return
    const reason = String(new FormData(event.currentTarget).get('reason') ?? '').trim()
    const { id, content_digest: digest } = detail.snapshot
    void work.run(async () => {
      if (modal === 'deleteSnapshot' && deleteTarget) {
        const target = deleteTarget.snapshot
        await adminApi.deleteSnapshot(target.id, target.content_digest, target.status)
        selectSnapshot('')
        complete('快照已删除。')
        return
      }
      if (modal === 'approve') await adminApi.approve(id, digest, reason || undefined)
      if (modal === 'publish') await adminApi.publish(id, digest, activeSnapshotId)
      if (modal === 'rollback') {
        if (!reason || !activeSnapshotId) throw new Error('请输入回滚原因并确认当前公开快照。')
        await adminApi.rollback(id, activeSnapshotId, reason)
      }
      if (modal === 'remove' && detail.topic) {
        await adminApi.removeTopic(id, detail.topic.id, digest)
        setTopicId('')
        setSelection(null)
      }
      complete(modal === 'approve' ? '快照已审批。' : modal === 'remove' ? '草稿主题已删除。' : '公开版本已更新。')
    }, refreshConflict)
  }

  const selectedNode = detail?.graph && selection?.type === 'node' ? detail.graph.nodes.find(node => node.id === selection.id) : undefined
  const selectedEdge = detail?.graph && selection?.type === 'edge' ? detail.graph.edges.find(edge => edge.id === selection.id) : undefined
  const selectedItem = selectedNode ?? selectedEdge
  const evidence = detail?.graph?.sources.filter(source => !selectedItem || selectedItem.source_ids.includes(source.id)) ?? []

  return <section className="admin-panels" aria-label="快照管理">
    <div className="side-panel">
      <div className="panel-heading"><span className="panel-icon"><FileClock size={18} /></span><div><h2>快照列表</h2></div></div>
      <label className="filter-label">按状态筛选<select value={status} onChange={event => {
        setStatus(event.target.value as SnapshotStatus | '')
        setExtra(null)
        selectSnapshot('')
      }}><option value="">全部状态</option>{Object.entries(snapshotLabels).map(([value, label]) => <option value={value} key={value}>{label}</option>)}</select></label>
      {list.loading && !page && <Loading />}
      <ErrorNotice error={list.error} retry={list.reload} />
      {page && !page.items.length && <p className="muted">没有符合条件的快照。</p>}
      <div className="snapshot-list">{page?.items.map(item => <button className="snapshot-choice" key={item.id} aria-pressed={item.id === chosen}
        onClick={() => selectSnapshot(item.id)}>
        <span><strong>{formatDate(item.generated_at, true)}</strong><small>{item.topic_count} 个主题</small></span>
        <span className={`status-tag ${item.status}`}>{snapshotLabels[item.status]}</span>
      </button>)}</div>
      {page?.next_cursor && <button type="button" className="button small" disabled={more.pending} onClick={() => void more.run(async () => {
        const next = await adminApi.snapshots(status || undefined, page.next_cursor!)
        setExtra({ key: listKey, page: { ...next, items: [...new Map([...page.items, ...next.items].map(item => [item.id, item])).values()] } })
      })}>加载更多快照</button>}
      <ErrorNotice error={more.error} />
    </div>
    <div className="side-panel snapshot-detail">
      <div className="panel-heading"><span className="panel-icon"><BookOpen size={18} /></span><div><h2>快照预览</h2></div></div>
      {changed && <p className="success-text" role="status">{changed}</p>}
      {review.loading && !detail && <Loading>正在读取快照…</Loading>}
      <ErrorNotice error={review.error} retry={review.reload} />
      {!chosen && !list.loading && <Empty title="选择一个快照查看内容" />}
      {detail && <>
        <dl className="snapshot-meta"><div><dt>快照 ID</dt><dd>{detail.snapshot.id}</dd></div>
          <div><dt>状态</dt><dd>{snapshotLabels[detail.snapshot.status]}</dd></div>
          <div><dt>更新时间</dt><dd>{formatDate(detail.snapshot.updated_at, true)}</dd></div>
          <div><dt>内容摘要</dt><dd><code>{detail.snapshot.content_digest}</code></dd></div></dl>
        <div className="page-actions">
          {detail.snapshot.status === 'draft' && <>
            <button className="button" disabled={review.loading} onClick={() => open('add')}><Plus size={16} />新建主题</button>
            <button className="button primary" disabled={review.loading || detail.topics.length === 0} onClick={() => open('approve')}><Check size={16} />审批快照</button>
          </>}
          {detail.snapshot.status === 'approved' && <button className="button primary" disabled={review.loading} onClick={() => open('publish')}><Globe2 size={16} />发布快照</button>}
          {detail.snapshot.status === 'archived' && <button className="button" disabled={review.loading || !activeSnapshotId} onClick={() => open('rollback')}><RotateCcw size={16} />回滚到该版本</button>}
          {(detail.snapshot.status === 'draft' || detail.snapshot.status === 'approved') &&
            <button className="button danger" disabled={review.loading} onClick={() => open('deleteSnapshot')}><Trash2 size={16} />删除快照</button>}
        </div>
        {detail.topics.length > 0 && <label className="filter-label">预览主题<select value={linkedTopic} onChange={event => {
          setTopicParent(chosen); setTopicId(event.target.value); setSelection(null)
        }}><option value="">选择一个主题</option>{detail.topics.map(item => <option value={item.id} key={item.id}>{item.title}</option>)}</select></label>}
        {detail.topic && detail.graph && <div className="admin-topic-preview">
          <div className="section-heading">
            <div><h3>{detail.topic.title}</h3><p>{detail.topic.summary}</p></div>
            {detail.snapshot.status === 'draft' && <div className="page-actions">
              <button type="button" className="button small" disabled={review.loading} onClick={() => open('edit')}><Pencil size={15} />编辑主题</button>
              <button type="button" className="icon-button danger-text" aria-label="删除草稿主题" disabled={review.loading} onClick={() => open('remove')}><Trash2 size={17} /></button>
            </div>}
          </div>
          <GraphCanvas graph={detail.graph} key={detail.graph.topic_id} selection={selection} onSelect={onSelect} compact />
          {selectedItem && <p className="muted">{selectedItem.description || '暂无证据说明。'}</p>}
          <SourceList sources={evidence} />
        </div>}
      </>}
    </div>
    {(modal === 'add' || modal === 'edit') && <DraftTopicForm categories={categories}
      topic={modal === 'edit' ? detail?.topic ?? undefined : undefined} graph={modal === 'edit' ? detail?.graph ?? undefined : undefined}
      pending={work.pending} error={work.error} onClose={() => setModal(null)} onSave={saveTopic} />}
    {modal && modal !== 'add' && modal !== 'edit' && <Dialog title={actionLabels[modal]} onClose={() => setModal(null)} pending={work.pending}>
      <form className="form-stack" onSubmit={confirm}>
        {modal === 'approve' && <p className="muted">审批后会锁定草稿内容。请先核对主题、图谱和资料来源。</p>}
        {(modal === 'publish' || modal === 'rollback') && <p className="muted">确认后公共广场将切换到所选快照。</p>}
        {modal === 'remove' && <p>确定从草稿中删除「{detail?.topic?.title}」及其图谱？</p>}
        {modal === 'deleteSnapshot' && deleteTarget && <p>确定删除此{snapshotLabels[deleteTarget.snapshot.status]}快照及其全部 {deleteTarget.snapshot.topic_count} 个主题？删除后无法恢复。</p>}
        {(modal === 'approve' || modal === 'rollback') && <label>{modal === 'approve' ? '审批说明（可选）' : '回滚原因'}
          <textarea name="reason" rows={3} maxLength={500} required={modal === 'rollback'} /></label>}
        <ErrorNotice error={work.error} />
        <div className="dialog-actions"><button type="button" className="button" disabled={work.pending} onClick={() => setModal(null)}>取消</button>
          <button className={modal === 'remove' || modal === 'deleteSnapshot' ? 'button danger' : 'button primary'} disabled={work.pending || review.loading || !detail} type="submit">
            {work.pending ? '处理中…' : `确认${modal === 'rollback' ? '回滚' : modal === 'publish' ? '发布' : modal === 'approve' ? '审批' : '删除'}`}
          </button></div>
      </form>
    </Dialog>}
  </section>
}
