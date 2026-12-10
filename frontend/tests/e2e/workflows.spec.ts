import { expect, test, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'

async function signIn(page: Page, user: 'demo' | 'admin') {
  await page.getByLabel('用户名', { exact: true }).fill(user)
  await page.getByLabel('密码', { exact: true }).fill('nexus-demo')
  await page.getByRole('button', { name: '登录', exact: true }).click()
}

test('finds and explores a public graph, then edits and exports a private copy', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('link', { name: '可控核聚变', exact: true })).toBeVisible()
  await page.getByRole('searchbox').fill('聚变')
  await page.getByRole('button', { name: '搜索', exact: true }).click()
  await expect(page.getByRole('heading', { name: '搜索「聚变」' })).toBeVisible()
  await page.getByRole('link', { name: '可控核聚变', exact: true }).click()
  await expect(page.getByRole('heading', { name: '可控核聚变', exact: true })).toBeVisible()
  await page.getByRole('button', { name: '查看节点 磁约束', exact: true }).click()
  await page.getByRole('button', { name: '查看节点 托卡马克', exact: true }).click()
  await expect(page.getByRole('heading', { name: '托卡马克', exact: true })).toBeVisible()
  await expect(page.getByRole('navigation', { name: '当前图谱路径' }).getByRole('button', { name: '磁约束' })).toBeVisible()
  await expect(page.getByText('详细解读', { exact: true })).toBeVisible()
  await expect(page.getByText('来源与依据', { exact: true })).toHaveCount(0)
  await expect(page.getByText('查看节点列表', { exact: true })).toHaveCount(0)
  await expect(page.getByText('查看关系列表', { exact: true })).toHaveCount(0)
  await page.getByRole('link', { name: '主题详情' }).click()
  await expect(page.getByRole('heading', { name: '相关资讯' })).toBeVisible()
  await page.getByRole('link', { name: '打开知识图谱' }).click()
  await page.getByRole('link', { name: '登录后复制图谱' }).click()
  await signIn(page, 'demo')
  await page.getByRole('button', { name: '复制到我的仓库' }).click()
  await page.getByRole('button', { name: '复制图谱', exact: true }).click()
  await expect(page).toHaveURL(/\/repositories\/[^/]+\/graphs\//)
  await expect(page.getByText('版本 1', { exact: true })).toBeVisible()

  await page.getByRole('button', { name: '展开节点' }).click()
  await expect(page.getByText('已添加 3 个节点和 3 条关系')).toBeVisible()
  await expect(page.getByText('版本 2', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: '编辑图谱信息' }).click()
  await page.getByLabel('图谱标题').fill('聚变学习笔记')
  await page.getByRole('button', { name: '保存变更' }).click()
  await expect(page.getByRole('heading', { name: '聚变学习笔记', exact: true })).toBeVisible()
  await page.reload()
  await expect(page.getByRole('heading', { name: '聚变学习笔记', exact: true })).toBeVisible()
  await expect(page.getByText('版本 3', { exact: true })).toBeVisible()
  const downloadPromise = page.waitForEvent('download')
  await page.getByRole('button', { name: '导出 JSON' }).click()
  const download = await downloadPromise
  const content = JSON.parse(await readFile((await download.path())!, 'utf8'))
  expect(content.title).toBe('聚变学习笔记')
  expect(content.nodes).toHaveLength(11)
  await page.getByRole('button', { name: '删除图谱', exact: true }).click()
  await page.getByRole('button', { name: '确认删除' }).click()
  await expect(page.getByText('这个仓库还没有图谱')).toBeVisible()
})

test('creates a repository and resumes a graph generation job after refresh', async ({ page }) => {
  await page.goto('/repositories')
  await signIn(page, 'demo')
  await page.getByRole('button', { name: '新建仓库', exact: true }).click()
  await page.getByLabel('仓库名称').fill('实验资料')
  await page.getByRole('button', { name: '创建仓库' }).click()
  await expect(page.getByRole('heading', { name: '实验资料' })).toBeVisible()
  await page.getByLabel('主题', { exact: true }).fill('海洋观测技术')
  await page.getByRole('button', { name: '生成图谱', exact: true }).click()
  await expect(page.getByText('等待处理', { exact: true })).toBeVisible()
  await page.reload()
  await expect(page.getByText('任务已完成', { exact: true })).toBeVisible()
  await page.getByRole('link', { name: '打开生成的图谱' }).click()
  await expect(page.getByRole('heading', { name: '海洋观测技术', exact: true }).first()).toBeVisible()
  await page.getByRole('button', { name: '添加节点', exact: true }).click()
  await page.getByLabel('节点名称').fill('观测卫星')
  await page.getByLabel('节点分类').fill('观测技术')
  await page.getByRole('button', { name: '保存变更' }).click()
  await expect(page.getByRole('heading', { name: '观测卫星' })).toBeVisible()
  await page.getByRole('button', { name: '添加关系', exact: true }).click()
  await page.getByRole('combobox', { name: '起点节点' }).selectOption({ label: '海洋观测技术' })
  await page.getByRole('combobox', { name: '终点节点' }).selectOption({ label: '观测卫星' })
  await page.getByLabel('关系名称').fill('观测手段')
  await page.getByRole('button', { name: '保存变更' }).click()
  await expect(page.getByRole('heading', { name: '观测手段' })).toBeVisible()
  await page.getByRole('button', { name: '退出登录' }).click()
  await expect(page).toHaveURL('/')
  await page.goto('/repositories')
  await expect(page.getByRole('heading', { name: '登录 NEXUS' })).toBeVisible()
})

