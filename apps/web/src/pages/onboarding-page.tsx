import { useLayoutEffect, useRef, useState } from 'react'
import { Navigate } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { ErrorState, LoadingBlock, PageHeader, TextField } from '@/components/shared/common'
import { useAuth } from '@/context/auth-context'
import { useShopManagement } from '@/context/shop-context'
import { isEmail, parsePhone } from '@/lib/format'
import { demoError, success } from '@/lib/toast'
import { shopErrorMessage } from '@/services/shop-service'

/**
 * First-shop onboarding for verified zero-membership accounts (DEF-2).
 *
 * Eligibility semantics: the signed-in account must have a *verified* list of
 * zero active memberships. "Active" is authoritative from the backend —
 * suspended/removed memberships do not count (the shop list only returns
 * active memberships), so an account whose memberships are all suspended or
 * removed is treated the same as a brand-new account with none. Loading,
 * failed verification, and pending-created-shop states are never eligible:
 * they render a spinner or a retry state instead of the creation form.
 *
 * This page grants no role. It reuses the shop provider's createShop
 * operation, which creates a real shop + owner membership server-side and
 * then verifies it through the normal membership refresh. The authenticated
 * session (and therefore the derived role) is refreshed via /auth/me only
 * after that verification succeeds — Settings access afterwards comes from
 * the genuine backend-confirmed owner membership, never a frontend override.
 */
