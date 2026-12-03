import { AlertCircle, CloudOff, LoaderCircle, SearchX } from 'lucide-react'
import type { ReactNode } from 'react'
import { ApiError } from '../../services/api/client'
import type { ErrorResponse } from '../../types/api'

export function Loading({ children = '加载中…' }: { children?: ReactNode }) {
  return <div className="feedback" role="status"><LoaderCircle size={18} className="spin" />{children}</div>
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return <div className="empty-state"><SearchX size={25} /><strong>{title}</strong>{children && <div>{children}</div>}</div>
}

export function ErrorNotice({ error, retry }: { error: unknown; retry?: () => void }) {
  if (!error) return null
  const message = error instanceof Error || typeof error === 'object' && 'message' in error ? String(error.message) : '操作失败，请重试。'
  const id = error instanceof ApiError ? error.requestId : (error as Partial<ErrorResponse>).request_id
  return <div className="notice error" role="alert">
    <AlertCircle size={18} /><div>{message}{id && <small>请求 ID {id}</small>}</div>
    {retry && <button type="button" className="button small" onClick={retry}>重试</button>}
  </div>
}

export function OfflineNotice({ onRetry }: { onRetry?: () => void }) {
  return <div className="notice offline" role="status">
    <CloudOff size={17} /><div>服务暂不可用，当前显示离线公共快照。</div>
    {onRetry && <button type="button" className="button small" onClick={onRetry}>重新连接</button>}
  </div>
}
