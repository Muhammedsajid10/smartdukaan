import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { AuthError, login as loginRequest, logout as logoutRequest, register as registerRequest, restoreSession, type RegisterRequest } from '@/services/auth-service'
import type { AuthUser, SessionUser, UserShop } from '@/types/domain'

type AuthContextValue = {
  user: SessionUser | null
  loading: boolean
  error: string | null
  login: (email: string, password: string) => Promise<void>
  register: (input: RegisterRequest) => Promise<void>
  logout: () => Promise<void>
  clearError: () => void
}

const AuthContext = createContext<AuthContextValue | null>(null)

function toSession(user: AuthUser, shops: UserShop[]): SessionUser {
  return {
    id: user._id,
    name: user.fullName,
    email: user.email,
    role: shops[0]?.role ?? 'staff',
    shopIds: shops.slice(0, 2).map((_, index) => (index === 0 ? 'main' : 'beach')),
    shops,
  }
}

function messageFor(error: unknown) {
  if (error instanceof AuthError) return error.message
  return 'Something went wrong. Please try again.'
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<SessionUser | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    restoreSession()
      .then((session) => {
        if (active && session) setUser(toSession(session.user, session.shops))
      })
      .catch((reason: unknown) => {
        if (active) setError(messageFor(reason))
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [])

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      loading,
      error,
      async login(email, password) {
        setError(null)
        try {
          const session = await loginRequest({ email, password })
          setUser(toSession(session.user, session.shops))
        } catch (reason: unknown) {
          const message = messageFor(reason)
          setError(message)
          throw new Error(message)
        }
      },
      async register(input) {
        setError(null)
        try {
          const session = await registerRequest(input)
          setUser(toSession(session.user, session.shops))
        } catch (reason: unknown) {
          const message = messageFor(reason)
          setError(message)
          throw new Error(message)
        }
      },
      async logout() {
        await logoutRequest()
        setUser(null)
        setError(null)
      },
      clearError() {
        setError(null)
      },
    }),
    [error, loading, user],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth() {
  const value = useContext(AuthContext)
  if (!value) throw new Error('useAuth must be used inside AuthProvider')
  return value
}
