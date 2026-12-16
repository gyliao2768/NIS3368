import { Activity, Database, FileClock, FileSearch, Layers, RefreshCw, ShieldCheck, UserCheck } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useAction, useIdempotency, useResource } from '../../app/hooks'
import { ErrorNotice, Loading } from '../../components/common/Feedback'
import { useAuth } from '../../features/auth/AuthProvider'
import { JobProgress } from '../../features/graph/JobProgress'
import { useTrackedJob } from '../../features/graph/useTrackedJob'
import { adminApi } from '../../services/api/admin'
import { ApiError, isDemo } from '../../services/api/client'
import { jobsApi } from '../../services/api/jobs'
import type { JobStage, RefreshInput } from '../../types/api'
import { formatDate } from '../../utils/content'
import { AuditPanel } from './AuditPanel'
import { importCollectedPresets } from './importCollectedPresets'
import { RegistrationPanel } from './RegistrationPanel'
import { SnapshotPanel } from './SnapshotPanel'
import { SubmissionManagement } from '../publication/PublicationManagement'

const healthLabels = { ok: '正常', degraded: '降级', unknown: '暂无记录' }
const collectStages: JobStage[] = ['collecting', 'processing', 'validating']
const cloneStages: JobStage[] = ['cloning', 'validating']
const prepareLocalDraft = import.meta.env.DEV && !isDemo

