import { ChevronRight, Copy, Download, GitBranch, Link2, Network, Pencil, Plus, ShieldCheck, Trash2 } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useAction, useIdempotency, useResource } from '../../app/hooks'
import { repositoryPath, topicPath } from '../../app/paths'
import { Dialog } from '../../components/common/Dialog'
import { Empty, ErrorNotice, Loading, OfflineNotice } from '../../components/common/Feedback'
import { useAuth } from '../../features/auth/AuthProvider'
import { CopyGraphDialog } from '../../features/graph/CopyGraphDialog'
import { PublishGraphDialog } from '../../features/graph/PublishGraphDialog'
import { ForkAttribution } from '../../features/graph/ForkAttribution'
import { submissionsEnabled } from '../../services/api/submissions'
import { GraphCanvas, type GraphSelection } from '../../features/graph/GraphCanvas'
import { GraphEditor, type EditorTarget } from '../../features/graph/GraphEditor'
import { GraphSidebar } from '../../features/graph/GraphSidebar'
import { useTrackedJob } from '../../features/graph/useTrackedJob'
import { mergeGraph } from '../../features/graph/graphModel'
import { useExploredTopics } from '../../features/recommendations/exploration'
import { ApiError } from '../../services/api/client'
import { graphsApi } from '../../services/api/graphs'
import { topicsApi, type PublicResult } from '../../services/api/topics'
import type { GraphDelta, GraphOperation, GraphResponse } from '../../types/api'
import { formatDate } from '../../utils/content'
import { downloadJson } from '../../utils/downloadJson'

type Removal = 'graph' | 'selection'

