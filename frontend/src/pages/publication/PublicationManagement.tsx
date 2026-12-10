import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { useAction, useIdempotency, useResource } from '../../app/hooks'
import { topicPath } from '../../app/paths'
import { Dialog } from '../../components/common/Dialog'
import { Empty, ErrorNotice, Loading } from '../../components/common/Feedback'
import { SourceList } from '../../components/common/SourceList'
import { GraphCanvas, type GraphSelection } from '../../features/graph/GraphCanvas'
import { PublishGraphDialog } from '../../features/graph/PublishGraphDialog'
import { useAuth } from '../../features/auth/AuthProvider'
import { adminApi } from '../../services/api/admin'
import { graphsApi } from '../../services/api/graphs'
import { submissionsEnabled, submissionsApi } from '../../services/api/submissions'
import type { PublicationSubmission, Page, PrivateGraph, SubmissionStatus } from '../../types/api'
import { formatDate } from '../../utils/content'

const labels = { pending: '待审核', changes_requested: '要求修改', approved: '已批准，待纳入', rejected: '已拒绝', included: '已纳入快照' }
type Decision = 'approved' | 'rejected' | 'changes_requested'

function CandidatePreview({ row }: { row: PublicationSubmission }) {
  const [selection, setSelection] = useState<GraphSelection | null>(null)
  return <><p>{row.payload.title} · 提交版本 v{row.source_version}</p>
    <p className="muted">{row.payload.summary}</p><code className="submission-digest">{row.digest}</code>
    <GraphCanvas graph={row.payload.graph} selection={selection} onSelect={setSelection} compact />
    <details><summary>节点和关系说明</summary>
      {row.payload.graph.nodes.map(node => <p key={node.id}><strong>{node.label}</strong>：{node.description || '暂无说明'}</p>)}
      {row.payload.graph.edges.map(edge => <p key={edge.id}><strong>{edge.relation}</strong>：{edge.description || '暂无说明'}</p>)}
    </details><SourceList sources={row.payload.graph.sources} excerpts />
  </>
}

function IncludeDialog({ row, onClose, onIncluded }: { row: PublicationSubmission; onClose: () => void; onIncluded: (id: string) => void }) {
  const list = useResource('include-drafts', signal => adminApi.snapshots('draft', undefined, signal))
  const [extra, setExtra] = useState<typeof list.data>()
  const drafts = extra ?? list.data
  const [chosen, setChosen] = useState('')
  const id = chosen || drafts?.items[0]?.id
  const detail = useResource(id ? `include:${id}` : null, signal => adminApi.snapshot(id!, undefined, signal))
  const action = useAction()
  const keyed = useIdempotency()
  return <Dialog title="纳入候选快照" pending={action.pending} onClose={onClose}>
    <p>仅将已批准的这份投稿复制到草稿，完成后仍需审批和发布快照。</p>
    {list.loading && <Loading />}<ErrorNotice error={list.error} retry={list.reload} />
    <form className="form-stack" onSubmit={event => {
      event.preventDefault()
      if (!detail.data) return
      const snapshot = detail.data.snapshot
      void action.run(async () => {
        await keyed([row.id, snapshot.id, snapshot.content_digest], key => submissionsApi.include(snapshot.id, row, snapshot.content_digest, key))
        onClose()
        onIncluded(snapshot.id)
      }, () => detail.reload())
    }}>
      <label>目标草稿<select aria-label="目标草稿" value={id ?? ''} onChange={event => setChosen(event.target.value)} required>
        {!drafts?.items.length && <option value="">请先新建空白草稿</option>}
        {drafts?.items.map(snapshot => <option key={snapshot.id} value={snapshot.id}>{formatDate(snapshot.generated_at, true)} · {snapshot.topic_count} 个主题 · {snapshot.id.slice(0, 8)}</option>)}
      </select></label>
      {drafts?.next_cursor && <button className="button" type="button" disabled={action.pending} onClick={() => void action.run(async () => {
        const next = await adminApi.snapshots('draft', drafts.next_cursor!)
        setExtra({ ...next, items: [...drafts.items, ...next.items] })
      })}>加载更多草稿</button>}
      <button type="button" className="button" disabled={action.pending} onClick={() => void action.run(async () => {
        const created = await keyed(['empty-draft', row.id], key => submissionsApi.createDraft(key))
        setExtra({ items: [created.snapshot, ...drafts?.items ?? []], next_cursor: drafts?.next_cursor ?? null, active_snapshot_id: drafts?.active_snapshot_id ?? null })
        setChosen(created.snapshot.id)
      })}>新建空白草稿</button>
      {detail.loading && <Loading />}<ErrorNotice error={detail.error} retry={detail.reload} />
      {detail.data && <p className="muted">目标有 {detail.data.snapshot.topic_count} 个主题。当前摘要：<code className="submission-digest">{detail.data.snapshot.content_digest}</code></p>}
      <ErrorNotice error={action.error} />
      <button className="button primary" disabled={action.pending || detail.loading || !detail.data}>{action.pending ? '正在纳入…' : '确认纳入草稿'}</button>
    </form>
  </Dialog>
}

