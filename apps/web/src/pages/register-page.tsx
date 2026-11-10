import { Eye, EyeOff, Loader2 } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { Link, Navigate, useNavigate } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { isEmail, parsePhone } from '@/lib/format'
import { useAuth } from '@/context/auth-context'
import { AuthShell } from '@/pages/login-page'
import { Field, TextField } from '@/components/shared/common'
import { Input } from '@/components/ui/input'
import { AuthError } from '@/services/auth-service'
import { AuthLoadingScreen } from '@/components/auth/auth-loading-screen'

export function RegisterPage() {
  const { user, loading: restoring, restoreError, retryRestore, register } = useAuth()
  const navigate = useNavigate()
  const [values, setValues] = useState({ fullName: '', email: '', phone: '', password: '', shopName: '' })
  const [showPassword, setShowPassword] = useState(false)
  const [pending, setPending] = useState(false)
  const [formError, setFormError] = useState('')
  const [fieldError, setFieldError] = useState<Record<string, string>>({})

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

  function update(name: keyof typeof values, value: string) {
    setValues((current) => ({ ...current, [name]: value }))
    setFieldError((current) => ({ ...current, [name]: '' }))
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const next: Record<string, string> = {}
    if (!values.fullName.trim()) next.fullName = 'This field is required.'
    else if (values.fullName.trim().length < 2) next.fullName = 'Please enter at least 2 characters.'
    if (!values.email.trim()) next.email = 'This field is required.'
    else if (!isEmail(values.email)) next.email = 'Please enter a valid email address.'
    if (!values.password) next.password = 'This field is required.'
    else if (values.password.length < 8) next.password = 'Use at least 8 characters.'
    if (values.phone.trim() && !parsePhone(values.phone)) next.phone = 'Please enter a valid phone number.'
    if (!values.shopName.trim()) next.shopName = 'This field is required.'
    else if (values.shopName.trim().length < 2) next.shopName = 'Please enter at least 2 characters.'
    setFieldError(next)
    setFormError('')
    if (Object.keys(next).length > 0) return
    setPending(true)
    try {
      await register({ ...values, fullName: values.fullName.trim(), email: values.email.trim(), shopName: values.shopName.trim(), phone: values.phone.trim() || undefined })
      navigate('/', { replace: true })
    } catch (error) {
      if (error instanceof AuthError && error.validationMessages.length > 0) {
        const next = { ...fieldError }
        for (const message of error.validationMessages) {
          const field = ['fullName', 'email', 'password', 'shopName', 'phone'].find((name) => message.toLowerCase().includes(name.toLowerCase()))
          if (field) next[field] = message
        }
        setFieldError(next)
        setFormError('Please correct the highlighted fields and try again.')
      } else {
        setFormError(error instanceof Error ? error.message : 'Unable to create your account.')
      }
    } finally {
      setPending(false)
    }
  }

  return (
    <AuthShell title="Create your account" subtitle="Set up your account and first shop in a few steps.">
      <form className="grid gap-4" onSubmit={onSubmit} noValidate>
        {formError ? <p role="alert" className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm">{formError}</p> : null}
        <TextField id="fullName" label="Full name" autoComplete="name" value={values.fullName} onChange={(event) => update('fullName', event.target.value)} error={fieldError.fullName} />
        <TextField id="email" label="Email address" type="email" autoComplete="email" value={values.email} onChange={(event) => update('email', event.target.value)} error={fieldError.email} />
        <TextField id="phone" label="Phone (optional)" type="tel" autoComplete="tel" value={values.phone} onChange={(event) => update('phone', event.target.value)} error={fieldError.phone} />
        <TextField id="shopName" label="Shop name" autoComplete="organization" value={values.shopName} onChange={(event) => update('shopName', event.target.value)} error={fieldError.shopName} />
        <Field label="Password" htmlFor="password" error={fieldError.password} hint="At least 8 characters.">
          <div className="relative">
            <Input id="password" type={showPassword ? 'text' : 'password'} autoComplete="new-password" value={values.password} onChange={(event) => update('password', event.target.value)} aria-invalid={fieldError.password ? true : undefined} className="pr-11" />
            <button type="button" className="absolute inset-y-0 right-0 rounded-md px-3 text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none" aria-label={showPassword ? 'Hide password' : 'Show password'} onClick={() => setShowPassword((value) => !value)}>{showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}</button>
          </div>
        </Field>
        <Button type="submit" disabled={pending} aria-busy={pending}>{pending ? <Loader2 className="animate-spin" /> : null}{pending ? 'Creating account…' : 'Create account'}</Button>
      </form>
      <p className="mt-6 text-center text-sm text-muted-foreground">Already have an account? <Link className="font-semibold text-accent-strong hover:underline" to="/login">Sign in</Link></p>
    </AuthShell>
  )
}
