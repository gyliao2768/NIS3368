import { Check, UserCheck, X } from 'lucide-react'
import { useAction, useResource } from '../../app/hooks'
import { Empty, ErrorNotice, Loading } from '../../components/common/Feedback'
import { adminApi } from '../../services/api/admin'
import { formatDate } from '../../utils/content'

export function RegistrationPanel({ revision, onChanged }: { revision: number; onChanged: () => void }) {
  const list = useResource(`registrations:${revision}`, adminApi.registrations)
  const action = useAction()

  function review(id: string, decision: 'approved' | 'rejected') {
    void action.run(async () => {
      await adminApi.reviewRegistration(id, decision)
      onChanged()
    })
  }

  return <section className="side-panel" aria-labelledby="registrations-title">
    <div className="panel-heading">
      <span className="panel-icon"><UserCheck size={18} /></span>
      <div><h2 id="registrations-title">账号审批</h2><p>审批新用户提交的注册申请，通过后方可登录。</p></div>
    </div>
    <ErrorNotice error={list.error} retry={list.reload} />
    <ErrorNotice error={action.error} />
    {list.loading && !list.data && <Loading>正在读取待审批账号…</Loading>}
    {list.data && list.data.items.length === 0 && <Empty title="暂无待审批的注册申请" />}
    {list.data && list.data.items.length > 0 && <div className="audit-list">
      {list.data.items.map(item => <div key={item.id} className="audit-row">
        <div>
          <strong>{item.username}</strong>
          <small className="muted">申请时间：{formatDate(item.created_at, true)}</small>
        </div>
        <div className="page-actions">
          <button type="button" className="button small primary" disabled={action.pending} onClick={() => review(item.id, 'approved')}><Check size={14} />通过</button>
          <button type="button" className="button small danger-text" disabled={action.pending} onClick={() => review(item.id, 'rejected')}><X size={14} />拒绝</button>
        </div>
      </div>)}
    </div>}
  </section>
}
