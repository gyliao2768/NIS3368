import { Link, Navigate, Outlet, useLocation } from 'react-router-dom'
import { Empty, Loading } from '../../components/common/Feedback'
import { useAuth } from './AuthProvider'

export function RouteGuard({ admin = false }: { admin?: boolean }) {
  const { checking, session } = useAuth()
  const location = useLocation()
  if (checking) return <div className="shell page"><Loading>正在检查会话…</Loading></div>
  if (!session) return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />
  if (admin && session.user.role !== 'admin') return <div className="shell page">
    <Empty title="需要管理员权限"><Link to="/" className="button">返回发现</Link></Empty>
  </div>
  return <Outlet />
}
