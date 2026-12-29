import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ThemeToggle } from '@/components/layout/theme-toggle'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { Switch } from '@/components/ui/switch'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { ErrorState, LoadingBlock, PageHeader, SelectField, StatusBadge, TextField } from '@/components/shared/common'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useTheme } from '@/context/theme-context'
import { useShopManagement } from '@/context/shop-context'
import { useDemoStore } from '@/context/demo-store'
import { useDemoAction } from '@/hooks/use-demo-action'
import { isEmail, parsePhone, parseQty } from '@/lib/format'
import { AuthError } from '@/services/auth-service'
import { memberErrorMessage, shopErrorMessage } from '@/services/shop-service'
import { demoError, demoSuccess, success } from '@/lib/toast'
import type { Role } from '@/types/domain'

const roles: { value: Role; label: string }[] = [
  { value: 'admin', label: 'Admin' },
  { value: 'manager', label: 'Manager' },
  { value: 'cashier', label: 'Cashier' },
  { value: 'staff', label: 'Staff' },
]

export function SettingsPage() {
  const { data, actions } = useDemoStore()
  const { theme } = useTheme()
  const { pending, run } = useDemoAction()
  const {
    activeShop,
    activeShopId,
    membershipValid,
    isMembershipCurrent,
    members,
    loading,
    membersLoading,
    error,
    membersError,
    refresh,
    updateShop,
    createShop,
    addMember,
    updateMember,
    removeMember,
  } = useShopManagement()
  const [profile, setProfile] = useState({ name: '', phone: '', email: '', address: '', currency: 'INR', timezone: 'Asia/Kolkata' })
  const [profileError, setProfileError] = useState('')
  const [profileFieldErrors, setProfileFieldErrors] = useState<{ name?: string; phone?: string; email?: string }>({})
  const [threshold, setThreshold] = useState(String(data.preferences.lowStockThreshold))
  const [memberEmail, setMemberEmail] = useState('')
  const [memberRole, setMemberRole] = useState<Role | ''>('')
  const [memberEmailError, setMemberEmailError] = useState('')
  const [memberRoleError, setMemberRoleError] = useState('')
  const [teamError, setTeamError] = useState('')
  const [createOpen, setCreateOpen] = useState(false)
  const [newShop, setNewShop] = useState({ name: '', phone: '', email: '', address: '' })
  const [createError, setCreateError] = useState('')
  const [createFieldErrors, setCreateFieldErrors] = useState<{ name?: string; phone?: string; email?: string }>({})
  const [submitting, setSubmitting] = useState(false)
  const [previousMembershipValid, setPreviousMembershipValid] = useState(membershipValid)
  const mountedRef = useRef(true)
  const operationSeqRef = useRef(0)
  const workspaceRef = useRef({ shopId: activeShopId })
  const activeOperationRef = useRef<{ id: number; workspace: { shopId: string | null } } | null>(null)

  useLayoutEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      activeOperationRef.current = null
    }
  }, [])

  useLayoutEffect(() => {
    if (workspaceRef.current.shopId === activeShopId) return
    workspaceRef.current = { shopId: activeShopId }
    setSubmitting(false)
  }, [activeShopId])

  function beginPageOperation() {
    const operation = { id: ++operationSeqRef.current, workspace: workspaceRef.current }
    activeOperationRef.current = operation
    return operation
  }

  function isOperationOwner(operation: { id: number }) {
    return mountedRef.current && activeOperationRef.current?.id === operation.id
  }

  function isOperationCurrent(operation: { id: number; workspace: { shopId: string | null } }) {
    return isOperationOwner(operation) && workspaceRef.current === operation.workspace
  }

  function finishOperation(operation: { id: number }) {
    if (!isOperationOwner(operation)) return
    activeOperationRef.current = null
    setSubmitting(false)
  }

  useEffect(() => {
    if (!activeShop) return
    setProfile({
      name: activeShop.name,
      phone: activeShop.phone ?? '',
      email: activeShop.email ?? '',
      address: activeShop.address ?? '',
      currency: activeShop.currency ?? 'INR',
      timezone: activeShop.timezone ?? 'Asia/Kolkata',
    })
    setProfileFieldErrors({})
  }, [activeShop])

  if (previousMembershipValid !== membershipValid) {
    setPreviousMembershipValid(membershipValid)
    if (!membershipValid) {
      setSubmitting(false)
      setCreateOpen(false)
      setCreateError('')
      setCreateFieldErrors({})
      setNewShop({ name: '', phone: '', email: '', address: '' })
      setProfileError('')
      setProfileFieldErrors({})
      setMemberEmail('')
      setMemberRole('')
      setMemberEmailError('')
      setMemberRoleError('')
      setTeamError('')
    }
  }

  async function saveProfile() {
    if (submitting || !isMembershipCurrent()) return
    const email = profile.email.trim()
    const phone = profile.phone.trim()
    const fieldErrors: typeof profileFieldErrors = {}
    if (!profile.name.trim()) fieldErrors.name = 'This field is required.'
    if (phone && !parsePhone(phone)) fieldErrors.phone = 'Please enter a valid phone number.'
    if (email && !isEmail(email)) fieldErrors.email = 'Please enter a valid email address.'
    if (Object.keys(fieldErrors).length > 0) {
      setProfileFieldErrors(fieldErrors)
      setProfileError('')
      demoError(Object.keys(fieldErrors).length > 1 ? 'Please correct the highlighted fields.' : Object.values(fieldErrors)[0])
      return
    }
    setProfileFieldErrors({})
    const operation = beginPageOperation()
    setSubmitting(true)
    try {
      const outcome = await updateShop({
        name: profile.name.trim(),
        phone: profile.phone.trim() || undefined,
        email: profile.email.trim() || undefined,
        address: profile.address.trim() || undefined,
        currency: profile.currency.trim().toUpperCase(),
        timezone: profile.timezone.trim(),
      })
      if (outcome.status === 'stale' || !isOperationCurrent(operation) || !isMembershipCurrent()) return
      setProfileError('')
      success('Shop updated successfully.')
    } catch (reason: unknown) {
      if (!isOperationCurrent(operation) || !isMembershipCurrent()) return
      if (reason instanceof AuthError && reason.validationMessages.some((message) => message.toLowerCase().includes('email'))) {
        const message = 'Please enter a valid email address.'
        setProfileFieldErrors({ email: message })
        setProfileError('')
        demoError(message)
        return
      }
      const message = shopErrorMessage(reason)
      setProfileError(message)
      demoError(message)
    } finally {
      finishOperation(operation)
    }
  }

  async function savePrefs() {
    const value = parseQty(threshold)
    if (value === null) {
      demoError('Enter a whole number for the low-stock threshold.')
      return
    }
    const outcome = await run(() => actions.updatePreferences({ lowStockThreshold: value }))
    if (!outcome) return
    if (!outcome.ok) {
      demoError(outcome.message)
      return
    }
    demoSuccess('Preferences updated')
  }

  async function addTeamMember() {
    if (submitting || !isMembershipCurrent()) return
    const email = memberEmail.trim().toLowerCase()
    const emailError = !email
      ? 'Please enter an email address.'
      : /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
        ? ''
        : 'Please enter a valid email address.'
    const roleError = memberRole ? '' : 'Please select a role.'
    setMemberEmailError(emailError)
    setMemberRoleError(roleError)
    setTeamError('')
    if (emailError || roleError) return
    const operation = beginPageOperation()
    setSubmitting(true)
    try {
      const outcome = await addMember({ email, role: memberRole as Role })
      if (outcome.status === 'stale' || !isOperationCurrent(operation) || !isMembershipCurrent()) return
      setMemberEmail('')
      setMemberEmailError('')
      setMemberRole('')
      setMemberRoleError('')
      success('Team member added')
    } catch (reason: unknown) {
      if (!isOperationCurrent(operation) || !isMembershipCurrent()) return
      let hasFieldError = false
      if (reason instanceof AuthError) {
        const emailMessage = reason.validationErrors.email?.[0]
        const roleMessage = reason.validationErrors.role?.[0]
        if (emailMessage) {
          setMemberEmailError('Please enter a valid email address.')
          hasFieldError = true
        }
        if (roleMessage) {
          setMemberRoleError('Please select a role.')
          hasFieldError = true
        }
      }
      const message = memberErrorMessage(reason)
      setTeamError(hasFieldError ? '' : message)
      if (!hasFieldError) demoError(message)
    } finally {
      finishOperation(operation)
    }
  }

  async function changeMember(memberId: string, role: Role) {
    if (!isMembershipCurrent()) return
    const workspace = workspaceRef.current
    try {
      const outcome = await updateMember(memberId, { role })
      if (outcome.status === 'stale' || !mountedRef.current || !isMembershipCurrent() || workspaceRef.current !== workspace) return
      success('Member role updated')
    } catch (reason: unknown) {
      if (mountedRef.current && isMembershipCurrent() && workspaceRef.current === workspace) demoError(shopErrorMessage(reason))
    }
  }

  async function deleteMember(memberId: string) {
    if (!isMembershipCurrent() || !window.confirm('Remove this member from the shop?')) return
    const workspace = workspaceRef.current
    try {
      const outcome = await removeMember(memberId)
      if (outcome.status === 'stale' || !mountedRef.current || !isMembershipCurrent() || workspaceRef.current !== workspace) return
      success('Member removed')
    } catch (reason: unknown) {
      if (mountedRef.current && isMembershipCurrent() && workspaceRef.current === workspace) demoError(shopErrorMessage(reason))
    }
  }

  async function submitCreateShop() {
    if (submitting || !isMembershipCurrent()) return
    const fieldErrors: typeof createFieldErrors = {}
    const email = newShop.email.trim()
    const phone = newShop.phone.trim()
    if (!newShop.name.trim()) fieldErrors.name = 'This field is required.'
    if (phone && !parsePhone(phone)) fieldErrors.phone = 'Please enter a valid phone number.'
    if (email && !isEmail(email)) fieldErrors.email = 'Please enter a valid email address.'
    if (Object.keys(fieldErrors).length > 0) {
      setCreateFieldErrors(fieldErrors)
      setCreateError('')
      demoError(Object.keys(fieldErrors).length > 1 ? 'Please correct the highlighted fields.' : Object.values(fieldErrors)[0])
      return
    }
    setCreateFieldErrors({})
    const operation = beginPageOperation()
    setSubmitting(true)
    try {
      const created = await createShop({
        name: newShop.name.trim(),
        phone: newShop.phone.trim() || undefined,
        email: newShop.email.trim() || undefined,
        address: newShop.address.trim() || undefined,
        currency: 'INR',
        timezone: 'Asia/Kolkata',
      })
      if (!isOperationOwner(operation)) return
      if (!isMembershipCurrent()) return
      if (!isOperationCurrent(operation) && workspaceRef.current.shopId !== created._id) return
      setNewShop({ name: '', phone: '', email: '', address: '' })
      setCreateError('')
      setCreateOpen(false)
      success('Shop created successfully.')
    } catch (reason: unknown) {
      if (!isOperationOwner(operation) || !isMembershipCurrent() || !isOperationCurrent(operation)) return
      if (reason instanceof AuthError && reason.validationMessages.some((message) => message.toLowerCase().includes('email'))) {
        const message = 'Please enter a valid email address.'
        setCreateFieldErrors({ email: message })
        setCreateError('')
        demoError(message)
        return
      }
      const message = shopErrorMessage(reason)
      setCreateError(message)
      demoError(message)
    } finally {
      finishOperation(operation)
    }
  }

  if (!membershipValid) {
    return (
      <>
        <PageHeader title="Settings" description="Shop profile, team access, and preferences." />
        {loading ? <LoadingBlock label="Verifying shop access" /> : (
          <>
            <ErrorState title="Could not verify shop access" body={error ?? 'Shop membership could not be confirmed. Retry before managing shop settings.'} />
            <Button type="button" variant="outline" className="w-fit" onClick={() => void refresh()}>Retry shop access</Button>
          </>
        )}
      </>
    )
  }

  return (
    <>
      <PageHeader title="Settings" description="Shop profile, team access, and preferences." />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">Changes to shop settings and team access are saved to SmartDukaan.</p>
        <Dialog open={createOpen} onOpenChange={setCreateOpen}>
          <DialogTrigger asChild><Button type="button">Create shop</Button></DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Create shop</DialogTitle>
              <DialogDescription>Add another shop to your SmartDukaan account.</DialogDescription>
            </DialogHeader>
            <div className="grid gap-3">
              {createError ? <p role="alert" className="text-sm text-destructive">{createError}</p> : null}
               <TextField id="new-shop-name" label="Shop name" value={newShop.name} error={createFieldErrors.name} onChange={(event) => { const name = event.target.value; setNewShop({ ...newShop, name }); if (name.trim()) setCreateFieldErrors((current) => ({ ...current, name: undefined })) }} />
               <TextField id="new-shop-phone" label="Phone" value={newShop.phone} error={createFieldErrors.phone} onChange={(event) => { const phone = event.target.value; setNewShop({ ...newShop, phone }); if (!phone.trim() || parsePhone(phone)) setCreateFieldErrors((current) => ({ ...current, phone: undefined })) }} />
               <TextField id="new-shop-email" label="Email" type="email" value={newShop.email} error={createFieldErrors.email} onChange={(event) => { const email = event.target.value; setNewShop({ ...newShop, email }); if (!email.trim() || isEmail(email)) setCreateFieldErrors((current) => ({ ...current, email: undefined })) }} />
              <TextField id="new-shop-address" label="Address" value={newShop.address} onChange={(event) => setNewShop({ ...newShop, address: event.target.value })} />
            </div>
            <DialogFooter><Button type="button" disabled={loading || submitting} onClick={() => void submitCreateShop()}>Create shop</Button></DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
      {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
      <Tabs defaultValue="shop">
        <TabsList>
          <TabsTrigger value="shop">Shop profile</TabsTrigger>
          <TabsTrigger value="team">Team</TabsTrigger>
          <TabsTrigger value="preferences">Preferences</TabsTrigger>
        </TabsList>
        <TabsContent value="shop">
          <Card>
            <CardHeader><CardTitle>{activeShop?.name ?? 'Shop profile'}</CardTitle></CardHeader>
            <CardContent className="grid gap-3">
              {profileError ? <p role="alert" className="text-sm text-destructive">{profileError}</p> : null}
              {loading ? <p className="text-sm text-muted-foreground">Loading shop details...</p> : null}
              {!loading && !activeShop ? <p className="text-sm text-muted-foreground">No accessible shop was found.</p> : null}
              {activeShop ? <>
                 <TextField id="shop-name" label="Shop name" value={profile.name} error={profileFieldErrors.name} onChange={(event) => { const name = event.target.value; setProfile({ ...profile, name }); if (name.trim()) setProfileFieldErrors((current) => ({ ...current, name: undefined })) }} />
                <TextField id="shop-address" label="Address" value={profile.address} onChange={(event) => setProfile({ ...profile, address: event.target.value })} />
                 <TextField id="shop-phone" label="Phone" value={profile.phone} error={profileFieldErrors.phone} onChange={(event) => { const phone = event.target.value; setProfile({ ...profile, phone }); if (!phone.trim() || parsePhone(phone)) setProfileFieldErrors((current) => ({ ...current, phone: undefined })) }} />
                <TextField id="shop-email" label="Email" type="email" value={profile.email} error={profileFieldErrors.email} onChange={(event) => { const email = event.target.value; setProfile({ ...profile, email }); if (!email.trim() || isEmail(email)) setProfileFieldErrors((current) => ({ ...current, email: undefined })) }} />
                <TextField id="shop-currency" label="Currency" value={profile.currency} onChange={(event) => setProfile({ ...profile, currency: event.target.value })} />
                <TextField id="shop-timezone" label="Timezone" value={profile.timezone} onChange={(event) => setProfile({ ...profile, timezone: event.target.value })} />
                <Button type="button" className="w-fit" disabled={loading || submitting || !activeShopId} onClick={() => void saveProfile()}>Save shop profile</Button>
              </> : null}
            </CardContent>
          </Card>
        </TabsContent>
        <TabsContent value="team" className="grid gap-4">
          {membersError ? <p role="alert" className="text-sm text-destructive">{membersError}</p> : null}
          <Table className="stack-rows">
            <TableHeader><TableRow><TableHead>Name</TableHead><TableHead>Email</TableHead><TableHead>Role</TableHead><TableHead>Actions</TableHead></TableRow></TableHeader>
            <TableBody>
              {members.map((member) => (
                <TableRow key={member._id}>
                  <TableCell label="Name">{member.userId.fullName}</TableCell>
                  <TableCell label="Email">{member.userId.email}</TableCell>
                  <TableCell label="Role"><StatusBadge status={member.role === 'owner' ? 'verified' : member.status === 'active' ? 'pending' : 'unknown'} /><span className="ml-2 capitalize">{member.role}</span></TableCell>
                  <TableCell label="Actions">
                    {member.role !== 'owner' ? <div className="flex flex-wrap gap-2"><SelectField id={`member-role-${member._id}`} label="" value={member.role} onValueChange={(value) => void changeMember(member._id, value as Role)} options={roles} /><Button type="button" variant="outline" onClick={() => void deleteMember(member._id)}>Remove</Button></div> : <span className="text-sm text-muted-foreground">Owner</span>}
                  </TableCell>
                </TableRow>
              ))}
              {!membersLoading && members.length === 0 ? <TableRow><TableCell colSpan={4}>No members found.</TableCell></TableRow> : null}
            </TableBody>
          </Table>
          {membersLoading ? <p className="text-sm text-muted-foreground">Loading team members...</p> : null}
          <Card>
            <CardHeader><CardTitle>Add team member</CardTitle></CardHeader>
            <CardContent className="grid gap-3 md:grid-cols-2">
              {teamError ? <p role="alert" className="text-sm text-destructive md:col-span-2">{teamError}</p> : null}
              <TextField id="staff-email" label="Registered user email" type="email" value={memberEmail} error={memberEmailError} onChange={(event) => { setMemberEmail(event.target.value); if (memberEmailError) setMemberEmailError(''); if (teamError) setTeamError('') }} />
              <SelectField id="staff-role" label="Role" value={memberRole} error={memberRoleError} onValueChange={(value) => { setMemberRole(value as Role); setMemberRoleError('') }} options={roles} placeholder="Select a role" />
              <div className="md:col-span-2"><Button type="button" disabled={membersLoading || submitting || !activeShopId} onClick={() => void addTeamMember()}>Add member</Button></div>
            </CardContent>
          </Card>
        </TabsContent>
        <TabsContent value="preferences">
          <Card><CardContent className="grid gap-4 pt-4">
            <div className="flex items-center justify-between gap-3"><div><p className="text-sm font-medium">Theme</p><p className="text-xs text-muted-foreground">{theme === 'dark' ? 'Dark' : 'Light'} is saved in this browser.</p></div><ThemeToggle /></div>
            <TextField id="threshold" label="Low-stock threshold" inputMode="numeric" value={threshold} onChange={(event) => setThreshold(event.target.value)} hint="Verified products at or below this quantity show as low stock." />
            <label className="flex items-center justify-between gap-3 text-sm"><span>Show demo hints</span><Switch checked={data.preferences.showDemoHints} onCheckedChange={(checked) => { const outcome = actions.updatePreferences({ showDemoHints: checked === true }); if (!outcome.ok) demoError(outcome.message) }} aria-label="Show demo hints" /></label>
            <Button type="button" className="w-fit" disabled={pending} onClick={() => void savePrefs()}>Save threshold</Button>
          </CardContent></Card>
        </TabsContent>
      </Tabs>
    </>
  )
}
