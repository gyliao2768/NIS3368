import { Check, Circle, LoaderCircle, X } from 'lucide-react'
import type { Job, JobStage } from '../../types/api'
import { ErrorNotice } from '../../components/common/Feedback'

const labels: Record<JobStage, string> = {
  searching: '搜索资料', analyzing: '分析与提取', validating: '校验结果',
  collecting: '采集资料', processing: '整理与抽取', cloning: '复制快照',
}

export function JobProgress({ job, stages }: { job?: Job; stages: JobStage[] }) {
  const current = job?.stage ? stages.indexOf(job.stage) : -1
  const state = job?.status ?? 'queued'
  return <div className="job-progress" aria-live="polite">
    <div className="job-status">
      {state === 'queued' ? '等待处理' : state === 'succeeded' ? '任务已完成' : state === 'failed'
        ? '任务失败' : job?.stage ? labels[job.stage] : '处理中'}
    </div>
    <ol className="job-stages">{stages.map((stage, index) => {
      const done = state === 'succeeded' || current > index
      const active = index === current
      return <li key={stage} data-state={done ? 'done' : active && state === 'failed' ? 'failed' : active ? 'active' : 'queued'}>
        {done ? <Check size={16} /> : active && state === 'failed' ? <X size={16} /> : active ? <LoaderCircle size={16} className="spin" /> : <Circle size={14} />}
        <span>{labels[stage]}</span>
      </li>
    })}</ol>
    {job?.error && <ErrorNotice error={job.error} />}
  </div>
}