export function SubmissionManagement({ admin = false, onIncluded }: { admin?: boolean; onIncluded?: (id: string) => void }) {
  const owner = useAuth().session!.user.id
  const [status, setStatus] = useState<SubmissionStatus | ''>('')
  const key = `${owner}:${admin}:${status}`
  const resource = useResource(submissionsEnabled ? key : null, signal => admin
    ? submissionsApi.adminList({ status: status || undefined }, signal)
    : submissionsApi.mine({ status: status || undefined }, signal))
  const [extra, setExtra] = useState<{ key: string; page: Page<PublicationSubmission> } | null>(null)
  const page = extra?.key === key ? extra.page : resource.data
  const action = useAction()
  const keyed = useIdempotency()
  const [preview, setPreview] = useState<PublicationSubmission | null>(null)
  const [review, setReview] = useState<PublicationSubmission | null>(null)
  const [decision, setDecision] = useState<Decision>('approved')
  const [include, setInclude] = useState<PublicationSubmission | null>(null)
  const [submit, setSubmit] = useState<PrivateGraph | null>(null)
  const reload = () => { setExtra(null); resource.reload() }

  function submitReview(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!review) return
    const comment = String(new FormData(event.currentTarget).get('comment') ?? '').trim()
    void action.run(async () => {
      await keyed([review.id, review.digest, decision, comment], key => submissionsApi.review(review.id, review.digest, decision, comment, key))
      setReview(null)
      reload()
    }, reload)
  }

  if (!submissionsEnabled) return <Empty title="演示模式暂不支持投稿和审核">连接真实后端后使用；公共快照仍可浏览。</Empty>
  return <section className="publication-management">
    <div className="section-heading"><div><h2>{admin ? '投稿审核' : '投稿记录'}</h2><p>每次投稿单独审核。批准不等于公开；纳入候选快照后仍需管理员审批和发布。</p></div>
      <button className="button" onClick={reload}>刷新列表</button></div>
    <label>投稿状态 <select aria-label="投稿状态" value={status} onChange={event => { setExtra(null); setStatus(event.target.value as SubmissionStatus | '') }}>
      <option value="">全部状态</option>{Object.entries(labels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
    </select></label>
    {resource.loading && <Loading />}<ErrorNotice error={resource.error} retry={reload} />
    {!resource.error && page?.items.length === 0 && <Empty title="暂无投稿">从本人私有图谱页面选择「提交到公共广场」。</Empty>}
    <ErrorNotice error={!review && action.error} />
    {!resource.error && <div className="community-grid">{page?.items.map(row => <article className="community-card" key={row.id}>
      <span className={`publication-status ${row.status}`}>{labels[row.status]} · 私有版本 v{row.source_version}</span>
      <h3>{row.payload.title}</h3><p>{row.payload.summary}</p>
      <p className="muted">{row.submitter.username} · {formatDate(row.submitted_at, true)}</p>
      {row.reviewed_by && <p>审核人：{row.reviewed_by.username} · {formatDate(row.reviewed_at, true)}</p>}
      {row.review_comment && <p>审核意见：{row.review_comment}</p>}
      {row.imported_from_legacy && <p className="muted">由上一版社区作品转入待审流程，不会自动公开。</p>}
      {row.status === 'included' && <p>已纳入快照 {row.included_snapshot_id?.slice(0, 8)}，状态：{row.included_snapshot_status === 'published' ? '已发布' : row.included_snapshot_status === 'archived' ? '已归档' : '尚未发布'}。</p>}
      <div className="page-actions">
        <button className="button small" onClick={() => setPreview(row)}>预览投稿副本</button>
        {admin && row.status === 'pending' && <button className="button small primary" onClick={() => { action.clear(); setDecision('approved'); setReview(row) }}>审核本次投稿</button>}
        {admin && row.status === 'approved' && <button className="button small primary" onClick={() => setInclude(row)}>纳入候选快照</button>}
        {!admin && row.source_graph_id && <button className="button small" disabled={action.pending} onClick={() => void action.run(async () => setSubmit(await graphsApi.get(row.source_graph_id!)))}>重新提交当前保存版本</button>}
        {!admin && !row.source_graph_id && <small className="muted">源私有图谱已删除，固定投稿副本与审核记录保留。</small>}
        {row.included_snapshot_status === 'published' && row.included_topic_id && <Link className="button small" to={topicPath(row.included_topic_id, { snapshot: row.included_snapshot_id })}>查看已发布主题</Link>}
      </div>
    </article>)}</div>}
    {page?.next_cursor && <button className="button" disabled={action.pending} onClick={() => void action.run(async () => {
      const query = { status: status || undefined, cursor: page.next_cursor! }
      const next = admin ? await submissionsApi.adminList(query) : await submissionsApi.mine(query)
      setExtra({ key, page: { ...next, items: [...new Map([...page.items, ...next.items].map(item => [item.id, item])).values()] } })
    })}>加载更多投稿</button>}
    {preview && <Dialog wide title="投稿固定副本" onClose={() => setPreview(null)}><CandidatePreview row={preview} /></Dialog>}
    {review && <Dialog wide title="审核本次投稿" pending={action.pending} onClose={() => setReview(null)}>
      <CandidatePreview row={review} />
      <form className="form-stack" onSubmit={submitReview}>
        <label>审核决定<select value={decision} onChange={event => setDecision(event.target.value as Decision)}><option value="approved">批准</option><option value="rejected">拒绝</option><option value="changes_requested">要求修改</option></select></label>
        <label>审核意见<textarea name="comment" maxLength={500} required={decision !== 'approved'} /></label>
        <ErrorNotice error={action.error} />
        {Boolean(action.error) && <p className="muted">如状态或摘要已变化，请关闭弹窗，从刷新后的记录重新审核。</p>}
        <button className="button primary" disabled={action.pending}>{action.pending ? '提交中…' : '确认审核决定'}</button>
      </form>
    </Dialog>}
    {include && <IncludeDialog row={include} onClose={() => setInclude(null)} onIncluded={id => { reload(); onIncluded?.(id) }} />}
    {submit && <PublishGraphDialog graph={submit} onClose={() => { setSubmit(null); reload() }} />}
  </section>
}

export function MySubmissionsPage() {
  return <div className="shell page"><SubmissionManagement /></div>
}
