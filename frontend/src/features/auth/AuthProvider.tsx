import { createContext, type ReactNode, useCallback, useContext, useEffect, useRef, useState } from 'react'
import { authApi } from '../../services/api/auth'
import { ApiError, sessionEvents, setCsrfToken } from '../../services/api/client'
import type { SessionResponse } from '../../types/api'

interface AuthState {
  session: SessionResponse | null
  checking: boolean
  login: (username: string, password: string) => Promise<SessionResponse>
  logout: () => Promise<void>
}

const AuthContext = createContext<AuthState | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<SessionResponse | null>(null)
  const [checking, setChecking] = useState(true)
  const tokenRequest = useRef(0)

  const update = useCallback((value: SessionResponse | null) => {
    setCsrfToken(value?.csrf_token ?? null)
    setSession(value)
  }, [])

  const refresh = useCallback(async (signal?: AbortSignal) => {
    const request = ++tokenRequest.current
    try {
      const result = await authApi.me(signal)
      if (request === tokenRequest.current && !signal?.aborted) update(result)
    } catch (error) {
      if (request === tokenRequest.current && !signal?.aborted && error instanceof ApiError && error.status === 401) update(null)
    } finally {
      if (request === tokenRequest.current && !signal?.aborted) setChecking(false)
    }
  }, [update])

  useEffect(() => {
    const controller = new AbortController()
    void refresh(controller.signal)
    const expired = () => { tokenRequest.current++; update(null); setChecking(false) }
    const csrf = () => { void refresh() }
    sessionEvents.addEventListener('expired', expired)
    sessionEvents.addEventListener('csrf', csrf)
    return () => {
      controller.abort()
      sessionEvents.removeEventListener('expired', expired)
      sessionEvents.removeEventListener('csrf', csrf)
    }
  }, [refresh, update])

  const login = async (username: string, password: string) => {
    const result = await authApi.login(username, password)
    tokenRequest.current++
    update(result)
    setChecking(false)
    return result
  }

  const logout = async () => {
    try {
      await authApi.logout()
    } catch (error) {
      if (!(error instanceof ApiError && error.status === 401)) throw error
    }
    tokenRequest.current++
    update(null)
  }

  return <AuthContext.Provider value={{ session, checking, login, logout }}>{children}</AuthContext.Provider>
}

export function useAuth() {
  const state = useContext(AuthContext)
  if (!state) throw new Error('AuthProvider is required.')
  return state
}
