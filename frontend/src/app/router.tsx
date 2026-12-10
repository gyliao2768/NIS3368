import { lazy, Suspense } from 'react'
import { BrowserRouter, Link, Navigate, Route, Routes } from 'react-router-dom'
import { Empty, Loading } from '../components/common/Feedback'
import { AppLayout } from '../components/layout/AppLayout'
import { AuthProvider } from '../features/auth/AuthProvider'
import { RouteGuard } from '../features/auth/RouteGuard'
import { DiscoverPage } from '../pages/discover/DiscoverPage'

const ExplorePage = lazy(() => import('../pages/explore/ExplorePage').then(module => ({ default: module.ExplorePage })))
const TopicPage = lazy(() => import('../pages/topic/TopicPage').then(module => ({ default: module.TopicPage })))
const LoginPage = lazy(() => import('../pages/login/LoginPage').then(module => ({ default: module.LoginPage })))
const RepositoryPage = lazy(() => import('../pages/repository/RepositoryPage').then(module => ({ default: module.RepositoryPage })))
const AdminPage = lazy(() => import('../pages/admin/AdminPage').then(module => ({ default: module.AdminPage })))
const MySubmissionsPage = lazy(() => import('../pages/publication/PublicationManagement').then(module => ({ default: module.MySubmissionsPage })))

export function AppRouter() {
  return <BrowserRouter><AuthProvider>
    <Suspense fallback={<div className="shell page"><Loading>正在打开页面…</Loading></div>}>
      <Routes>
        <Route element={<AppLayout />}>
          <Route index element={<DiscoverPage />} />
          <Route path="topics/:topicId" element={<TopicPage />} />
          <Route path="topics/:topicId/explore" element={<ExplorePage />} />
          <Route path="login" element={<LoginPage />} />
          <Route element={<RouteGuard />}>
            <Route path="my-submissions" element={<MySubmissionsPage />} />
            <Route path="my-publications" element={<Navigate to="/my-submissions" replace />} />
            <Route path="repositories" element={<RepositoryPage />} />
            <Route path="repositories/:repositoryId/graphs/:graphId" element={<ExplorePage />} />
          </Route>
          <Route element={<RouteGuard admin />}>
            <Route path="admin" element={<AdminPage />} />
          </Route>
          <Route path="*" element={<div className="shell page"><Empty title="找不到此页面"><Link className="button primary" to="/">返回发现</Link></Empty></div>} />
        </Route>
      </Routes>
    </Suspense>
  </AuthProvider></BrowserRouter>
}
