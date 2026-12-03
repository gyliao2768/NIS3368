import { Sparkles } from 'lucide-react'
import { type FormEvent, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAction, useIdempotency } from '../../app/hooks'
import { privateGraphPath } from '../../app/paths'
import { ErrorNotice } from '../../components/common/Feedback'
import { ApiError } from '../../services/api/client'
import { graphsApi } from '../../services/api/graphs'
import { webUrl } from '../../utils/content'
import { JobProgress } from './JobProgress'
import { useTrackedJob } from './useTrackedJob'

export function GenerateGraphForm({ owner, repositoryId, onSaved }: {
  owner: string; repositoryId?: string; onSaved: () => void
}) {
  const [topic, setTopic] = useState('')
  const [links, setLinks] = useState('')
  const action = useAction()
  const idempotency = useIdempotency()
  const tracked = useTrackedJob(owner, 'generate_graph')
  const result = tracked.job?.status === 'succeeded' && tracked.job.result && 'graph_id' in tracked.job.result ? tracked.job.result : null
  const completedId = result?.graph_id

  useEffect(() => {
    if (completedId) onSaved()
  }, [completedId, onSaved])

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!repositoryId) return
    const title = topic.trim()
    void action.run(async () => {
      if (!title) throw new Error('请输入要探索的主题。')
      const urls = [...new Set(links.split(/\r?\n/).map(text => text.trim()).filter(Boolean))]
      if (urls.length > 3 || urls.some(url => url.length > 2048 || !webUrl(url, true))) {
        throw new Error('请每行填写一条有效的 HTTPS 链接，最多 3 条。')
      }
      const body = { repository_id: repositoryId, topic: title, ...(urls.length ? { source_urls: urls } : {}) }
      try {
        const accepted = await idempotency(body, key => graphsApi.generate(body, key))
        tracked.start(accepted)
      } catch (error) {
        const existing = error instanceof ApiError && error.code === 'JOB_ALREADY_RUNNING' ? error.details?.job_id : null
        if (typeof existing === 'string') tracked.start({ job_id: existing, poll_after_ms: 0 })
        else throw error
      }
    })
  }

  return <section className="side-panel generate-panel" aria-labelledby="generate-heading">
    <div className="panel-heading"><span className="panel-icon"><Sparkles size={18} /></span><div>
      <h2 id="generate-heading">生成新图谱</h2><p>输入一个你想研究的主题。</p>
    </div></div>
    <form className="form-stack" onSubmit={submit}>
      <label>主题<input maxLength={100} value={topic} onChange={event => setTopic(event.target.value)} placeholder="例如：钠离子电池的储能应用" required /></label>
      <details className="options-details">
        <summary>添加参考链接</summary>
        <label>HTTPS 链接（可选）<textarea rows={3} value={links} onChange={event => setLinks(event.target.value)} placeholder="每行一条，最多三条" /></label>
      </details>
      <button type="submit" className="button primary" disabled={!repositoryId || action.pending || tracked.running}>
        <Sparkles size={16} />{action.pending ? '正在提交…' : '生成图谱'}
      </button>
      {!repositoryId && <small className="muted">先创建或选择一个私有仓库。</small>}
    </form>
    <ErrorNotice error={action.error} />
    {tracked.id && <JobProgress job={tracked.job} stages={['searching', 'analyzing', 'validating']} />}
    <ErrorNotice error={tracked.error} retry={tracked.retry} />
    {result && <Link className="button primary" to={privateGraphPath(result.repository_id, result.graph_id)}>打开生成的图谱</Link>}
    {(tracked.error || tracked.job?.status === 'failed' || result) && <button className="button small" type="button" onClick={tracked.dismiss}>关闭任务提示</button>}
  </section>
}
