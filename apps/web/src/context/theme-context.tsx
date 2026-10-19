import { createContext, useContext, useMemo, useState, type ReactNode } from 'react'
import { readStorage, storageKeys, writeStorage } from '@/lib/storage'

type Theme = 'dark' | 'light'

type ThemeContextValue = {
  theme: Theme
  setTheme: (theme: Theme) => void
}

const ThemeContext = createContext<ThemeContextValue | null>(null)

function currentTheme(): Theme {
  if (typeof document === 'undefined') return 'dark'
  return document.documentElement.classList.contains('light') ? 'light' : 'dark'
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<Theme>(currentTheme)

  const value = useMemo<ThemeContextValue>(
    () => ({
      theme,
      setTheme(next) {
        setThemeState(next)
        document.documentElement.classList.remove('dark', 'light')
        document.documentElement.classList.add(next)
        writeStorage(storageKeys.theme, next)
      },
    }),
    [theme],
  )

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
}

export function useTheme() {
  const value = useContext(ThemeContext)
  if (!value) throw new Error('useTheme must be used inside ThemeProvider')
  return value
}

export function storedTheme(): Theme {
  const saved = readStorage(storageKeys.theme)
  return saved === 'light' ? 'light' : 'dark'
}
