import { createContext, useContext, useMemo, useState, type ReactNode } from 'react'
import { findDemoUser, findDemoUserById } from '@/data/users'
import { readStorage, removeStorage, storageKeys, writeStorage } from '@/lib/storage'
import type { SessionUser } from '@/types/domain'

type AuthContextValue = {
  user: SessionUser | null
  login: (email: string, password: string) => boolean
  logout: () => void
}

const AuthContext = createContext<AuthContextValue | null>(null)

function toSession(id: string): SessionUser | null {
  const found = findDemoUserById(id)
  if (!found) return null
  return {
    id: found.id,
    name: found.name,
    email: found.email,
    role: found.role,
    shopIds: found.shopIds,
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<SessionUser | null>(() => {
    const id = readStorage(storageKeys.session)
    return id ? toSession(id) : null
  })

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      login(email, password) {
        const found = findDemoUser(email, password)
        if (!found) return false
        const session = toSession(found.id)
        if (!session) return false
        setUser(session)
        writeStorage(storageKeys.session, session.id)
        return true
      },
      logout() {
        setUser(null)
        removeStorage(storageKeys.session)
      },
    }),
    [user],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth() {
  const value = useContext(AuthContext)
  if (!value) throw new Error('useAuth must be used inside AuthProvider')
  return value
}