export function OnboardingPage() {
  const { user, loading: authLoading, sessionKey, isSessionKeyCurrent, retryRestore } = useAuth()
  const {
    membershipValid,
    isMembershipCurrent,
    shops,
    loading: shopLoading,
    error: shopError,
    refresh,
    createShop,
  } = useShopManagement()
  const [form, setForm] = useState({ name: '', phone: '', email: '', address: '' })
  const [fieldErrors, setFieldErrors] = useState<{ name?: string; phone?: string; email?: string }>({})
  const [formError, setFormError] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [retrying, setRetrying] = useState(false)
  const [createdShopId, setCreatedShopId] = useState<string | null>(null)

  const mountedRef = useRef(true)
  const submittingRef = useRef(false)
  const retryingRef = useRef(false)
  const operationSeqRef = useRef(0)
  const createdShopIdRef = useRef<string | null>(null)

  useLayoutEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  // Capture the session identity at submit time so continuations after any
  // await can be discarded if the user logged out or switched accounts.
  function beginOperation() {
    operationSeqRef.current += 1
    return { seq: operationSeqRef.current, sessionKey, accountId: user?.id ?? null }
  }

  function isOperationAlive(operation: { seq: number; sessionKey: number; accountId: string | null }) {
    return mountedRef.current
      && operationSeqRef.current === operation.seq
      && isSessionKeyCurrent(operation.sessionKey)
  }

  async function refreshSessionAfterVerifiedCreation(operation: { seq: number; sessionKey: number; accountId: string | null }) {
    if (!isOperationAlive(operation)) return
    if (!isMembershipCurrent()) return
    success('Shop created successfully.')
    // Refresh /auth/me so the derived session role reflects the real new
    // owner membership. This bumps the session key; the shop provider
    // remounts, re-lists memberships, and this page then redirects away
    // via the shops.length > 0 branch below.
    await retryRestore()
  }

  async function submitCreate() {
    // Synchronous lock: two rapid submits cannot both pass before render.
    if (submittingRef.current || !isMembershipCurrent()) return
    const email = form.email.trim()
    const phone = form.phone.trim()
    const errors: typeof fieldErrors = {}
    if (!form.name.trim()) errors.name = 'This field is required.'
    if (phone && !parsePhone(phone)) errors.phone = 'Please enter a valid phone number.'
    if (email && !isEmail(email)) errors.email = 'Please enter a valid email address.'
    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors)
      setFormError('')
      demoError(Object.keys(errors).length > 1 ? 'Please correct the highlighted fields.' : Object.values(errors)[0])
      return
    }
    setFieldErrors({})
    const operation = beginOperation()
    submittingRef.current = true
    setSubmitting(true)
    try {
      const created = await createShop({
        name: form.name.trim(),
        phone: phone || undefined,
        email: email || undefined,
        address: form.address.trim() || undefined,
        currency: 'INR',
        timezone: 'Asia/Kolkata',
      })
      // Preserve the created shop identity even if verification failed, so
      // recovery can retry membership confirmation without a second POST.
      createdShopIdRef.current = created._id
      if (mountedRef.current) setCreatedShopId(created._id)
      if (!isOperationAlive(operation)) return
      if (isMembershipCurrent()) {
        setForm({ name: '', phone: '', email: '', address: '' })
        setFormError('')
        await refreshSessionAfterVerifiedCreation(operation)
      }
      // Otherwise membershipValid is false with a shop error recorded: the
      // recovery branch below renders Retry (refresh only, never re-POSTs).
    } catch (reason) {
      if (!isOperationAlive(operation) || !isMembershipCurrent()) return
      const message = shopErrorMessage(reason)
      setFormError(message)
      demoError(message)
    } finally {
      submittingRef.current = false
      if (mountedRef.current) setSubmitting(false)
    }
  }

  async function retryVerification() {
    if (retryingRef.current || !createdShopIdRef.current) return
    const operation = beginOperation()
    retryingRef.current = true
    setRetrying(true)
    try {
      // refresh() re-runs membership verification against the provider's
      // pending-created-shop recovery; it never repeats POST /shops.
      await refresh()
      if (!isOperationAlive(operation)) return
      await refreshSessionAfterVerifiedCreation(operation)
    } finally {
      retryingRef.current = false
      if (mountedRef.current) setRetrying(false)
    }
  }

  if (authLoading || shopLoading) {
    return (
      <>
        <PageHeader title="Create your first shop" description="Set up your shop to get started with SmartDukaan." />
        <LoadingBlock label="Verifying shop access" />
      </>
    )
  }

  if (!user) return <Navigate to="/login" replace />

  if (!membershipValid) {
    return (
      <>
        <PageHeader title="Create your first shop" description="Set up your shop to get started with SmartDukaan." />
        {createdShopId ? (
          <>
            <ErrorState
              title="Shop created — verification needed"
              body="Your shop was created, but it could not be confirmed in your memberships yet. Retry verification to finish setting it up; you will not be charged with a duplicate shop."
            />
            <Button type="button" variant="outline" className="w-fit" disabled={retrying} onClick={() => void retryVerification()}>
              {retrying ? 'Verifying…' : 'Retry verification'}
            </Button>
          </>
        ) : (
          <>
            <ErrorState title="Could not verify shop access" body={shopError ?? 'Shop membership could not be confirmed. Retry before creating your first shop.'} />
            <Button type="button" variant="outline" className="w-fit" disabled={retrying} onClick={() => void refresh()}>
              Retry shop access
            </Button>
          </>
        )}
      </>
    )
  }

  if (shops.length > 0) {
    // Existing members never use the first-shop flow.
    return <Navigate to="/" replace />
  }

  return (
    <>
      <PageHeader title="Create your first shop" description="Set up your shop to get started with SmartDukaan." />
      {shopError ? <p role="alert" className="text-sm text-destructive">{shopError}</p> : null}
      <Card className="max-w-xl">
        <CardHeader>
          <CardTitle>Shop details</CardTitle>
          <CardDescription>Your account has no shop memberships yet. Create your first shop to continue.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3">
          {formError ? <p role="alert" className="text-sm text-destructive">{formError}</p> : null}
          <TextField id="onboarding-shop-name" label="Shop name" value={form.name} error={fieldErrors.name} onChange={(event) => { const name = event.target.value; setForm({ ...form, name }); if (name.trim()) setFieldErrors((current) => ({ ...current, name: undefined })) }} />
          <TextField id="onboarding-shop-phone" label="Phone" value={form.phone} error={fieldErrors.phone} onChange={(event) => { const phone = event.target.value; setForm({ ...form, phone }); if (!phone.trim() || parsePhone(phone)) setFieldErrors((current) => ({ ...current, phone: undefined })) }} />
          <TextField id="onboarding-shop-email" label="Email" type="email" value={form.email} error={fieldErrors.email} onChange={(event) => { const email = event.target.value; setForm({ ...form, email }); if (!email.trim() || isEmail(email)) setFieldErrors((current) => ({ ...current, email: undefined })) }} />
          <TextField id="onboarding-shop-address" label="Address" value={form.address} onChange={(event) => setForm({ ...form, address: event.target.value })} />
          <Button type="button" className="w-fit" disabled={submitting} onClick={() => void submitCreate()}>
            {submitting ? 'Creating shop…' : 'Create shop'}
          </Button>
        </CardContent>
      </Card>
    </>
  )
}
