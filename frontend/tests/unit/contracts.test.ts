import { describe, expect, it } from 'vitest'
import { internalReturn } from '../../src/app/paths'
import { operationId, withQuery } from '../../src/services/api/client'
import { offlineCatalog } from '../../src/services/demo/catalog'
import { checkDraftGraph, parseTags, validateTags, webUrl } from '../../src/utils/content'

describe('front-end contract helpers', () => {
  it('preserves repeated query parameters and URL-encodes search terms', () => {
    const path = withQuery('/api/recommendations', { topic_ids: ['a', 'b'], q: '核 聚变', limit: 6, graph_id: null })
    const params = new URL(path, 'http://localhost').searchParams
    expect(params.getAll('topic_ids')).toEqual(['a', 'b'])
    expect(params.get('q')).toBe('核 聚变')
    expect(params.get('graph_id')).toBeNull()
    expect(operationId()).toMatch(/^[a-f\d]{8}-[a-f\d]{4}-4[a-f\d]{3}-[89ab][a-f\d]{3}-[a-f\d]{12}$/)
  })

  it('limits external links and redirects to the intended destination type', () => {
    expect(webUrl('https://example.org/source')).toBe('https://example.org/source')
    expect(webUrl('ftp://example.org')).toBeUndefined()
    expect(webUrl('/internal')).toBeUndefined()
    expect(internalReturn('/topics/fusion/explore')).toBe('/topics/fusion/explore')
    expect(internalReturn('//example.org')).toBe('/repositories')
    expect(internalReturn('/login')).toBe('/repositories')
  })

  it('validates references, evidence, and tag limits before sending edits', () => {
    const fixture = offlineCatalog[0].graph
    expect(checkDraftGraph(fixture).nodes).toHaveLength(8)
    const wrong = { ...fixture, edges: [{ ...fixture.edges[0], source_node_id: 'absent' }] }
    expect(() => checkDraftGraph(wrong)).toThrow('关系')
    const withoutEvidence = { ...fixture, nodes: [{ ...fixture.nodes[0], evidence_status: 'supported', source_ids: [] }], edges: [] }
    expect(() => checkDraftGraph(withoutEvidence)).toThrow('节点')
    expect(validateTags(parseTags('部署, 能源，部署'))).toEqual(['部署', '能源'])
  })

  it('accepts every topic preset as a draft graph with an HTTPS cover', () => {
    for (const { topic, graph } of offlineCatalog) {
      expect(webUrl(topic.cover_url, true)).toBeTruthy()
      expect(checkDraftGraph(graph).nodes.length).toBeGreaterThan(0)
    }
    const business = offlineCatalog.find(({ topic }) => topic.slug === 'business')!
    expect(business.graph.sources).toEqual([])
    expect([...business.graph.nodes, ...business.graph.edges].every(item => item.evidence_status === 'insufficient')).toBe(true)
  })
})
