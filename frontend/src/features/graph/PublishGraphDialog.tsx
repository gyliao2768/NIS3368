import { useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAction, useIdempotency, useResource } from '../../app/hooks'
import { Dialog } from '../../components/common/Dialog'
import { ErrorNotice, Loading } from '../../components/common/Feedback'
import { useAuth } from '../auth/AuthProvider'
import { graphsApi } from '../../services/api/graphs'
import { submissionsApi } from '../../services/api/submissions'
import type { PrivateGraph } from '../../types/api'

export function PublishGraphDialog({ graph, onClose }: { graph: PrivateGraph; onClose: () => void }) {
  const navigate = useNavigate()
  const { session } = useAuth()
  const [current, setCurrent] = useState(graph)
  const resource = useResource(`submit:${graph.graph_id}`, signal => submissionsApi.mine({ source_graph_id: graph.graph_id }, signal))
  const action = useAction()
  const keyed = useIdempotency()

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const body = { expected_version: current.version, category: String(form.get('category')),
      cover_url: String(form.get('cover_url') ?? '').trim() || null, confirm_submission: true as const }
    void action.run(async () => {
      await keyed([current.graph_id, body], key => submissionsApi.submit(current.graph_id, body, key))
      onClose()
      navigate('/my-submissions')
    })
  }

  return <Dialog title="提交发布申请" pending={action.pending} onClose={onClose}>
    <p>提交「{current.title}」的已保存版本 v{current.version}，包括摘要、标签、{current.nodes.length} 个节点、关系和来源。</p>
    <p className="muted">管理员将审核这份固定副本。批准并纳入快照、发布之后才会在公共广场展示。后续编辑私有原图不会改变本次投稿；每次重新投稿都需要单独审核。</p>
    <p className="muted">发布后署名为 {session?.user.username}，其他用户可以复制为私有副本。</p>
    {resource.loading && <Loading />}
    <ErrorNotice error={resource.error} retry={resource.reload} />
    {resource.data && <form className="form-stack" onSubmit={submit} key={current.version}>
      <label>投稿分类<select name="category" required defaultValue={resource.data.items[0]?.payload.category ?? resource.data.categories[0]?.id}>
        {resource.data.categories.map(category => <option key={category.id} value={category.id}>{category.label}</option>)}
      </select></label>
      <label>封面链接（选填，HTTPS）<input name="cover_url" type="url" maxLength={2048} placeholder="https://…" /></label>
      <label><input type="checkbox" required /> 我已检查内容，同意将本版本交管理员审核，并在审核、发布后公开上述资料与作者身份。</label>
      <ErrorNotice error={action.error} />
      {Boolean(action.error) && <button type="button" className="button" disabled={action.pending} onClick={() => void action.run(async () => {
        setCurrent(await graphsApi.get(graph.graph_id))
      })}>重新读取待提交版本</button>}
      <button className="button primary" disabled={action.pending || resource.loading}>{action.pending ? '提交中…' : '确认提交审核'}</button>
    </form>}
  </Dialog>
}
