import dagre from '@dagrejs/dagre'
import type { GraphContent } from '../../types/api'

export const nodeWidth = 186
export const nodeHeight = 66
export type LayoutDirection = 'LR' | 'TB'

export function layoutGraph(graph: Pick<GraphContent, 'nodes' | 'edges'>, direction: LayoutDirection = 'LR') {
  const layout = new dagre.graphlib.Graph({ multigraph: true })
    .setGraph({ rankdir: direction, nodesep: direction === 'TB' ? 30 : 48, ranksep: direction === 'TB' ? 55 : 100, marginx: 12, marginy: 12 })
    .setDefaultEdgeLabel(() => ({}))
  graph.nodes.forEach(node => layout.setNode(node.id, { width: nodeWidth, height: nodeHeight }))
  graph.edges.forEach(edge => {
    if (layout.hasNode(edge.source_node_id) && layout.hasNode(edge.target_node_id)) {
      layout.setEdge(edge.source_node_id, edge.target_node_id, {}, edge.id)
    }
  })
  dagre.layout(layout)
  return new Map(graph.nodes.map(node => {
    const position = layout.node(node.id)
    return [node.id, { x: position.x - nodeWidth / 2, y: position.y - nodeHeight / 2 }]
  }))
}
