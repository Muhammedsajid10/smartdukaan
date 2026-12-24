import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { AuthError, login as loginRequest, logout as logoutRequest, register as registerRequest, restoreSession, subscribeToSessionExpiry, type RegisterRequest } from '@/services/auth-service'
import type { AuthUser, SessionUser, UserShop } from '@/types/domain'

type AuthContextValue = {
  user: SessionUser | null
  loading: boolean
  error: string | null
  restoreError: string | null
  sessionKey: number
  isSessionKeyCurrent: (sessionKey: number) => boolean
  login: (email: string, password: string) => Promise<void>
  register: (input: RegisterRequest) => Promise<void>
  logout: () => Promise<void>
  clearError: () => void
  retryRestore: () => Promise<void>
}

const AuthContext = createContext<AuthContextValue | null>(null)

function toSession(user: AuthUser, shops: UserShop[]): SessionUser {
  return {
    id: user._id,
    name: user.fullName,
    email: user.email,
    role: shops[0]?.role ?? 'staff',
    shopIds: shops.map(({ shop }) => shop._id),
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
  const [restoreError, setRestoreError] = useState<string | null>(null)
  const [sessionKey, setSessionKey] = useState(0)
  const sessionKeyRef = useRef(0)
  const userRef = useRef<SessionUser | null>(null)
  const uiGeneration = useRef(0)
  const isSessionKeyCurrent = useCallback((candidate: number) => sessionKeyRef.current === candidate, [])

  function applyUser(next: SessionUser | null) {
    userRef.current = next
    setUser(next)
    const nextSessionKey = sessionKeyRef.current + 1
    sessionKeyRef.current = nextSessionKey
    setSessionKey(nextSessionKey)
  }

  async function loadSession() {
    const generation = ++uiGeneration.current
    setLoading(true)
    setRestoreError(null)
    try {
      const session = await restoreSession()
      if (generation === uiGeneration.current) {
        applyUser(session ? toSession(session.user, session.shops) : null)
      }
    } catch (reason: unknown) {
      if (generation === uiGeneration.current) setRestoreError(messageFor(reason))
    } finally {
      if (generation === uiGeneration.current) setLoading(false)
    }
  }

  useEffect(() => {
    let active = true
    const generation = ++uiGeneration.current
    restoreSession()
      .then((session) => {
        if (active && generation === uiGeneration.current) {
          applyUser(session ? toSession(session.user, session.shops) : null)
        }
      })
      .catch((reason: unknown) => {
        if (active && generation === uiGeneration.current) setRestoreError(messageFor(reason))
      })
      .finally(() => {
        if (active && generation === uiGeneration.current) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [])

  useEffect(() => subscribeToSessionExpiry(() => {
    if (!userRef.current) return
    uiGeneration.current += 1
    applyUser(null)
    setLoading(false)
    setRestoreError(null)
  }), [])

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      loading,
      error,
      restoreError,
      sessionKey,
      isSessionKeyCurrent,
      async login(email, password) {
        setError(null)
        const generation = ++uiGeneration.current
        try {
          const session = await loginRequest({ email, password })
          if (generation !== uiGeneration.current) throw new Error('Sign-in was superseded. Please try again.')
          applyUser(toSession(session.user, session.shops))
        } catch (reason: unknown) {
          const message = messageFor(reason)
          if (generation === uiGeneration.current) setError(message)
          throw reason instanceof Error ? reason : new Error(message)
        }
      },
      async register(input) {
        setError(null)
        const generation = ++uiGeneration.current
        try {
          const session = await registerRequest(input)
          if (generation !== uiGeneration.current) throw new Error('Registration was superseded. Please try again.')
          applyUser(toSession(session.user, session.shops))
        } catch (reason: unknown) {
          const message = messageFor(reason)
          if (generation === uiGeneration.current) setError(message)
          throw reason instanceof Error ? reason : new Error(message)
        }
      },
      async logout() {
        uiGeneration.current += 1
        setError(null)
        applyUser(null)
        setLoading(false)
        try {
          await logoutRequest()
        } catch {
          // Local sign-out has already cleared protected UI and credentials.
        }
      },
      clearError() {
        setError(null)
      },
      retryRestore: loadSession,
    }),
    [error, isSessionKeyCurrent, loading, restoreError, sessionKey, user],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth() {
  const value = useContext(AuthContext)
  if (!value) throw new Error('useAuth must be used inside AuthProvider')
  return value
}