function GraphWorkspace({ graph, offline, onReplace, onRefresh, onLatest }: {
  graph: GraphResponse; offline: boolean; onReplace: (graph: GraphResponse) => void; onRefresh: () => void; onLatest: () => void
}) {
  const { session } = useAuth()
  const location = useLocation()
  const navigate = useNavigate()
  const write = useAction()
  const keyed = useIdempotency()
  const [editor, setEditor] = useState<EditorTarget | null>(null)
  const [removal, setRemoval] = useState<Removal | null>(null)
  const [copy, setCopy] = useState(false)
  const [publishing, setPublishing] = useState(false)
  const [saved, setSaved] = useState('')
  const [chosen, setChosen] = useState<GraphSelection | null>(null)
  const select = useCallback((point: GraphSelection) => setChosen(point), [])

  const valid = chosen?.type === 'node' ? graph.nodes.some(node => node.id === chosen.id) : chosen?.type === 'edge' && graph.edges.some(edge => edge.id === chosen.id)
  const selection: GraphSelection | null = valid ? chosen : graph.nodes[0] ? { type: 'node', id: graph.nodes[0].id } : null
  const node = selection?.type === 'node' ? graph.nodes.find(item => item.id === selection.id) : undefined
  const edge = selection?.type === 'edge' ? graph.edges.find(item => item.id === selection.id) : undefined
  const live = graph.mode === 'live'
  const explored = useExploredTopics(graph, offline)
  const rec = useResource(JSON.stringify([graph.mode, graph.graph_id ?? graph.topic_id, offline, graph.version]), signal =>
    topicsApi.recommend(live ? { graph_id: graph.graph_id } : { topic_ids: explored }, signal, offline))
  const switching = useResource(live ? null : `switch:${graph.snapshot_id}:${offline}`,
    signal => topicsApi.list({ limit: 12 }, signal, offline))

  function conflict(error: unknown) {
    if (error instanceof ApiError && error.code === 'VERSION_CONFLICT') {
      setEditor(null)
      setRemoval(null)
      onRefresh()
    }
  }

  function edit(target: EditorTarget) {
    write.clear()
    setEditor(target)
  }

  function save(operations: GraphOperation[]) {
    if (graph.mode !== 'live') return
    setSaved('')
    void write.run(async () => {
      const next = await graphsApi.update(graph.graph_id, graph.version, operations)
      onReplace(next)
      const op = operations[0]
      if (op.op === 'upsert_node') setChosen({ type: 'node', id: op.node.id })
      if (op.op === 'upsert_edge') setChosen({ type: 'edge', id: op.edge.id })
      setEditor(null)
      setRemoval(null)
      setSaved('变更已保存')
    }, conflict)
  }

  const expansion = useTrackedJob(live ? JSON.stringify([session?.user.id, graph.graph_id]) : '', 'expand_graph')
  const busy = write.pending || expansion.running
  const [expandError, setExpandError] = useState<unknown>()

  function applyDelta(delta: GraphDelta) {
    if (graph.mode !== 'live') return
    const merged = mergeGraph(graph, delta)
    if (!merged) { onRefresh(); return }
    onReplace(merged)
    setSaved(merged.version === graph.version ? '已没有可添加的新内容' : `已添加 ${delta.nodes.length} 个节点和 ${delta.edges.length} 条关系`)
  }

  useEffect(() => {
    const job = expansion.job
    if (!job || expansion.running) return
    expansion.dismiss()
    if (job.status === 'failed') {
      setExpandError(job.error)
      if (job.error?.code === 'VERSION_CONFLICT') onRefresh()
    } else if (job.result && 'base_version' in job.result) {
      applyDelta(job.result)
    } else onRefresh()
  }, [expansion.job, expansion.running])

  function expand(nodeId: string) {
    if (graph.mode !== 'live' || busy) return
    setSaved('')
    setExpandError(undefined)
    void write.run(async () => {
      const response = await keyed([graph.graph_id, nodeId, graph.version], key => graphsApi.expand(graph.graph_id, nodeId, graph.version, key))
      if ('job_id' in response) expansion.start(response)
      else applyDelta(response)
    }, conflict)
  }

  function confirmRemove() {
    if (graph.mode !== 'live') return
    if (removal === 'selection' && selection) {
      save([selection.type === 'node' ? { op: 'remove_node', node_id: selection.id } : { op: 'remove_edge', edge_id: selection.id }])
    } else if (removal === 'graph') {
      void write.run(async () => {
        await graphsApi.remove(graph.graph_id, graph.version)
        navigate(repositoryPath(graph.repository_id), { replace: true })
      }, conflict)
    }
  }

  return <>
    {offline && <OfflineNotice onRetry={onLatest} />}
    <nav className="breadcrumb" aria-label="页面路径">
      <Link to={live ? repositoryPath(graph.repository_id) : '/'}>{live ? '我的仓库' : '发现'}</Link>
      <ChevronRight size={15} />
      {!live && <><Link to={topicPath(graph.topic_id, { offline, snapshot: graph.snapshot_id })}>主题详情</Link><ChevronRight size={15} /></>}
      <span aria-current="page">{graph.title}</span>
    </nav>
    <header className="page-heading explore-heading">
      <div>
        <div className="eyebrow">{live ? <ShieldCheck size={16} /> : <Network size={16} />}{live ? '私有图谱' : '公共图谱'}</div>
        <h1>{graph.title}</h1>
        <p className="explore-summary">{graph.summary}</p>
        {graph.mode === 'snapshot' && graph.submission_origin && <p className="muted">投稿作者：{graph.submission_origin.author.username} · 管理员审核发布</p>}
        {live && <ForkAttribution origin={graph.fork_origin} />}
        <div className="explore-meta"><span>{graph.nodes.length} 个节点</span><span>{graph.edges.length} 条关系</span>
          {live && <span>版本 {graph.version}</span>}<span>更新于 {formatDate(graph.updated_at, true)}</span></div>
      </div>
      {!live && !offline && (session
        ? <button className="button primary" onClick={() => setCopy(true)}><Copy size={16} />复制到我的仓库</button>
        : <Link to="/login" state={{ from: location.pathname + location.search }} className="button primary"><Copy size={16} />登录后复制图谱</Link>)}
      {live && <div className="page-actions">
        <button className="button primary" disabled={busy || !submissionsEnabled} title={!submissionsEnabled ? '演示模式暂不支持投稿' : undefined} onClick={() => setPublishing(true)}>提交到公共广场</button>
        <button className="button" disabled={busy} onClick={() => edit({ kind: 'metadata' })}><Pencil size={15} />编辑图谱信息</button>
        <button className="button" onClick={() => downloadJson(graph.title, graph)}><Download size={16} />导出 JSON</button>
        <button className="icon-button danger-text" aria-label="删除图谱" title="删除图谱" disabled={busy} onClick={() => { write.clear(); setRemoval('graph') }}><Trash2 size={17} /></button>
      </div>}
    </header>
    {live && <div className="graph-toolbar">
      <div>
        <button className="button small" onClick={() => edit({ kind: 'node' })} disabled={busy || graph.nodes.length >= 50}><Plus size={16} />添加节点</button>
        <button className="button small" onClick={() => edit({ kind: 'edge' })} disabled={busy || graph.nodes.length < 2}><Link2 size={15} />添加关系</button>
      </div>
      <span role="status">{expansion.running ? (expansion.job?.status === 'queued' ? '节点展开排队中…' : '正在展开节点…') : busy ? '正在保存…' : saved || '已保存'} <GitBranch size={14} /></span>
    </div>}
    {!editor && !removal && <ErrorNotice error={write.error ?? expandError} />}
    {expansion.error != null && <>
      <ErrorNotice error={expansion.error} retry={expansion.retry} />
      <button className="button small" onClick={() => { expansion.dismiss(); onRefresh() }}>停止跟踪并刷新图谱</button>
    </>}
    <div className="explore-grid">
      <GraphCanvas graph={graph} selection={selection} onSelect={select} />
      <GraphSidebar graph={graph} selection={selection} select={select}
        related={rec.data?.value.items.map(item => item.topic)} switchTopics={switching.data?.value.items.slice(0, 6)}
        offline={offline || rec.data?.offline} snapshotId={rec.data?.value.snapshot_id}
        onExpand={live ? expand : undefined} onEdit={live ? () => {
          if (node) edit({ kind: 'node', node })
          if (edge) edit({ kind: 'edge', edge })
        } : undefined}
        onRemove={live ? () => { write.clear(); setRemoval('selection') } : undefined} busy={busy} />
    </div>
    <ErrorNotice error={rec.error} retry={rec.reload} />
    {!live && copy && <CopyGraphDialog graph={graph} onClose={() => setCopy(false)} onSnapshotChange={() => { setCopy(false); onLatest() }} />}
    {live && editor && <GraphEditor graph={graph} target={editor} onClose={() => setEditor(null)} onSave={save} pending={busy} error={write.error} />}
    {graph.mode === 'live' && publishing && <PublishGraphDialog graph={graph} onClose={() => setPublishing(false)} />}
    {live && removal && <Dialog title={removal === 'graph' ? '删除私有图谱' : node ? '删除节点' : '删除关系'} pending={busy} onClose={() => setRemoval(null)}>
      <p>{removal === 'graph' ? `确定删除「${graph.title}」？` : node ? `删除「${node.label}」也会删除它的关联关系。` : `确定删除关系「${edge?.relation ?? ''}」？`}</p>
      {removal === 'graph' && <p className="muted">如果已提交到公共广场，删除私有图谱不会撤回公开作品。需要停止公开时，请先到 <Link className="text-link" to="/my-submissions">投稿记录</Link> 查看。</p>}
      <ErrorNotice error={write.error} />
      <div className="dialog-actions">
        <button className="button" disabled={busy} onClick={() => setRemoval(null)}>取消</button>
        <button className="button danger" disabled={busy} onClick={confirmRemove}>{busy ? '删除中…' : '确认删除'}</button>
      </div>
    </Dialog>}
  </>
}

