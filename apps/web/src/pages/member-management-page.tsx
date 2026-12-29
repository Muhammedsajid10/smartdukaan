import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Edit3, Plus, Search, Trash2, Users } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useAuth } from '@/context/auth-context'
import { useShopManagement } from '@/context/shop-context'
import { EmptyState, ErrorState, Field, LoadingBlock, PageHeader, SelectField } from '@/components/shared/common'
import { memberErrorMessage, shopErrorMessage } from '@/services/shop-service'
import { AuthError } from '@/services/auth-service'
import { isEmail } from '@/lib/format'
import { toast } from 'sonner'
import type { Role, ShopMember } from '@/types/domain'

const roles: { value: Role; label: string }[] = [
  { value: 'admin', label: 'Admin' },
  { value: 'manager', label: 'Manager' },
  { value: 'cashier', label: 'Cashier' },
  { value: 'staff', label: 'Staff' },
]
const allRoles: { value: Role; label: string }[] = [{ value: 'owner', label: 'Owner' }, ...roles]
const statuses = [{ value: 'active', label: 'Active' }, { value: 'suspended', label: 'Suspended' }]

function statusClass(status: ShopMember['status']) {
  if (status === 'active') return 'bg-success-bg text-success'
  if (status === 'suspended') return 'bg-warning-bg text-warning'
  return 'bg-secondary text-secondary-foreground'
}

