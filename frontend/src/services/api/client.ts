import type { ErrorResponse } from '../../types/api'

const loadDemo = import.meta.env.MODE === 'demo' ? () => import('../demo/server') : null
export const isDemo = loadDemo !== null

export class ApiError extends Error {
  constructor(public readonly status: number, public readonly response: ErrorResponse) {
    super(response.message)
    this.name = 'ApiError'
  }

  get code() { return this.response.code }
  get details() { return this.response.details }
  get requestId() { return this.response.request_id }
  get retryable() { return this.response.retryable }
}

export type Query = Record<string, string | number | readonly string[] | undefined | null>
type ApiPath = `/api/${string}`
interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE'
  body?: unknown
  query?: Query
  signal?: AbortSignal
  key?: string
}

let csrfToken: string | null = null
export const sessionEvents = new EventTarget()

export function setCsrfToken(token: string | null) {
  csrfToken = token
}

export function withQuery(path: string, query: Query = {}) {
  const params = new URLSearchParams()
  for (const [name, value] of Object.entries(query)) {
    if (value === null || value === undefined || value === '') continue
    if (typeof value === 'string' || typeof value === 'number') params.set(name, String(value))
    else value.forEach(item => params.append(name, item))
  }
  const search = params.toString()
  return search ? `${path}?${search}` : path
}

export const segment = encodeURIComponent

function errorResponse(status: number, payload: unknown, requestId: string): ErrorResponse {
  const item = typeof payload === 'object' && payload !== null ? payload as Partial<ErrorResponse> : null
  if (item && typeof item.code === 'string' && typeof item.message === 'string') {
    return { code: item.code, message: item.message, retryable: item.retryable === true, request_id: item.request_id || requestId, details: item.details }
  }
  if (status === 401) return { code: 'UNAUTHENTICATED', message: '请重新登录。', retryable: false, request_id: requestId }
  if (status === 404) return { code: 'RESOURCE_NOT_FOUND', message: '找不到该资源。', retryable: false, request_id: requestId }
  const unavailable = status === 0 || status >= 500
  return {
    code: unavailable ? 'SERVICE_UNAVAILABLE' : 'REQUEST_FAILED',
    message: unavailable ? '暂时无法连接服务，请稍后重试。' : `请求失败（HTTP ${status}）。`,
    retryable: unavailable,
    request_id: requestId,
  }
}

export async function request<T>(path: ApiPath, options: RequestOptions = {}): Promise<T> {
  const { method = 'GET', query, body, key, signal } = options
  const headers = new Headers({ Accept: 'application/json' })
  if (body !== undefined) headers.set('Content-Type', 'application/json')
  if (key) headers.set('Idempotency-Key', key)
  const token = csrfToken
  if (method !== 'GET' && path !== '/api/auth/login' && token) headers.set('X-CSRF-Token', token)

  let response: Response
  try {
    const url = withQuery(path, query)
    const init: RequestInit = {
      method, headers, signal, credentials: 'same-origin',
      body: body === undefined ? undefined : JSON.stringify(body),
    }
    response = loadDemo ? await (await loadDemo()).demoRequest(url, init) : await fetch(url, init)
  } catch (error) {
    if (signal?.aborted) throw error
    throw new ApiError(0, errorResponse(0, null, ''))
  }

  if (response.status === 204) return undefined as T
  const requestId = response.headers.get('X-Request-ID') ?? ''
  const isJson = response.headers.get('Content-Type')?.includes('json')
  const payload = isJson ? await response.json().catch(() => undefined) : undefined
  if (!response.ok || payload === undefined) {
    const status = response.ok ? 502 : response.status
    const error = new ApiError(status, errorResponse(status, payload, requestId))
    if (status === 401 && token === csrfToken && path !== '/api/auth/login' && path !== '/api/auth/me') {
      sessionEvents.dispatchEvent(new Event('expired'))
    }
    if (error.code === 'CSRF_INVALID' && path !== '/api/auth/login') {
      sessionEvents.dispatchEvent(new Event('csrf'))
    }
    throw error
  }
  return payload as T
}

export function operationId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6] & 15) | 64
  bytes[8] = (bytes[8] & 63) | 128
  const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}