export function ExplorePage() {
  const { topicId, repositoryId, graphId } = useParams()
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const snapshot = params.get('snapshot') ?? undefined
  const offline = params.get('offline') === '1'
  const key = JSON.stringify([repositoryId, graphId, topicId, snapshot, offline])
  const resource = useResource<PublicResult<GraphResponse>>(key, async signal => {
    if (graphId && repositoryId) {
      const graph = await graphsApi.get(graphId, signal)
      if (graph.repository_id !== repositoryId) throw new ApiError(404, {
        code: 'RESOURCE_NOT_FOUND', message: '这个仓库中没有该图谱。', retryable: false, request_id: '',
      })
      return { value: graph, offline: false }
    }
    return topicsApi.graph(topicId!, snapshot, signal, offline)
  })
  const onLatest = () => { if (topicId && (snapshot || offline)) navigate(topicPath(topicId, { graph: true }), { replace: true }); else resource.reload() }
  const changed = resource.error instanceof ApiError && resource.error.code === 'SNAPSHOT_CHANGED'
  return <div className="shell page explore-page">
    {resource.loading && !resource.data && <Loading>正在读取图谱…</Loading>}
    <ErrorNotice error={resource.error} retry={changed ? onLatest : resource.reload} />
    {changed && <button className="button primary" onClick={onLatest}>加载当前发布版本</button>}
    {resource.error instanceof ApiError && resource.error.status === 404 && <Empty title="图谱不可访问">
      <Link className="button" to={repositoryId ? repositoryPath(repositoryId) : '/'}>{repositoryId ? '返回仓库' : '返回发现'}</Link>
    </Empty>}
    {resource.data && <GraphWorkspace key={resource.data.value.graph_id ?? `${resource.data.value.topic_id}:${resource.data.value.snapshot_id}`}
      graph={resource.data.value} offline={resource.data.offline}
      onReplace={graph => resource.replace({ value: graph, offline: resource.data!.offline })}
      onRefresh={resource.reload} onLatest={onLatest} />}
  </div>
}
