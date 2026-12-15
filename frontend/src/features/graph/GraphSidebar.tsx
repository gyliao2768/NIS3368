import { BookOpen, Box, ChevronRight, Link2, Pencil, Sparkles, Trash2 } from 'lucide-react'
import type { GraphResponse, TopicCard } from '../../types/api'
import { SafeMarkdown } from '../../components/common/SafeMarkdown'
import { NodeArticle } from './NodeArticle'
import { NodeResearch } from './NodeResearch'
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
  const path = node ? graphPath(graph, node.id).map(id => graph.nodes.find(item => item.id === id)!) : []
  const label = (id: string) => graph.nodes.find(item => item.id === id)?.label ?? id

  return <aside className="graph-sidebar" aria-label="图谱详情">
    <section className="sidebar-section">
      <div className="sidebar-kicker">{edge ? <Link2 size={15} /> : <Box size={15} />}{edge ? '关系详情' : '节点详情'}</div>
      <h2>{node?.label ?? edge?.relation ?? '主题概览'}</h2>
      {node && <span className="tag">{node.category}</span>}
      {edge && <p className="edge-endpoints">{label(edge.source_node_id)} <ChevronRight size={14} /> {label(edge.target_node_id)}</p>}
      <SafeMarkdown text={current?.description || (current ? '暂无说明。' : graph.summary || '选择节点阅读详细介绍。')} />
      {path.length > 1 && <nav className="path-trail" aria-label="当前图谱路径">{path.map((item, index) =>
        <span key={item.id}>{index > 0 && <ChevronRight size={14} />}<button type="button" aria-current={item.id === node?.id ? 'location' : undefined} onClick={() => select({ type: 'node', id: item.id })}>{item.label}</button></span>
      )}</nav>}
      {(onExpand && node || current && onEdit) && <div className="sidebar-actions">
        {onExpand && node && <button className="button small primary" disabled={busy || graph.nodes.length >= 50} onClick={() => onExpand(node.id)}><Sparkles size={15} />展开节点</button>}
        {current && onEdit && <button className="button small" disabled={busy} onClick={onEdit}><Pencil size={14} />编辑{node ? '节点' : '关系'}</button>}
        {current && onRemove && <button className="icon-button danger-text" type="button" aria-label={node ? '删除节点' : '删除关系'} disabled={busy} onClick={onRemove}><Trash2 size={15} /></button>}
      </div>}
    </section>
    {node && <NodeArticle graph={graph} node={node} offline={offline} />}
    {node && <NodeResearch graph={graph} node={node} offline={offline} />}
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