export function AdminPage() {
  const owner = useAuth().session!.user.id
  const [tab, setTab] = useState<'snapshots' | 'audit' | 'submissions' | 'registrations'>('snapshots')
  const [selected, setSelected] = useState('')
  const [revision, setRevision] = useState(0)
  const [refreshMode, setRefreshMode] = useState<RefreshInput['mode'] | null>(null)
  const status = useResource(`status:${revision}`, adminApi.status)
  const health = useResource(`health:${revision}`, adminApi.health)
  const task = useTrackedJob(owner, 'refresh_snapshot', prepareLocalDraft)
  const { forget } = task
  const action = useAction()
  const idempotency = useIdempotency()
  const result = task.job?.status === 'succeeded' && task.job.result && 'snapshot_id' in task.job.result ? task.job.result.snapshot_id : null
  const [prepared, setPrepared] = useState<string | null>(null)
  const [importFailure, setImportFailure] = useState<unknown>()
  const [importAttempt, retryImport] = useState(0)
  const preparing = Boolean(prepareLocalDraft && result && prepared !== result)
  const busy = action.pending || task.running || preparing
  const changed = () => setRevision(value => value + 1)

  useEffect(() => {
    if (!result) return
    let active = true
    setImportFailure(undefined)
    async function finish(snapshotId: string) {
      if (prepareLocalDraft) await importCollectedPresets(snapshotId)
      if (!active) return
      forget()
      setPrepared(snapshotId)
      setSelected(snapshotId)
      setTab('snapshots')
      setRevision(value => value + 1)
    }
    void finish(result).catch(error => { if (active) setImportFailure(error) })
    return () => { active = false }
  }, [result, forget, importAttempt])

  const reportedStage = task.job?.stage
  useEffect(() => {
    if (reportedStage === 'cloning') setRefreshMode('clone')
    if (reportedStage === 'collecting' || reportedStage === 'processing') setRefreshMode('collect')
  }, [reportedStage])

  function refresh(mode: RefreshInput['mode']) {
    const active = status.data?.active_snapshot_id
    if (mode === 'clone' && !active) return
    const input: RefreshInput = mode === 'clone' ? { mode, base_snapshot_id: active! } : { mode }
    setRefreshMode(mode)
    void action.run(async () => {
      try {
        const job = await idempotency(input, key => adminApi.refresh(input, key))
        task.start(job)
        changed()
      } catch (error) {
        const existing = error instanceof ApiError && error.code === 'JOB_ALREADY_RUNNING' ? error.details?.job_id : null
        if (typeof existing !== 'string') throw error

        const job = await jobsApi.get(existing).catch((lookupError: unknown) => {
          if (lookupError instanceof ApiError && [403, 404].includes(lookupError.status)) throw error
          throw lookupError
        })
        if (job.type !== 'refresh_snapshot') throw error
        setRefreshMode(null)
        task.start({ job_id: existing, poll_after_ms: 0 })
      }
    })
  }
  const stages = refreshMode === 'clone' ? cloneStages : refreshMode === 'collect' ? collectStages : reportedStage ? [reportedStage] : []

  return <div className="shell page admin-page">
    <header className="page-heading">
      <div><div className="eyebrow"><ShieldCheck size={16} /> 管理权限</div><h1>管理后台</h1><p>管理公共快照、服务状态与审计记录。</p></div>
      <button className="button" onClick={changed}><RefreshCw size={16} />刷新状态</button>
    </header>
    <div className="status-grid">
      <div className="status-card"><span><Activity size={17} /> 服务状态</span>
        <strong>{health.data ? healthLabels[health.data.status] : '—'}</strong>
        {health.data ? <small>公开快照 {formatDate(health.data.snapshot_updated_at, true)}</small> : <small>等待健康检查</small>}
      </div>
      <div className="status-card"><span><Database size={17} /> 依赖状态</span>
        {status.data ? <div className="dependency-list">{Object.entries(status.data.dependencies).map(([name, info]) =>
          <span key={name}>{name === 'sqlite' ? 'SQLite' : name === 'search' ? '搜索 API' : '模型 API'} <strong>{healthLabels[info.status]}</strong></span>)
        }</div> : <strong>—</strong>}
      </div>
      <div className="status-card"><span><Layers size={17} /> 缓存</span><strong>{status.data?.cache.entries ?? '—'}</strong>
        <small>{status.data ? `${status.data.cache.expired_entries} 条已过期` : '等待状态数据'}</small>
      </div>
      <div className="status-card"><span><FileClock size={17} /> 任务队列</span><strong>{status.data ? status.data.jobs.queued + status.data.jobs.running : '—'}</strong>
        <small>{status.data ? `${status.data.jobs.queued} 排队 · ${status.data.jobs.running} 运行中` : '等待状态数据'}</small>
      </div>
    </div>
    {(status.loading || health.loading) && <Loading>正在读取服务状态…</Loading>}
    <ErrorNotice error={health.error} retry={health.reload} />
    <ErrorNotice error={status.error} retry={status.reload} />
    <section className="side-panel refresh-panel">
      <div className="section-heading"><div><h2>生成公共草稿</h2><p>采集新资料，或复制当前公开版本继续编辑。</p></div>
        <div className="page-actions">
          <button className="button" disabled={!status.data?.active_snapshot_id || busy} onClick={() => refresh('clone')}><Layers size={16} />复制当前快照</button>
          <button className="button primary" disabled={busy} onClick={() => refresh('collect')}><RefreshCw size={16} />启动采集</button>
        </div>
      </div>
      <ErrorNotice error={action.error} />
      {task.id && !preparing && <JobProgress job={task.job} stages={stages} />}
      {preparing && !importFailure && <Loading>正在整理采集草稿…</Loading>}
      {preparing && <ErrorNotice error={importFailure} retry={() => retryImport(value => value + 1)} />}
      <ErrorNotice error={task.error} retry={task.retry} />
      {!preparing && (task.error || task.job?.status === 'failed' || result) && <button className="button small" onClick={task.dismiss}>关闭任务提示</button>}
    </section>
    <nav className="admin-tabs" aria-label="管理视图">
      <button className="filter-chip" aria-pressed={tab === 'submissions'} onClick={() => setTab('submissions')}>投稿审核</button>
      <button className="filter-chip" aria-pressed={tab === 'registrations'} onClick={() => setTab('registrations')}><UserCheck size={16} />账号审批</button>
      <button className="filter-chip" aria-pressed={tab === 'snapshots'} onClick={() => setTab('snapshots')}><FileClock size={16} />快照管理</button>
      <button className="filter-chip" aria-pressed={tab === 'audit'} onClick={() => setTab('audit')}><FileSearch size={16} />审计记录</button>
    </nav>
    {tab === 'submissions' ? <SubmissionManagement admin onIncluded={id => { setSelected(id); setTab('snapshots'); changed() }} />
      : tab === 'registrations' ? <RegistrationPanel revision={revision} onChanged={changed} />
      : tab === 'snapshots'
      ? !preparing && <SnapshotPanel selected={selected} select={setSelected} revision={revision} categories={status.data?.categories ?? []} onChanged={changed} />
      : <AuditPanel revision={revision} />}
  </div>
}
