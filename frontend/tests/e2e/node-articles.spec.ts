import { expect, test } from '@playwright/test'

test('shows the selected node article and ignores late responses from a previous selection', async ({ page }) => {
  let releaseFirst!: () => void
  let firstRequested!: () => void
  const firstStarted = new Promise<void>(resolve => { firstRequested = resolve })
  const holdFirst = new Promise<void>(resolve => { releaseFirst = resolve })
  const node = (id: string, label: string) => ({ id, label, category: '电池', description: `${label}的简介`, source_ids: [], evidence_status: 'insufficient' })
  await page.route(url => url.pathname.startsWith('/api/'), async route => {
    const path = new URL(route.request().url()).pathname
    if (path === '/api/auth/me') return route.fulfill({ json: {
      user: { id: 'reader', username: 'reader', role: 'user' }, csrf_token: 'article-csrf', expires_at: '2030-01-01T00:00:00Z',
    } })
    if (path === '/api/topics/battery/graph') return route.fulfill({ json: {
      mode: 'snapshot', topic_id: 'battery', snapshot_id: 'snapshot', graph_id: null, repository_id: null, version: null,
      title: '电池技术', summary: '', tags: [], generated_at: '2026-12-10T00:00:00Z', updated_at: '2026-12-10T00:00:00Z',
      nodes: [node('sodium', '钠离子电池'), node('lithium', '锂离子电池')],
      edges: [{ id: 'comparison', source_node_id: 'sodium', target_node_id: 'lithium', relation: '对比', description: '', source_ids: [], evidence_status: 'insufficient' }], sources: [],
    } })
    if (path === '/api/graphs/node-article') {
      expect(route.request().method()).toBe('POST')
      expect(route.request().headers()['x-csrf-token']).toBe('article-csrf')
      const { node_id } = route.request().postDataJSON()
      if (node_id === 'sodium') { firstRequested(); await holdFirst }
      return route.fulfill({ json: { node_id, article: `### 工作原理\n\n${node_id === 'sodium' ? '钠电池专属正文' : '锂电池专属正文'}` } })
    }
    return route.fulfill({ json: { items: [], next_cursor: null, categories: [], snapshot_id: 'snapshot' } })
  })
  await page.goto('http://127.0.0.1:5181/topics/battery/explore')
  await firstStarted
  await page.getByRole('button', { name: '查看节点 锂离子电池', exact: true }).click()
  await expect(page.getByText('锂电池专属正文')).toBeVisible()
  releaseFirst()
  await expect(page.getByText('钠电池专属正文')).toHaveCount(0)
  await expect(page.getByText('来源与依据', { exact: true })).toHaveCount(0)
  await expect(page.getByText('查看节点列表', { exact: true })).toHaveCount(0)
  await expect(page.getByText('查看关系列表', { exact: true })).toHaveCount(0)
  await page.screenshot({ path: 'test-results/node-article-desktop.png', fullPage: true })
  await page.setViewportSize({ width: 390, height: 836 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
})
