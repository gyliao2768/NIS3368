import {
  Background, Controls, Handle, MarkerType, Position, ReactFlow, useNodesState,
  type Edge, type Node, type NodeProps,
} from '@xyflow/react'
import { BookOpen, Circle, Network } from 'lucide-react'
import { memo, useEffect, useMemo, useState } from 'react'
import type { GraphContent } from '../../types/api'
import { Empty } from '../../components/common/Feedback'
import { layoutGraph, nodeHeight, nodeWidth, type LayoutDirection } from './layout'
import '@xyflow/react/dist/style.css'

export type GraphSelection = { type: 'node' | 'edge'; id: string }
type FlowNode = Node<{ label: string; category: string; root: boolean; vertical: boolean; onPick: (id: string) => void }, 'concept'>

const ConceptNode = memo(function ConceptNode({ id, data, selected }: NodeProps<FlowNode>) {
  const Icon = data.root ? Network : BookOpen
  const tone = ['实验装置', '硬件部件', '材料'].includes(data.category) ? ' device-node'
    : ['物理原理', '算法', '观测技术'].includes(data.category) ? ' principle-node' : ''
  return <div className={`concept-node${data.root ? ' root-node' : tone}${selected ? ' selected' : ''}`}>
    <Handle type="target" position={data.vertical ? Position.Top : Position.Left} isConnectable={false} />
    <button type="button" className="concept-button" aria-label={`查看节点 ${data.label}`} aria-pressed={selected} onClick={() => data.onPick(id)}>
      <span className="concept-icon"><Icon size={17} /></span>
      <span className="concept-text"><small>{data.category}</small><strong>{data.label}</strong></span>
    </button>
    <Handle type="source" position={data.vertical ? Position.Bottom : Position.Right} isConnectable={false} />
  </div>
})

const nodeTypes = { concept: ConceptNode }
const controlLabels = { 'controls.ariaLabel': '图谱视图', 'controls.zoomIn.ariaLabel': '放大', 'controls.zoomOut.ariaLabel': '缩小', 'controls.fitView.ariaLabel': '适合窗口' }

interface CanvasProps {
  graph: GraphContent; selection: GraphSelection | null; onSelect: (selection: GraphSelection) => void; compact?: boolean
}

const narrowView = '(max-width: 650px)'

export function GraphCanvas(props: CanvasProps) {
  const [narrow, setNarrow] = useState(() => matchMedia(narrowView).matches)
  useEffect(() => {
    const viewport = matchMedia(narrowView)
    const change = (event: MediaQueryListEvent) => setNarrow(event.matches)
    viewport.addEventListener('change', change)
    return () => viewport.removeEventListener('change', change)
  }, [])
  const direction = narrow ? 'TB' : 'LR'
  return <GraphView key={direction} direction={direction} {...props} />
}

function GraphView({ graph, selection, onSelect, compact = false, direction }: CanvasProps & { direction: LayoutDirection }) {
  const { nodes: dataNodes, edges: dataEdges } = graph
  const positions = useMemo(() => layoutGraph({ nodes: dataNodes, edges: dataEdges }, direction), [dataNodes, dataEdges, direction])
  const pick = useMemo(() => (id: string) => onSelect({ type: 'node', id }), [onSelect])
  const built = useMemo<FlowNode[]>(() => dataNodes.map((node, index) => ({
    id: node.id, type: 'concept', position: positions.get(node.id) ?? { x: 0, y: 0 },
    width: nodeWidth, height: nodeHeight,
    data: { label: node.label, category: node.category, root: node.category === '核心主题' || index === 0, vertical: direction === 'TB', onPick: pick },
  })), [dataNodes, direction, pick, positions])
  const [nodes, setNodes, onNodesChange] = useNodesState(built)
  useEffect(() => setNodes(built), [built, setNodes])

  const flowNodes = useMemo(() => nodes.map(node => ({ ...node, selected: selection?.type === 'node' && selection.id === node.id })), [nodes, selection])
  const edgeIds = useMemo(() => new Set(dataNodes.map(node => node.id)), [dataNodes])
  const edges = useMemo<Edge[]>(() => dataEdges
    .filter(edge => edgeIds.has(edge.source_node_id) && edgeIds.has(edge.target_node_id))
    .map(edge => {
      const selected = selection?.type === 'edge' && selection.id === edge.id
      const color = selected ? '#b8aaff' : '#6576a9'
      return {
        id: edge.id, source: edge.source_node_id, target: edge.target_node_id, type: 'smoothstep', label: edge.relation,
        style: { stroke: color, strokeWidth: selected ? 2.2 : 1.4 },
        markerEnd: { type: MarkerType.ArrowClosed, color, height: 18, width: 18 },
        labelStyle: { fill: selected ? '#eae4ff' : '#b2c0e1', fontSize: 11 },
        labelBgStyle: { fill: '#111727', fillOpacity: 1 }, labelBgPadding: [6, 4], labelBgBorderRadius: 4,
        interactionWidth: 24, selected,
      }
    }), [dataEdges, edgeIds, selection])

  return <div className={compact ? 'graph-stage compact-stage' : 'graph-stage'}>
    {graph.nodes.length ? <>
      <div className="canvas-label"><Circle size={8} fill="currentColor" /> 知识图谱</div>
      <ReactFlow
        colorMode="dark" nodes={flowNodes} edges={edges} nodeTypes={nodeTypes} onNodesChange={onNodesChange}
        nodesConnectable={false} nodesFocusable={false} deleteKeyCode={null} selectionOnDrag={false}
        fitView fitViewOptions={{ padding: 0.19, maxZoom: 1 }} minZoom={0.14} maxZoom={2}
        onEdgeClick={(_, edge) => onSelect({ type: 'edge', id: edge.id })}
        proOptions={{ hideAttribution: true }} ariaLabelConfig={controlLabels}
      >
        <Background color="#343d57" gap={23} size={1.2} />
        <Controls showInteractive={false} position="bottom-left" />
      </ReactFlow>
    </> : <Empty title="图谱还没有节点">可以添加节点以开始整理知识。</Empty>}
  </div>
}
