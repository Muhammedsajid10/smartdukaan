import { BrowserRouter } from 'react-router-dom'
import { Toaster } from '@/components/ui/sonner'
import { AuthProvider } from '@/context/auth-context'
import { ThemeProvider, useTheme } from '@/context/theme-context'
import { AppRoutes } from '@/routes/app-routes'

function ToastHost() {
  const { theme } = useTheme()
  return <Toaster theme={theme} />
}

export default function App() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <BrowserRouter>
          <AppRoutes />
        </BrowserRouter>
        <ToastHost />
      </AuthProvider>
    </ThemeProvider>
  )
}
