import { BookOpen, Box, ChevronRight, FileText, Link2, Pencil, Sparkles, Trash2 } from 'lucide-react'
import type { GraphResponse, TopicCard } from '../../types/api'
import { SafeMarkdown } from '../../components/common/SafeMarkdown'
import { SourceList } from '../../components/common/SourceList'
import { RelatedTopics } from '../recommendations/RelatedTopics'
import type { GraphSelection } from './GraphCanvas'
import { graphPath } from './graphModel'

export function GraphSidebar({ graph, selection, select, related = [], switchTopics, offline, snapshotId, onExpand, onEdit, onRemove, busy }: {
  graph: GraphResponse
  selection: GraphSelection | null
  select: (selection: GraphSelection) => void
  related?: TopicCard[]
  switchTopics?: TopicCard[]
  offline?: boolean
  snapshotId?: string | null
  onExpand?: (nodeId: string) => void
  onEdit?: () => void
  onRemove?: () => void
  busy?: boolean
}) {
  const node = selection?.type === 'node' ? graph.nodes.find(item => item.id === selection.id) : undefined
  const edge = selection?.type === 'edge' ? graph.edges.find(item => item.id === selection.id) : undefined
  const current = node ?? edge
  const sources = graph.sources.filter(item => current?.source_ids.includes(item.id))
  const path = node ? graphPath(graph, node.id).map(id => graph.nodes.find(item => item.id === id)!) : []
  const label = (id: string) => graph.nodes.find(item => item.id === id)?.label ?? id

  return <aside className="graph-sidebar" aria-label="图谱详情">
    <section className="sidebar-section">
      <div className="sidebar-kicker">{edge ? <Link2 size={15} /> : <Box size={15} />}{edge ? '关系详情' : '节点详情'}</div>
      <h2>{node?.label ?? edge?.relation ?? '主题概览'}</h2>
      {node && <span className="tag">{node.category}</span>}
      {edge && <p className="edge-endpoints">{label(edge.source_node_id)} <ChevronRight size={14} /> {label(edge.target_node_id)}</p>}
      <SafeMarkdown text={current?.description || (current ? '暂无说明。' : graph.summary || '选择节点或连线查看依据。')} />
      {path.length > 1 && <nav className="path-trail" aria-label="当前图谱路径">{path.map((item, index) =>
        <span key={item.id}>{index > 0 && <ChevronRight size={14} />}<button type="button" aria-current={item.id === node?.id ? 'location' : undefined} onClick={() => select({ type: 'node', id: item.id })}>{item.label}</button></span>
      )}</nav>}
      {(onExpand && node || current && onEdit) && <div className="sidebar-actions">
        {onExpand && node && <button className="button small primary" disabled={busy || graph.nodes.length >= 80} onClick={() => onExpand(node.id)}><Sparkles size={15} />展开节点</button>}
        {current && onEdit && <button className="button small" disabled={busy} onClick={onEdit}><Pencil size={14} />编辑{node ? '节点' : '关系'}</button>}
        {current && onRemove && <button className="icon-button danger-text" type="button" aria-label={node ? '删除节点' : '删除关系'} disabled={busy} onClick={onRemove}><Trash2 size={15} /></button>}
      </div>}
    </section>
    <section className="sidebar-section">
      <div className="sidebar-kicker"><FileText size={15} /> 来源与依据</div>
      {current && <small className={`evidence ${current.evidence_status}`}>{current.evidence_status === 'supported' ? '有来源支持' : '证据待补充'}</small>}
      <SourceList sources={current ? sources : graph.sources} excerpts />
    </section>
    {graph.nodes.length > 0 && <details className="sidebar-section edge-list">
      <summary><Box size={15} /> 查看节点列表</summary>
      <ul>{graph.nodes.map(item => <li key={item.id}><button type="button"
        aria-pressed={selection?.type === 'node' && selection.id === item.id}
        onClick={() => select({ type: 'node', id: item.id })}>{item.label}</button></li>)}</ul>
    </details>}
    {graph.edges.length > 0 && <details className="sidebar-section edge-list">
      <summary><Link2 size={15} /> 查看关系列表</summary>
      <ul>{graph.edges.map(item => <li key={item.id}><button type="button" onClick={() => select({ type: 'edge', id: item.id })}>
        {label(item.source_node_id)} · {item.relation} · {label(item.target_node_id)}
      </button></li>)}</ul>
    </details>}
    {switchTopics && switchTopics.length > 0 && <section className="sidebar-section">
      <div className="sidebar-kicker"><BookOpen size={15} /> 切换主题</div>
      <RelatedTopics topics={switchTopics} offline={offline} snapshotId={graph.snapshot_id} currentId={graph.topic_id ?? undefined} />
    </section>}
    <section className="sidebar-section">
      <div className="sidebar-kicker"><Sparkles size={15} /> 相关主题</div>
      <RelatedTopics topics={related} offline={offline} snapshotId={snapshotId} />
    </section>
  </aside>
}
