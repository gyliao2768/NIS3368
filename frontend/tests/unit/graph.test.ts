import { describe, expect, it } from 'vitest'
import { graphPath, mergeGraph } from '../../src/features/graph/graphModel'
import { layoutGraph } from '../../src/features/graph/layout'
import { offlineCatalog } from '../../src/services/demo/catalog'
import type { GraphDelta, PrivateGraph } from '../../src/types/api'

const base: PrivateGraph = {
  ...offlineCatalog[0].graph,
  mode: 'live', graph_id: 'private-fusion', repository_id: 'owned', version: 1,
}
const delta: GraphDelta = {
  graph_id: base.graph_id, base_version: 1, version: 2, updated_at: '2026-11-30T10:00:00Z',
  nodes: [{ ...base.nodes[0], id: 'added', label: '新增概念' }], edges: [], sources: [],
}

describe('graph updates', () => {
  it('merges fresh deltas by ID without mutating the earlier graph', () => {
    const next = mergeGraph(base, delta)!
    expect(next.version).toBe(2)
    expect(next.nodes).toHaveLength(base.nodes.length + 1)
    expect(next.nodes.at(-1)?.label).toBe('新增概念')
    expect(base.nodes.some(node => node.id === 'added')).toBe(false)
    expect(mergeGraph(next, delta)).toBe(next)
  })

  it('requires a contiguous version and matching graph ID', () => {
    expect(mergeGraph(base, { ...delta, base_version: 2, version: 3 })).toBeNull()
    expect(mergeGraph(base, { ...delta, graph_id: 'other' })).toBeNull()
    expect(mergeGraph(base, { ...delta, version: 1 })).toBe(base)
  })

  it('finds a directed evidence path and generates positions for valid nodes', () => {
    expect(graphPath(base, 'n4')).toEqual(['n1', 'n2', 'n3', 'n4'])
    expect(graphPath(base, 'missing')).toEqual([])
    const positions = layoutGraph(base)
    expect(positions.size).toBe(base.nodes.length)
    expect(positions.get('n4')!.x).toBeGreaterThan(positions.get('n1')!.x)
    expect(layoutGraph({ nodes: [], edges: [] }).size).toBe(0)
  })

  it('terminates traversal for a graph with a cycle', () => {
    const cyclic = { ...base, edges: [...base.edges, { ...base.edges[0], id: 'loop', source_node_id: 'n4', target_node_id: 'n1' }] }
    expect(graphPath(cyclic, 'n4')).toEqual(['n1', 'n2', 'n3', 'n4'])
  })
})
