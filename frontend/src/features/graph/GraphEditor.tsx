import { Save } from 'lucide-react'
import { type FormEvent, useState } from 'react'
import { Dialog } from '../../components/common/Dialog'
import { ErrorNotice } from '../../components/common/Feedback'
import { operationId } from '../../services/api/client'
import type { GraphEdge, GraphNode, GraphOperation, PrivateGraph } from '../../types/api'
import { parseTags, validateTags } from '../../utils/content'

export type EditorTarget = { kind: 'metadata' } | { kind: 'node'; node?: GraphNode } | { kind: 'edge'; edge?: GraphEdge }

export function GraphEditor({ graph, target, onClose, onSave, pending, error }: {
  graph: PrivateGraph; target: EditorTarget; onClose: () => void
  onSave: (operations: GraphOperation[]) => void; pending: boolean; error: unknown
}) {
  const metadata = target.kind === 'metadata'
  const previous = target.kind === 'node' ? target.node : target.kind === 'edge' ? target.edge : undefined
  const node = target.kind === 'node' ? target.node : undefined
  const edge = target.kind === 'edge' ? target.edge : undefined
  const [localError, setLocalError] = useState<unknown>()
  const [newId] = useState(operationId)
  const [sourceIds, setSources] = useState(previous?.source_ids ?? [])
  const [evidence, setEvidence] = useState(previous?.evidence_status ?? 'insufficient')
  const title = metadata ? '编辑图谱信息' : previous ? target.kind === 'node' ? '编辑节点' : '编辑关系' : target.kind === 'node' ? '添加节点' : '添加关系'

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setLocalError(undefined)
    const values = new FormData(event.currentTarget)
    const text = (name: string) => String(values.get(name) ?? '').trim()
    try {
      if (metadata) {
        if (!text('title')) throw new Error('请填写图谱标题。')
        onSave([{ op: 'set_metadata', title: text('title'), summary: text('description'), tags: validateTags(parseTags(text('tags'))) }])
        return
      }
      if (evidence === 'supported' && !sourceIds.length) throw new Error('标记为有来源支持时至少选择一个来源。')
      const shared = { id: previous?.id ?? newId, description: text('description'), source_ids: sourceIds, evidence_status: evidence }
      if (target.kind === 'node') {
        if (!text('label') || !text('category')) throw new Error('请填写节点名称和分类。')
        onSave([{ op: 'upsert_node', node: { ...shared, label: text('label'), category: text('category') } }])
      } else {
        if (!text('relation') || !text('source') || !text('target')) throw new Error('请填写关系名称和两个端点。')
        onSave([{ op: 'upsert_edge', edge: { ...shared, source_node_id: text('source'), target_node_id: text('target'), relation: text('relation') } }])
      }
    } catch (failure) {
      setLocalError(failure)
    }
  }

  return <Dialog title={title} onClose={onClose} pending={pending}>
    <form className="form-stack" onSubmit={submit}>
      {metadata && <><label>图谱标题<input name="title" maxLength={100} defaultValue={graph.title} required /></label>
        <label>标签<input name="tags" defaultValue={graph.tags.join('，')} placeholder="用逗号分隔" /></label></>}
      {target.kind === 'node' && <><label>节点名称<input name="label" defaultValue={node?.label} maxLength={100} required /></label>
        <label>节点分类<input name="category" defaultValue={node?.category} maxLength={40} placeholder="例如：物理原理" required /></label></>}
      {target.kind === 'edge' && <>
        <div className="form-row">
          <label>起点节点<select name="source" defaultValue={edge?.source_node_id ?? ''} required><option value="" disabled>选择起点</option>
            {graph.nodes.map(item => <option value={item.id} key={item.id}>{item.label}</option>)}</select></label>
          <label>终点节点<select name="target" defaultValue={edge?.target_node_id ?? ''} required><option value="" disabled>选择终点</option>
            {graph.nodes.map(item => <option value={item.id} key={item.id}>{item.label}</option>)}</select></label>
        </div>
        <label>关系名称<input name="relation" defaultValue={edge?.relation} maxLength={80} required /></label>
      </>}
      <label>{metadata ? '摘要' : target.kind === 'node' ? '概念说明' : '关系说明'}<textarea name="description" rows={4} maxLength={2000} defaultValue={metadata ? graph.summary : previous?.description} /></label>
      {!metadata && <>
        <label>证据状态<select value={evidence} onChange={event => setEvidence(event.target.value === 'supported' ? 'supported' : 'insufficient')}>
          <option value="insufficient">证据待补充</option><option value="supported">有来源支持</option>
        </select></label>
        {graph.sources.length > 0 && <fieldset className="source-checkboxes"><legend>引用来源</legend>{graph.sources.map(source =>
          <label key={source.id}><input type="checkbox" checked={sourceIds.includes(source.id)} onChange={event => setSources(items =>
            event.target.checked ? [...items, source.id] : items.filter(id => id !== source.id))} />{source.title}</label>
        )}</fieldset>}
      </>}
      <ErrorNotice error={localError ?? error} />
      <button type="submit" className="button primary" disabled={pending}><Save size={16} />{pending ? '保存中…' : '保存变更'}</button>
    </form>
  </Dialog>
}
