import { createContext, type ReactNode, useContext, useEffect, useState } from 'react'
import { themeStorageKey } from '../../runtime/theme-script'

type Theme = 'light' | 'dark' | 'system'

function isTheme(value: unknown): value is Theme {
  return value === 'light' || value === 'dark' || value === 'system'
}

function readTheme(): Theme {
  try {
    const value = localStorage.getItem(themeStorageKey)

    return isTheme(value) ? value : 'system'
  } catch {
    // Appearance still works when the browser denies persistent storage.
    return 'system'
  }
}

function applyTheme(theme: Theme, systemDark: boolean) {
  document.documentElement.classList.toggle(
    'dark',
    theme === 'dark' || (theme === 'system' && systemDark),
  )
}

const ThemeContext = createContext<{
  theme: Theme
  setTheme: (theme: Theme) => void
} | null>(null)

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setTheme] = useState<Theme | null>(null)

  useEffect(() => {
    setTheme(readTheme())
  }, [])

  useEffect(() => {
    if (theme === null) {
      return
    }

    const media = window.matchMedia('(prefers-color-scheme: dark)')
    const update = () => applyTheme(theme, media.matches)
    const sync = (event: StorageEvent) => {
      if (event.key === themeStorageKey || event.key === null) {
        setTheme(readTheme())
      }
    }

    update()
    media.addEventListener('change', update)
    window.addEventListener('storage', sync)

    return () => {
      media.removeEventListener('change', update)
      window.removeEventListener('storage', sync)
    }
  }, [theme])

  function changeTheme(value: Theme) {
    setTheme(value)
    applyTheme(value, window.matchMedia('(prefers-color-scheme: dark)').matches)
    try {
      localStorage.setItem(themeStorageKey, value)
    } catch {
      // Retain the in-memory preference when storage is unavailable.
    }
  }

  return (
    <ThemeContext value={{ theme: theme ?? 'system', setTheme: changeTheme }}>
      {children}
    </ThemeContext>
  )
}

export function useTheme() {
  const context = useContext(ThemeContext)

  if (!context) {
    throw new Error('useTheme requires ThemeProvider')
  }

  return context
}
