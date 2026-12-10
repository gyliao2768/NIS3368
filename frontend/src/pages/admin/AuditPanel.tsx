import { FileSearch } from 'lucide-react'
import { type FormEvent, useState } from 'react'
import { useAction, useResource } from '../../app/hooks'
import { Empty, ErrorNotice, Loading } from '../../components/common/Feedback'
import { adminApi, type AuditQuery } from '../../services/api/admin'
import type { AuditLog, Page } from '../../types/api'
import { formatDate } from '../../utils/content'

const results = { success: '成功', denied: '拒绝', failure: '失败' }
const actions: Record<string, string> = {
  'submission.create': '提交投稿', 'submission.review': '审核投稿', 'submission.include': '投稿纳入草稿',
  'submission.migrate': '历史社区投稿迁移', 'snapshot.create': '创建空白草稿',
  'snapshot.refresh': '创建快照任务', 'snapshot.approve': '审批快照', 'snapshot.publish': '发布快照',
  'snapshot.rollback': '回滚快照', 'snapshot.rollback.reason': '回滚原因',
  'snapshot.delete': '删除快照',
  'snapshot.topic.create': '创建草稿主题', 'snapshot.topic.update': '更新草稿主题', 'snapshot.topic.delete': '删除草稿主题',
  'graph.update': '更新私有图谱', 'graph.delete': '删除私有图谱', 'graph.access_denied': '私有图谱访问被拒绝',
  'job.failed': '任务失败',
}

export function AuditPanel({ revision }: { revision: number }) {
  const [query, setQuery] = useState<AuditQuery>({})
  const key = JSON.stringify([query, revision])
  const audits = useResource(key, signal => adminApi.audit(query, signal))
  const [extra, setExtra] = useState<{ key: string; data: Page<AuditLog> } | null>(null)
  const shown = extra?.key === key ? extra.data : audits.data
  const [inputError, setInputError] = useState<unknown>()
  const more = useAction()

  function filter(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const field = (name: string) => String(form.get(name) ?? '').trim() || undefined
    const utc = (value?: string) => value && new Date(value).toISOString()
    setInputError(undefined)
    try {
      const from = utc(field('from'))
      const to = utc(field('to'))
      if (from && to && from >= to) throw new Error('起始时间需要早于结束时间。')
      const result = field('result')
      setExtra(null)
      setQuery({
        action: field('action'), actor_id: field('actor_id'), request_id: field('request_id'),
        resource_type: field('resource_type'), resource_id: field('resource_id'), from, to,
        result: result === 'success' || result === 'denied' || result === 'failure' ? result : undefined,
      })
    } catch (error) { setInputError(error) }
  }

  return <section className="side-panel audit-panel" aria-labelledby="audit-title">
    <div className="panel-heading"><span className="panel-icon"><FileSearch size={18} /></span><div><h2 id="audit-title">审计记录</h2></div></div>
    <form className="audit-filter" onSubmit={filter} onReset={() => { setQuery({}); setExtra(null); setInputError(undefined) }}>
      <label>操作<select name="action"><option value="">全部操作</option>{Object.entries(actions).map(([value, label]) =>
        <option key={value} value={value}>{label}</option>)}</select></label>
      <label>结果<select name="result"><option value="">全部结果</option>{Object.entries(results).map(([value, label]) =>
        <option key={value} value={value}>{label}</option>)}</select></label>
      <label>操作者 ID<input name="actor_id" /></label>
      <label>请求 ID<input name="request_id" /></label>
      <label>资源类型<select name="resource_type"><option value="">全部资源</option>
        <option value="snapshot">快照</option><option value="submission">投稿</option><option value="graph">图谱</option><option value="job">任务</option><option value="topic">主题</option></select></label>
      <label>资源 ID<input name="resource_id" /></label>
      <label>起始时间<input name="from" type="datetime-local" /></label>
      <label>结束时间<input name="to" type="datetime-local" /></label>
      <div className="page-actions"><button className="button primary" type="submit">筛选</button><button className="button" type="reset">清空</button></div>
    </form>
    <ErrorNotice error={inputError} />
    {audits.loading && !shown && <Loading>正在读取审计记录…</Loading>}
    <ErrorNotice error={audits.error} retry={() => { setExtra(null); audits.reload() }} />
    {shown && shown.items.length === 0 && <Empty title="没有匹配的审计记录" />}
    {Boolean(shown?.items.length) && <div className="table-scroll"><table className="audit-table">
      <thead><tr><th scope="col">时间</th><th scope="col">操作</th><th scope="col">操作者 / 资源</th><th scope="col">结果</th><th scope="col">请求 ID</th></tr></thead>
      <tbody>{shown?.items.map(item => <tr key={item.id}>
        <td><time dateTime={item.created_at}>{formatDate(item.created_at, true)}</time></td>
        <td>{actions[item.action] ?? item.action}</td>
        <td>{item.actor_id}<small>{item.resource_type} / {item.resource_id}</small></td>
        <td><span className={`status-tag ${item.result}`}>{results[item.result]}</span></td>
        <td><code>{item.request_id}</code>{Object.keys(item.details).length > 0 && <details><summary>查看详情</summary><pre>{JSON.stringify(item.details, null, 2)}</pre></details>}</td>
      </tr>)}</tbody>
    </table></div>}
    <ErrorNotice error={more.error} />
    {shown?.next_cursor && <button type="button" className="button small" disabled={more.pending} onClick={() => void more.run(async () => {
      const next = await adminApi.audit({ ...query, cursor: shown.next_cursor! })
      setExtra({ key, data: { ...next, items: [...new Map([...shown.items, ...next.items].map(item => [item.id, item])).values()] } })
    })}>加载更多记录</button>}
  </section>
}
