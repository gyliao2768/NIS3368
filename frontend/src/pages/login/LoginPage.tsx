import { Eye, EyeOff, LockKeyhole, Network } from 'lucide-react'
import { type FormEvent, useState } from 'react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom'
import { useAction } from '../../app/hooks'
import { internalReturn } from '../../app/paths'
import { ErrorNotice, Loading } from '../../components/common/Feedback'
import { useAuth } from '../../features/auth/AuthProvider'
import { isDemo } from '../../services/api/client'

export function LoginPage() {
  const { session, checking, login } = useAuth()
  const location = useLocation()
  const navigate = useNavigate()
  const action = useAction()
  const [visible, showPassword] = useState(false)
  const destination = internalReturn(location.state?.from)

  if (session) return <Navigate to={destination} replace />

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const username = String(form.get('username') ?? '').trim()
    const password = String(form.get('password') ?? '')
    void action.run(async () => {
      if (!username || !password) throw new Error('请输入用户名和密码。')
      await login(username, password)
      navigate(destination, { replace: true })
    })
  }

  return <div className="shell login-shell">
    <div className="login-card">
      <span className="login-mark"><Network size={26} /></span>
      <h1>登录 NEXUS</h1>
      <p className="muted">登录后打开私有仓库，保存和继续探索图谱。</p>
      {checking && <Loading>正在恢复会话…</Loading>}
      <form className="form-stack" onSubmit={submit}>
        <label>用户名<input name="username" autoComplete="username" maxLength={64} required /></label>
        <label>密码<span className="password-input">
          <input name="password" type={visible ? 'text' : 'password'} autoComplete="current-password" maxLength={256} required />
          <button type="button" aria-label={visible ? '隐藏密码' : '显示密码'} onClick={() => showPassword(value => !value)}>{visible ? <EyeOff size={17} /> : <Eye size={17} />}</button>
        </span></label>
        <ErrorNotice error={action.error} />
        <button className="button primary" type="submit" disabled={checking || action.pending}><LockKeyhole size={16} />{action.pending ? '登录中…' : '登录'}</button>
      </form>
      {isDemo && <p className="demo-hint">演示账号 <code>demo</code> 或 <code>admin</code>，密码 <code>nexus-demo</code>。</p>}
      <Link to="/" className="text-link">继续浏览公共广场</Link>
    </div>
  </div>
}
