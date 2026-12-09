import { useQueryClient } from '@tanstack/react-query'
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react'

import {
  api,
  clearTokens,
  getAccessToken,
  getRefreshToken,
  onUnauthorized,
  setTokens,
} from '../lib/api'
import type { AuthTokensResponse, User } from '../types/api'

interface RegisterPayload {
  username: string
  email: string
  password: string
  first_name?: string
  last_name?: string
  job_title?: string
}

interface AuthContextValue {
  user: User | null
  loading: boolean
  isAuthenticated: boolean
  login: (username: string, password: string) => Promise<void>
  register: (payload: RegisterPayload) => Promise<void>
  logout: () => Promise<void>
  refreshUser: () => Promise<void>
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined)

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient()
  const [user, setUser] = useState<User | null>(null)
  const [loading, setLoading] = useState<boolean>(() => Boolean(getAccessToken()))

  const refreshUser = useCallback(async () => {
    if (!getAccessToken()) {
      setUser(null)
      setLoading(false)
      return
    }
    try {
      const me = await api.get<User>('/auth/me/')
      setUser(me)
    } catch {
      clearTokens()
      setUser(null)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    refreshUser()
    return onUnauthorized(() => {
      setUser(null)
      setLoading(false)
      queryClient.clear()
    })
  }, [refreshUser, queryClient])

  const login = async (username: string, password: string) => {
    const data = await api.post<AuthTokensResponse>(
      '/auth/login/',
      { username, password },
      { skipAuth: true },
    )
    setTokens(data.access, data.refresh)
    if (data.user) {
      setUser(data.user)
      setLoading(false)
    } else {
      await refreshUser()
    }
  }

  const register = async (payload: RegisterPayload) => {
    await api.post('/auth/register/', payload, { skipAuth: true })
    await login(payload.username, payload.password)
  }

  const logout = async () => {
    const refresh = getRefreshToken()
    try {
      if (refresh && getAccessToken()) {
        await api.post('/auth/logout/', { refresh })
      }
    } catch {
      // Ignore logout network/blacklist errors when clearing local session
    } finally {
      clearTokens()
      setUser(null)
      queryClient.clear()
    }
  }

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        isAuthenticated: Boolean(user),
        login,
        register,
        logout,
        refreshUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used within AuthProvider')
  return ctx
}
