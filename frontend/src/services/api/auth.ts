import type { SessionResponse } from '../../types/api'
import { request } from './client'

export const authApi = {
  login: (username: string, password: string) =>
    request<SessionResponse>('/api/auth/login', { method: 'POST', body: { username, password } }),
  logout: () => request<void>('/api/auth/logout', { method: 'POST' }),
  me: (signal?: AbortSignal) => request<SessionResponse>('/api/auth/me', { signal }),
}
