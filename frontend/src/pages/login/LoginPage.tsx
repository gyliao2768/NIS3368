import { Eye, EyeOff, LockKeyhole, Network, UserPlus } from 'lucide-react'
import { type FormEvent, useState } from 'react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom'
import { useAction } from '../../app/hooks'
import { internalReturn } from '../../app/paths'
import { ErrorNotice, Loading } from '../../components/common/Feedback'
import { useAuth } from '../../features/auth/AuthProvider'
import { authApi } from '../../services/api/auth'
import { isDemo } from '../../services/api/client'

export function LoginPage() {
  const { session, checking, login } = useAuth()
  const location = useLocation()
  const navigate = useNavigate()
  const action = useAction()
  const [mode, setMode] = useState<'login' | 'register'>('login')
  const [visible, showPassword] = useState(false)
  const [registeredMessage, setRegisteredMessage] = useState<string | null>(null)
  const destination = internalReturn(location.state?.from)

  if (session) return <Navigate to={destination} replace />

  function switchMode(next: 'login' | 'register') {
    setMode(next)
    setRegisteredMessage(null)
    action.clear()
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const formElement = event.currentTarget
    const form = new FormData(formElement)
    const username = String(form.get('username') ?? '').trim()
    const password = String(form.get('password') ?? '')
    const passwordConfirm = String(form.get('password_confirm') ?? '')
    void action.run(async () => {
      if (mode === 'login') {
        if (!username || !password) throw new Error('请输入用户名和密码。')
        await login(username, password)
        navigate(destination, { replace: true })
      } else {
        if (!username || !password || !passwordConfirm) throw new Error('请填写用户名、密码和确认密码。')
        if (password.length < 10) throw new Error('密码长度至少为 10 位。')
        if (password !== passwordConfirm) throw new Error('两次输入的密码不一致。')
        const result = await authApi.register(username, password, passwordConfirm)
        setRegisteredMessage(result.message)
        formElement.reset()
      }
    })
  }

  return <div className="shell login-shell">
    <div className="login-card">
      <span className="login-mark"><Network size={26} /></span>
      <h1>{mode === 'login' ? '登录 NEXUS' : '申请注册账号'}</h1>
      <p className="muted">{mode === 'login' ? '登录后打开私有仓库，保存和继续探索图谱。' : '提交注册申请后，需等待管理员审批通过方可登录。'}</p>
      {!isDemo && <div className="sidebar-actions" role="tablist" aria-label="登录或注册">
        <button type="button" className="filter-chip" aria-pressed={mode === 'login'} onClick={() => switchMode('login')}>登录</button>
        <button type="button" className="filter-chip" aria-pressed={mode === 'register'} onClick={() => switchMode('register')}>申请注册</button>
      </div>}
      {checking && <Loading>正在恢复会话…</Loading>}
      {registeredMessage && <p className="demo-hint" role="status">{registeredMessage}</p>}
      <form className="form-stack" onSubmit={submit}>
        <label>用户名
          <input name="username" autoComplete="username" minLength={mode === 'register' ? 3 : 1} maxLength={mode === 'register' ? 32 : 64} required />
        </label>
        <label>密码<span className="password-input">
          <input name="password" type={visible ? 'text' : 'password'} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} minLength={mode === 'register' ? 10 : 1} maxLength={256} required />
          <button type="button" aria-label={visible ? '隐藏密码' : '显示密码'} onClick={() => showPassword(value => !value)}>{visible ? <EyeOff size={17} /> : <Eye size={17} />}</button>
        </span></label>
        {mode === 'register' && <>
          <label>确认密码<input name="password_confirm" type={visible ? 'text' : 'password'} autoComplete="new-password" minLength={10} maxLength={256} required /></label>
          <small className="muted">用户名支持 3–32 位字母、数字、下划线、点或连字符；密码至少 10 位，不能为纯数字或常见弱口令。</small>
        </>}
        <ErrorNotice error={action.error} />
        <button className="button primary" type="submit" disabled={checking || action.pending}>
          {mode === 'login'
            ? <><LockKeyhole size={16} />{action.pending ? '登录中…' : '登录'}</>
            : <><UserPlus size={16} />{action.pending ? '提交中…' : '提交注册申请'}</>}
        </button>
      </form>
      {isDemo && <p className="demo-hint">演示账号 <code>demo</code> 或 <code>admin</code>，密码 <code>nexus-demo</code>。</p>}
      <Link to="/" className="text-link">继续浏览公共广场</Link>
    </div>
  </div>
}
