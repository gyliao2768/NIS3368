import { Compass, Database, LogIn, LogOut, Network, ShieldCheck, UserRound } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, NavLink, Navigate, Outlet, useLocation } from 'react-router-dom'
import { useAction } from '../../app/hooks'
import { useAuth } from '../../features/auth/AuthProvider'
import { isDemo } from '../../services/api/client'
import { ErrorNotice, Loading } from '../common/Feedback'

export function AppLayout() {
  const { session, checking, logout } = useAuth()
  const exit = useAction()
  const location = useLocation()
  const [exitLocationKey, setExitLocationKey] = useState<string | null>(null)
  const leaving = exitLocationKey === location.key
  useEffect(() => { window.scrollTo(0, 0) }, [location.pathname])

  function signOut() {
    void exit.run(async () => {
      setExitLocationKey(location.key)
      try {
        await logout()
      } catch (error) {
        setExitLocationKey(null)
        throw error
      }
    })
  }

  return <>
    <a href="#main-content" className="skip-link">跳到主要内容</a>
    <header className="site-header">
      <div className="shell topbar">
        <Link to="/" className="brand" aria-label="NEXUS 首页">
          <span className="brand-mark"><Network size={21} strokeWidth={2.2} /></span>
          <span>NEXUS<span className="brand-dot">.</span></span>
        </Link>
        <nav className="primary-nav" aria-label="主导航">
          <NavLink to="/" end><Compass size={16} />发现</NavLink>
          <NavLink to="/repositories"><Database size={16} />我的仓库</NavLink>
          {session && <NavLink to="/my-submissions"><Network size={16} />投稿记录</NavLink>}
          {session?.user.role === 'admin' && <NavLink to="/admin"><ShieldCheck size={16} />管理后台</NavLink>}
        </nav>
        <div className="top-actions">
          {isDemo && <span className="demo-label">演示模式</span>}
          {!checking && (session
            ? <><span className="user-label"><UserRound size={15} />{session.user.username}</span>
              <button aria-label="退出登录" title="退出登录" className="icon-button" disabled={exit.pending} onClick={signOut}><LogOut size={17} /></button></>
            : <Link to="/login" state={{ from: location.pathname + location.search }} className="button small"><LogIn size={16} />登录</Link>)}
        </div>
      </div>
    </header>
    {Boolean(exit.error) && <div className="shell"><ErrorNotice error={exit.error} /></div>}
    <main id="main-content" tabIndex={-1}>
      {leaving
        ? exit.pending ? <div className="shell page"><Loading>正在退出…</Loading></div> : <Navigate to="/" replace />
        : <Outlet />}
    </main>
    <footer className="site-footer">
      <div className="shell footer-inner"><span className="footer-brand">NEXUS<span>.</span></span><span>科技主题与可追溯知识图谱</span></div>
    </footer>
  </>
}
