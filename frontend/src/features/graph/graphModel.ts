import type { GraphContent, GraphDelta, PrivateGraph } from '../../types/api'

export function mergeGraph(graph: PrivateGraph, delta: GraphDelta): PrivateGraph | null {
  if (delta.graph_id !== graph.graph_id) return null
  if (delta.version <= graph.version) return graph
  if (delta.base_version !== graph.version || delta.version !== graph.version + 1) return null
  const merge = <T extends { id: string }>(current: T[], added: T[]) =>
    [...new Map([...current, ...added].map(item => [item.id, item])).values()]
  return {
    ...graph, version: delta.version, updated_at: delta.updated_at,
    nodes: merge(graph.nodes, delta.nodes), edges: merge(graph.edges, delta.edges), sources: merge(graph.sources, delta.sources),
  }
}

export function graphPath(graph: GraphContent, target: string): string[] {
  const valid = new Set(graph.nodes.map(node => node.id))
  if (!valid.has(target)) return []
  const outgoing = new Map<string, string[]>()
  const children = new Set<string>()
  for (const edge of graph.edges) {
    if (!valid.has(edge.source_node_id) || !valid.has(edge.target_node_id)) continue
    const next = outgoing.get(edge.source_node_id) ?? []
    next.push(edge.target_node_id)
    outgoing.set(edge.source_node_id, next)
    children.add(edge.target_node_id)
  }
  const roots = graph.nodes.filter(node => !children.has(node.id)).map(node => node.id)
  const queue = roots.length ? roots : [graph.nodes[0].id]
  const previous = new Map<string, string | null>(queue.map(id => [id, null]))
  for (let index = 0; index < queue.length; index++) {
    const id = queue[index]
    if (id === target) {
      const path: string[] = []
      for (let entry: string | null = target; entry; entry = previous.get(entry) ?? null) path.unshift(entry)
      return path
    }
    for (const next of outgoing.get(id) ?? []) {
      if (previous.has(next)) continue
      previous.set(next, id)
      queue.push(next)
    }
  }
  return [target]
}
