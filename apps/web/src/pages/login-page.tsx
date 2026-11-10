import { Eye, EyeOff, Loader2 } from 'lucide-react'
import { useState, type FormEvent, type ReactNode } from 'react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { isEmail } from '@/lib/format'
import { useAuth } from '@/context/auth-context'
import { ThemeToggle } from '@/components/layout/theme-toggle'
import { BrandMark } from '@/components/layout/sidebar'
import { Field, TextField } from '@/components/shared/common'
import { Input } from '@/components/ui/input'
import { AuthError } from '@/services/auth-service'
import { AuthLoadingScreen } from '@/components/auth/auth-loading-screen'

export function LoginPage() {
  const { user, loading: restoring, restoreError, retryRestore, login } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [pending, setPending] = useState(false)
  const [errors, setErrors] = useState<{ email?: string; password?: string; form?: string }>({})

  if (restoring) return <AuthLoadingScreen />
  if (user) return <Navigate to="/" replace />

  if (restoreError) {
    return (
      <AuthShell title="We couldn’t restore your session" subtitle="SmartDukaan could not connect to your account right now.">
        <div className="grid gap-4">
          <p role="alert" className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm">{restoreError}</p>
          <Button type="button" onClick={() => void retryRestore()}>Try again</Button>
        </div>
      </AuthShell>
    )
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const next: typeof errors = {}
    if (!email.trim()) next.email = 'This field is required.'
    else if (!isEmail(email)) next.email = 'Please enter a valid email address.'
    if (!password) next.password = 'This field is required.'
    setErrors(next)
    if (Object.keys(next).length > 0) return

    setPending(true)
    try {
      await login(email.trim(), password)
      const state = location.state as { from?: { pathname?: string } } | null
      const from = state?.from?.pathname ?? '/'
      navigate(from, { replace: true })
    } catch (error) {
      const next: typeof errors = { form: error instanceof Error ? error.message : 'Unable to sign in.' }
      if (error instanceof AuthError) {
        for (const message of error.validationMessages) {
          const field = ['email', 'password'].find((name) => message.toLowerCase().includes(name))
          if (field === 'email' || field === 'password') next[field] = message
        }
        if (Object.keys(next).some((key) => key !== 'form')) next.form = 'Please correct the highlighted fields and try again.'
      }
      setErrors(next)
    } finally {
      setPending(false)
    }
  }

  return (
    <AuthShell title="Welcome back" subtitle="Sign in to manage your shop with clarity.">
      <form className="grid gap-4" onSubmit={onSubmit} noValidate>
        {errors.form ? <p role="alert" className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm">{errors.form}</p> : null}
        <TextField id="email" label="Email address" type="email" autoComplete="username" value={email} onChange={(event) => setEmail(event.target.value)} error={errors.email} />
        <Field label="Password" htmlFor="password" error={errors.password}>
          <div className="relative">
            <Input id="password" type={showPassword ? 'text' : 'password'} autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} aria-invalid={errors.password ? true : undefined} className="pr-11" />
            <button type="button" className="absolute inset-y-0 right-0 rounded-md px-3 text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none" aria-label={showPassword ? 'Hide password' : 'Show password'} onClick={() => setShowPassword((value) => !value)}>
              {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
            </button>
          </div>
        </Field>
        <Button type="submit" disabled={pending} aria-busy={pending}>{pending ? <Loader2 className="animate-spin" /> : null}{pending ? 'Signing in…' : 'Sign in'}</Button>
      </form>
      <p className="mt-6 text-center text-sm text-muted-foreground">New to SmartDukaan? <Link className="font-semibold text-accent-strong hover:underline" to="/register">Create an account</Link></p>
    </AuthShell>
  )
}

export function AuthShell({ title, subtitle, children }: { title: string; subtitle: string; children: ReactNode }) {
  return (
    <div className="relative flex min-h-svh items-center justify-center overflow-hidden bg-background px-4 py-10">
      <div className="pointer-events-none absolute -top-40 -left-40 size-96 rounded-full bg-primary/15 blur-3xl" />
      <div className="absolute top-4 right-4"><ThemeToggle /></div>
      <div className="auth-page-enter relative w-full max-w-[28rem] rounded-card border border-border bg-card p-6 shadow-overlay sm:p-9">
        <div className="mb-8 flex items-center gap-3"><BrandMark className="size-11 text-sm" /><div><p className="text-sm font-bold text-accent-strong">SmartDukaan</p><h1 className="text-2xl font-extrabold tracking-[-0.03em]">{title}</h1></div></div>
        <p className="mb-6 text-sm leading-6 text-muted-foreground">{subtitle}</p>
        {children}
      </div>
    </div>
  )
}