test('reviews, edits, publishes and rolls back an administrator snapshot', async ({ page }) => {
  await page.goto('/admin')
  await signIn(page, 'admin')
  await expect(page.getByRole('heading', { name: '管理后台' })).toBeVisible()
  await page.getByRole('button', { name: '复制当前快照' }).click()
  await expect(page.getByText('任务已完成', { exact: true })).toBeVisible({ timeout: 12_000 })
  await page.getByRole('button', { name: '新建主题', exact: true }).click()
  await page.getByLabel('载入主题预设').selectOption({ label: '数据库与数据工程' })
  await expect(page.getByLabel('封面 HTTPS 地址')).toHaveValue(/^https:\/\//)
  await expect(page.getByLabel('图谱 JSON')).toHaveValue(/PostgreSQL/)
  await page.getByLabel('主题标题').fill('海岸观测')
  await page.getByLabel('主题标识').fill('coastal-observation')
  await page.getByRole('combobox', { name: '分类', exact: true }).selectOption('space')
  await page.getByRole('button', { name: '保存主题' }).click()
  await expect(page.getByRole('heading', { name: '海岸观测', exact: true })).toBeVisible()
  await page.getByRole('button', { name: '编辑主题', exact: true }).click()
  await page.getByLabel('主题标题').fill('海岸遥感观测')
  await page.getByRole('button', { name: '保存主题' }).click()
  await expect(page.getByRole('heading', { name: '海岸遥感观测', exact: true })).toBeVisible()
  await page.getByRole('combobox', { name: '预览主题' }).selectOption({ label: '量子计算实验' })
  await page.getByRole('button', { name: '删除草稿主题' }).click()
  await page.getByRole('button', { name: '确认删除' }).click()
  await expect(page.getByText('草稿主题已删除。')).toBeVisible()
  await page.getByRole('button', { name: '审批快照', exact: true }).click()
  await page.getByRole('button', { name: '确认审批' }).click()
  await page.getByRole('button', { name: '发布快照', exact: true }).click()
  await page.getByRole('button', { name: '确认发布' }).click()
  await expect(page.getByText('公开版本已更新。')).toBeVisible()
  await page.getByRole('link', { name: '发现', exact: true }).click()
  await expect(page.getByRole('link', { name: '海岸遥感观测', exact: true })).toBeVisible()
  await page.getByRole('link', { name: '管理后台', exact: true }).click()
  await page.getByRole('button', { name: /已归档/ }).click()
  await page.getByRole('button', { name: '回滚到该版本' }).click()
  await page.getByLabel('回滚原因').fill('验证回滚流程')
  await page.getByRole('button', { name: '确认回滚' }).click()
  await expect(page.getByText('公开版本已更新。')).toBeVisible()
  await page.getByRole('button', { name: '审计记录', exact: true }).click()
  await page.getByRole('combobox', { name: '操作', exact: true }).selectOption('snapshot.rollback')
  await page.getByRole('button', { name: '筛选', exact: true }).click()
  await expect(page.getByRole('cell', { name: '回滚快照', exact: true })).toBeVisible()
  await page.getByRole('button', { name: '退出登录', exact: true }).click()
  await expect(page).toHaveURL('/')
  await expect(page.getByRole('heading', { name: '发现主题', exact: true })).toBeVisible()
})

test('shows an offline public snapshot on a small screen when the live service is offline', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 836 })
  await page.route(/^http:\/\/127\.0\.0\.1:5181\/api\//, async route => route.fulfill({
    status: 503, json: { code: 'SERVICE_UNAVAILABLE', message: '服务不可用', retryable: true, request_id: 'offline' },
  }))
  await page.goto('http://127.0.0.1:5181/?tab=official')
  await expect(page.getByText('服务暂不可用，当前显示离线公共快照。')).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  await page.getByRole('link', { name: '可控核聚变', exact: true }).click()
  await expect(page.getByRole('heading', { name: '可控核聚变', exact: true })).toBeVisible()
  await expect(page.getByRole('link', { name: '登录后复制图谱' })).toHaveCount(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
})