function MemberStatus({ status }: { status: ShopMember['status'] }) {
  return <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold capitalize ${statusClass(status)}`}>{status}</span>
}

export function MemberManagementPage() {
  const { user } = useAuth()
  const { activeShopId, membershipValid, isMembershipCurrent, members, membersLoading, membersError, loading, error, refresh, addMember, updateMember, removeMember, shops } = useShopManagement()
  const activeRole = shops.find(({ shop }) => shop._id === activeShopId)?.role
  const canView = activeRole === 'owner' || activeRole === 'admin' || activeRole === 'manager'
  const canManage = activeRole === 'owner' || activeRole === 'admin'
  const [query, setQuery] = useState('')
  const [addOpen, setAddOpen] = useState(false)
  const [editMember, setEditMember] = useState<ShopMember | null>(null)
  const [removeMemberTarget, setRemoveMemberTarget] = useState<ShopMember | null>(null)
  const [email, setEmail] = useState('')
  const [role, setRole] = useState<Role | ''>('')
  const [editRole, setEditRole] = useState<Role>('staff')
  const [editStatus, setEditStatus] = useState<'active' | 'suspended'>('active')
  const [formError, setFormError] = useState('')
  const [fieldErrors, setFieldErrors] = useState<{ email?: string; role?: string }>({})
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

  function isOperationCurrent(operation: { id: number; workspace: { shopId: string | null } }) {
    return mountedRef.current && activeOperationRef.current?.id === operation.id && workspaceRef.current === operation.workspace
  }

  function finishOperation(operation: { id: number }) {
    if (!mountedRef.current || activeOperationRef.current?.id !== operation.id) return
    activeOperationRef.current = null
    setSubmitting(false)
  }

  const filteredMembers = useMemo(() => {
    const normalized = query.trim().toLowerCase()
    if (!normalized) return members
    return members.filter((member) => [member.userId.fullName, member.userId.email, member.userId.phone ?? '', member.role, member.status].some((value) => value.toLowerCase().includes(normalized)))
  }, [members, query])

  if (previousMembershipValid !== membershipValid) {
    setPreviousMembershipValid(membershipValid)
    if (!membershipValid) {
      setSubmitting(false)
      setQuery('')
      setAddOpen(false)
      setEditMember(null)
      setRemoveMemberTarget(null)
      setEmail('')
      setRole('')
      setEditRole('staff')
      setEditStatus('active')
      setFormError('')
      setFieldErrors({})
    }
  }

  async function submitAdd() {
    if (!isMembershipCurrent()) return
    const normalizedEmail = email.trim().toLowerCase()
    const nextFieldErrors: typeof fieldErrors = {}
    if (!normalizedEmail) nextFieldErrors.email = 'This field is required.'
    else if (!isEmail(normalizedEmail)) nextFieldErrors.email = 'Please enter a valid email address.'
    if (!role) nextFieldErrors.role = 'This field is required.'
    setFieldErrors(nextFieldErrors)
    if (Object.keys(nextFieldErrors).length > 0) {
      setFormError('')
      toast.error(Object.keys(nextFieldErrors).length > 1 ? 'Please correct the highlighted fields.' : Object.values(nextFieldErrors)[0])
      return
    }
    const operation = beginPageOperation()
    setSubmitting(true)
    setFormError('')
    try {
      const outcome = await addMember({ email: normalizedEmail, role: role as Role })
      if (outcome.status === 'stale' || !isMembershipCurrent() || !isOperationCurrent(operation)) return
      setAddOpen(false)
      toast.success('Member added')
    } catch (reason: unknown) {
      if (!isMembershipCurrent() || !isOperationCurrent(operation)) return
      if (reason instanceof AuthError && reason.validationMessages.some((message) => message.toLowerCase().includes('email'))) {
        const message = 'Please enter a valid email address.'
        setFieldErrors({ email: message })
        setFormError('')
        toast.error(message)
        return
      }
      setFormError(memberErrorMessage(reason))
    } finally {
      finishOperation(operation)
    }
  }

  async function submitEdit() {
    if (!editMember || !isMembershipCurrent()) return
    const operation = beginPageOperation()
    setSubmitting(true)
    setFormError('')
    try {
      const outcome = await updateMember(editMember._id, { role: editRole, status: editStatus })
      if (outcome.status === 'stale' || !isMembershipCurrent() || !isOperationCurrent(operation)) return
      setEditMember(null)
      toast.success('Member updated')
    } catch (reason: unknown) {
      if (!isMembershipCurrent() || !isOperationCurrent(operation)) return
      setFormError(shopErrorMessage(reason))
    } finally {
      finishOperation(operation)
    }
  }

  async function confirmRemove() {
    if (!removeMemberTarget || !isMembershipCurrent()) return
    const operation = beginPageOperation()
    setSubmitting(true)
    setFormError('')
    try {
      const outcome = await removeMember(removeMemberTarget._id)
      if (outcome.status === 'stale' || !isMembershipCurrent() || !isOperationCurrent(operation)) return
      setRemoveMemberTarget(null)
      toast.success('Member removed')
    } catch (reason: unknown) {
      if (!isMembershipCurrent() || !isOperationCurrent(operation)) return
      setFormError(shopErrorMessage(reason))
    } finally {
      finishOperation(operation)
    }
  }

  if (!membershipValid) {
    return (
      <>
        <PageHeader title="Member Management" description="Manage access to your selected shop." />
        {loading ? <LoadingBlock label="Verifying shop access" /> : (
          <>
            <ErrorState title="Could not verify shop access" body={error ?? 'Shop membership could not be confirmed. Retry before managing members.'} />
            <Button type="button" variant="outline" className="w-fit" onClick={() => void refresh()}>Retry shop access</Button>
          </>
        )}
      </>
    )
  }
  if (!activeShopId) return <><PageHeader title="Member Management" description="Manage access to your selected shop." /><EmptyState title="No shop selected" body="Select an accessible shop before managing members." /></>
  if (!canView) return <><PageHeader title="Member Management" description="Manage access to your selected shop." /><ErrorState title="Permission denied" body="Only shop owners, admins, and managers can view members." /></>

  return (
    <>
       <PageHeader title="Member Management" description="Manage people, roles, and access for the selected shop." actions={canManage ? <Button type="button" onClick={() => { setEmail(''); setRole(''); setFieldErrors({}); setFormError(''); setAddOpen(true) }}><Plus /> Add member</Button> : undefined} />
      <div className="grid gap-4">
        {membersError ? <ErrorState title="Could not load members" body={membersError} /> : null}
        <Card>
          <CardHeader className="gap-3 sm:flex-row sm:items-center sm:justify-between">
            <CardTitle className="flex items-center gap-2"><Users className="size-5 text-accent-strong" /> Shop members</CardTitle>
            <div className="relative w-full sm:max-w-xs"><Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-subtle" aria-hidden="true" /><Input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search members" aria-label="Search members" className="pl-9" /></div>
          </CardHeader>
          <CardContent className="p-0 sm:px-6">
            {membersLoading ? <div className="p-6"><LoadingBlock label="Loading members" /></div> : null}
            {!membersLoading && !membersError && filteredMembers.length === 0 ? <div className="p-6"><EmptyState title={query ? 'No matching members' : 'No members found'} body={query ? 'Try a different name, email, phone number, role, or status.' : 'Add a registered SmartDukaan user to this shop.'} /></div> : null}
            {!membersLoading && filteredMembers.length > 0 ? <Table className="stack-rows">
              <TableHeader><TableRow><TableHead>Member</TableHead><TableHead>Contact</TableHead><TableHead>Role</TableHead><TableHead>Status</TableHead><TableHead>Actions</TableHead></TableRow></TableHeader>
              <TableBody>{filteredMembers.map((member) => {
                const isOwner = member.role === 'owner'
                const isCurrentUser = member.userId._id === user?.id
                const canEditThisMember = canManage && !isCurrentUser && (activeRole === 'owner' || !isOwner)
                return <TableRow key={member._id}><TableCell label="Member"><span className="font-semibold">{member.userId.fullName}</span></TableCell><TableCell label="Contact"><span>{member.userId.email}</span>{member.userId.phone ? <span className="block text-xs text-muted-foreground">{member.userId.phone}</span> : null}</TableCell><TableCell label="Role"><span className="capitalize">{member.role}</span></TableCell><TableCell label="Status"><MemberStatus status={member.status} /></TableCell><TableCell label="Actions">{canEditThisMember ? <div className="flex flex-wrap gap-2"><Button type="button" variant="outline" size="sm" onClick={() => { setEditMember(member); setEditRole(member.role); setEditStatus(member.status === 'suspended' ? 'suspended' : 'active'); setFormError('') }}><Edit3 /> Edit</Button><Button type="button" variant="outline" size="sm" onClick={() => { setFormError(''); setRemoveMemberTarget(member) }}><Trash2 /> Remove</Button></div> : <span className="text-xs text-muted-foreground">{isOwner ? 'Owner' : isCurrentUser ? 'Your account' : 'View only'}</span>}</TableCell></TableRow>
              })}</TableBody>
            </Table> : null}
          </CardContent>
        </Card>
      </div>

       <Dialog open={addOpen} onOpenChange={setAddOpen}><DialogContent><DialogHeader><DialogTitle>Add member</DialogTitle><DialogDescription>Add an existing registered user to this shop.</DialogDescription></DialogHeader>{formError ? <p role="alert" className="text-sm text-destructive">{formError}</p> : null}<div className="grid gap-4"><Field label="Registered user email" htmlFor="member-email" error={fieldErrors.email}><Input id="member-email" type="email" value={email} onChange={(event) => { const nextEmail = event.target.value; setEmail(nextEmail); if (!nextEmail.trim() || isEmail(nextEmail)) setFieldErrors((current) => ({ ...current, email: undefined })) }} placeholder="name@example.com" /></Field><SelectField id="member-role" label="Role" value={role} error={fieldErrors.role} onValueChange={(value) => { setRole(value as Role); setFieldErrors((current) => ({ ...current, role: undefined })) }} options={activeRole === 'owner' ? allRoles : roles} placeholder="Select a role" /></div><DialogFooter><Button type="button" variant="outline" onClick={() => setAddOpen(false)} disabled={submitting}>Cancel</Button><Button type="button" onClick={() => void submitAdd()} disabled={submitting}>{submitting ? 'Adding...' : 'Add member'}</Button></DialogFooter></DialogContent></Dialog>
      <Dialog open={Boolean(editMember)} onOpenChange={(open) => { if (!open) setEditMember(null) }}><DialogContent><DialogHeader><DialogTitle>Edit member</DialogTitle><DialogDescription>Update this member&apos;s role or access status.</DialogDescription></DialogHeader>{formError ? <p role="alert" className="text-sm text-destructive">{formError}</p> : null}<div className="grid gap-4"><SelectField id="edit-member-role" label="Role" value={editRole} onValueChange={(value) => setEditRole(value as Role)} options={activeRole === 'owner' ? allRoles : roles} /><SelectField id="edit-member-status" label="Status" value={editStatus} onValueChange={(value) => setEditStatus(value as 'active' | 'suspended')} options={statuses} /></div><DialogFooter><Button type="button" variant="outline" onClick={() => setEditMember(null)} disabled={submitting}>Cancel</Button><Button type="button" onClick={() => void submitEdit()} disabled={submitting}>{submitting ? 'Saving...' : 'Save changes'}</Button></DialogFooter></DialogContent></Dialog>
      <Dialog open={Boolean(removeMemberTarget)} onOpenChange={(open) => { if (!open) setRemoveMemberTarget(null) }}><DialogContent><DialogHeader><DialogTitle>Remove member?</DialogTitle><DialogDescription>This will remove {removeMemberTarget?.userId.fullName ?? 'this member'} from the selected shop. They can be added again later.</DialogDescription></DialogHeader>{formError ? <p role="alert" className="text-sm text-destructive">{formError}</p> : null}<DialogFooter><Button type="button" variant="outline" onClick={() => setRemoveMemberTarget(null)} disabled={submitting}>Cancel</Button><Button type="button" variant="destructive" onClick={() => void confirmRemove()} disabled={submitting}>{submitting ? 'Removing...' : 'Remove member'}</Button></DialogFooter></DialogContent></Dialog>
    </>
  )
}