test('sends a same-origin session cookie and CSRF token to the live API', async ({ page }) => {
  const session = {
    user: { id: 'u-live', username: 'tester', role: 'user' },
    csrf_token: 'live-csrf', expires_at: '2030-01-01T00:00:00Z',
  }
  await page.route('**/api/auth/me', route => route.fulfill({
    status: 401, json: { code: 'UNAUTHENTICATED', message: '请登录', retryable: false, request_id: 'session' },
  }))
  await page.route('**/api/auth/login', async route => {
    expect(route.request().postDataJSON()).toEqual({ username: 'tester', password: 'sample' })
    expect(route.request().headers()['x-csrf-token']).toBeUndefined()
    await route.fulfill({ headers: { 'set-cookie': 'nexus_session=mock; HttpOnly; SameSite=Lax; Path=/' }, json: session })
  })
  await page.route('**/api/me/repositories', async route => {
    if (route.request().method() === 'GET') return route.fulfill({ json: { items: [], next_cursor: null } })
    expect(await route.request().headerValue('cookie')).toContain('nexus_session=mock')
    expect(route.request().headers()['x-csrf-token']).toBe('live-csrf')
    expect(route.request().postDataJSON()).toEqual({ name: '真实接口联调' })
    await route.fulfill({ status: 201, json: { id: 'new-repo', owner_id: 'u-live', name: '真实接口联调', visibility: 'private', created_at: '2026-11-30T08:00:00Z' } })
  })
  await page.route('**/api/me/repositories/new-repo/graphs', route => route.fulfill({ json: { repository_id: 'new-repo', items: [], next_cursor: null } }))
  await page.goto('http://127.0.0.1:5181/repositories')
  await page.getByLabel('用户名', { exact: true }).fill('tester')
  await page.getByLabel('密码', { exact: true }).fill('sample')
  await page.getByRole('button', { name: '登录', exact: true }).click()
  await expect(page.getByRole('heading', { name: '我的仓库' })).toBeVisible()
  await page.getByRole('button', { name: '新建仓库', exact: true }).first().click()
  await page.getByLabel('仓库名称').fill('真实接口联调')
  await page.getByRole('button', { name: '创建仓库', exact: true }).click()
  await expect(page.getByRole('heading', { name: '真实接口联调' })).toBeVisible()
})

test('shows Django category names on topic details and related topics', async ({ page }) => {
  const updated_at = '2026-11-30T08:00:00Z'
  const topic = {
    id: 'science-topic', slug: 'science-topic', title: '聚变实验', summary: '', category: 'science',
    tags: [], cover_url: null, updated_at,
  }
  await page.route('**/api/auth/me', route => route.fulfill({ status: 401, json: {} }))
  await page.route('**/api/topics/science-topic', route => route.fulfill({
    json: {
      topic, snapshot_id: 'snapshot', sources: [],
      related_topics: [{ ...topic, id: 'technology-topic', slug: 'technology-topic', title: '工程技术', category: 'technology' }],
    },
  }))
  await page.goto('http://127.0.0.1:5181/topics/science-topic')
  await expect(page.getByText('科学', { exact: true })).toBeVisible()
  await expect(page.getByRole('link', { name: '工程技术 科技', exact: true })).toBeVisible()
})

test('preserves the collection conflict message when the existing job is inaccessible', async ({ page }) => {
  const response = { code: 'JOB_ALREADY_RUNNING', message: '已有尚未完成的任务', retryable: false, request_id: 'conflict', details: { job_id: 'existing' } }
  let lookups = 0
  await page.route(url => url.port === '5181' && url.pathname.startsWith('/api/'), async route => {
    const path = new URL(route.request().url()).pathname
    const time = '2026-11-30T08:00:00Z'
    const dependency = { status: 'ok', checked_at: time }
    switch (path) {
      case '/api/auth/me':
        return route.fulfill({ json: {
          user: { id: 'admin-user', username: 'admin', role: 'admin' }, csrf_token: 'csrf', expires_at: '2030-01-01T00:00:00Z',
        } })
      case '/api/health':
        return route.fulfill({ json: { status: 'degraded', snapshot_id: null, snapshot_updated_at: null } })
      case '/api/admin/status':
        return route.fulfill({ json: {
          status: 'degraded', active_snapshot_id: null, snapshot_updated_at: null,
          dependencies: { sqlite: dependency, search: dependency, llm: dependency },
          cache: { entries: 0, expired_entries: 0 }, jobs: { queued: 0, running: 1 },
          categories: [], checked_at: time,
        } })
      case '/api/admin/snapshots':
        return route.fulfill({ json: { items: [], active_snapshot_id: null, next_cursor: null } })
      case '/api/admin/refresh':
        return route.fulfill({ status: 409, json: response })
      case '/api/jobs/existing':
        lookups++
        return route.fulfill({ status: 404, json: {
          code: 'RESOURCE_NOT_FOUND', message: '任务不存在', retryable: false, request_id: 'lookup',
        } })
      default:
        return route.fallback()
    }
  })
  await page.goto('http://127.0.0.1:5181/admin')
  await page.getByRole('button', { name: '启动采集', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('已有尚未完成的任务')
  await expect(page.getByText('任务不存在', { exact: true })).toHaveCount(0)
  expect(lookups).toBe(1)
})
