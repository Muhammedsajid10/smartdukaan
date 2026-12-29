import { Plus } from 'lucide-react'
import { useCallback, useEffect, useLayoutEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { EmptyState, ErrorState, LoadingBlock, PageHeader, PaginationBar, SelectField, StatusBadge, TextField } from '@/components/shared/common'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useAuth } from '@/context/auth-context'
import { useShopManagement } from '@/context/shop-context'
import { success, failure } from '@/lib/toast'
import {
  createOwnerAwareLock,
  createScopedRequestGate,
  createWorkspaceLifetime,
  resolveSupplierAccess,
  supplierScopeKey,
  type SupplierLifetimeToken,
  type SupplierLockOwner,
  type SupplierOperationLock,
  type SupplierRequestGate,
  type SupplierScope,
  type SupplierWorkspaceLifetime,
} from '@/lib/supplier-safety'
import { normalizeOptionalTextForCreate, normalizeOptionalTextForUpdate } from '@/lib/optional-text'
import { AuthError } from '@/services/auth-service'
import { createSupplier, deactivateSupplier, getSupplier, listSuppliers, purchaseErrorMessage, updateSupplier, type Supplier, type SupplierInput, type SupplierStatus, type SupplierUpdateInput } from '@/services/purchase-service'

type SupplierForm = SupplierInput & { status: SupplierStatus }
type SupplierOperation = {
  owner: SupplierLockOwner
  lifetimeToken: SupplierLifetimeToken
  scopeKey: string
}
const blank: SupplierForm = { name: '', phone: '', email: '', address: '', gstNumber: '', notes: '', status: 'active' }
const pageSize = 20
const gstPattern = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/

export function SuppliersPage() {
  const { user, loading: authLoading, sessionKey: authSessionKey } = useAuth()
  const {
    accountId: membershipAccountId,
    sessionKey: membershipSessionKey,
    membershipValid,
    activeShopId,
    shops,
    loading: shopLoading,
    error: shopError,
    refresh: refreshShops,
  } = useShopManagement()
  const access = resolveSupplierAccess({
    authLoading,
    shopLoading,
    authUserId: user?.id,
    authSessionKey,
    membershipAccountId,
    membershipSessionKey,
    membershipValid,
    contextShops: shops.map(({ shop, role }) => ({ shopId: shop._id, role })),
    activeShopId,
  })

  if (access.status === 'loading') return <><PageHeader title="Suppliers" /><LoadingBlock label="Loading suppliers" /></>
  if (access.status === 'unverified') return <><PageHeader title="Suppliers" description="Manage supplier contacts used by purchase orders." /><ErrorState title="Could not verify shop access" body={shopError ?? 'Shop membership could not be confirmed. Retry before managing suppliers.'} /><Button variant="outline" onClick={() => void refreshShops()}>Retry shop access</Button></>
  if (access.status === 'no-shop') return <><PageHeader title="Suppliers" /><EmptyState title="No shop selected" body="Select an accessible shop to manage suppliers." /></>
  if (access.status === 'denied') return <><PageHeader title="Suppliers" description="Manage supplier contacts used by purchase orders." /><ErrorState title="Suppliers unavailable" body="You do not have permission to view suppliers for the active shop." /></>

  return <SupplierWorkspace key={`${supplierScopeKey(access.scope)}:${authSessionKey}`} scope={access.scope} canManage={access.canManage} sessionKey={authSessionKey} />
}

function SupplierWorkspace({ scope, canManage, sessionKey }: { scope: SupplierScope; canManage: boolean; sessionKey: number }) {
  const { isSessionKeyCurrent } = useAuth()
  const isOwned = useCallback(() => isSessionKeyCurrent(sessionKey), [isSessionKeyCurrent, sessionKey])
  const [lifetime] = useState<SupplierWorkspaceLifetime>(createWorkspaceLifetime)
  const [gate] = useState<SupplierRequestGate>(() => createScopedRequestGate(lifetime))
  const [lock] = useState<SupplierOperationLock>(createOwnerAwareLock)

  const [rows, setRows] = useState<Supplier[]>([])
  const [total, setTotal] = useState(0)
  const [totalPages, setTotalPages] = useState(1)
  const [page, setPage] = useState(1)
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState<'all' | SupplierStatus>('active')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [edit, setEdit] = useState<Supplier | 'new' | null>(null)
  const [form, setForm] = useState<SupplierForm>(blank)
  const [formError, setFormError] = useState('')
  const [pending, setPending] = useState(false)
  const [reloadTick, setReloadTick] = useState(0)

  useLayoutEffect(() => {
    lifetime.activate()
    return () => {
      lifetime.dispose()
      gate.invalidate()
      lock.releaseCurrent()
    }
  }, [gate, lifetime, lock])

  useEffect(() => {
    if (!isOwned()) return
    const token = gate.begin()
    if (!token) return
    void (async () => {
      let clamped = false
      try {
        const result = await listSuppliers(scope.shopId, { search, status, page, limit: pageSize })
        if (!gate.isCurrent(token) || !isOwned()) return
        if (page > result.totalPages) {
          // NEW-01-D1: the list shrank below the requested page (e.g. the
          // last row on this page was deactivated). Do not present the
          // out-of-range page's empty rows as genuine zero data; move to
          // the last valid page and let the effect issue one bounded
          // corrective fetch. totalPages >= 1 always, so this terminates.
          clamped = true
          setTotal(result.total)
          setTotalPages(result.totalPages)
          setPage(Math.max(1, result.totalPages))
          return
        }
        setRows(result.suppliers)
        setTotal(result.total)
        setTotalPages(result.totalPages)
      } catch (reason) {
        if (!gate.isCurrent(token) || !isOwned()) return
        setRows([])
        setTotal(0)
        setTotalPages(1)
        setError(purchaseErrorMessage(reason))
      } finally {
        if (!clamped && gate.isCurrent(token) && isOwned()) setLoading(false)
      }
    })()
    return () => { gate.invalidate() }
  }, [gate, isOwned, page, reloadTick, scope.role, scope.shopId, scope.userId, search, status])

  function clearListForQueryChange() {
    gate.invalidate()
    setLoading(true)
    setError('')
    setRows([])
    setTotal(0)
    setTotalPages(1)
  }

  function changeSearch(value: string) {
    if (value === search && page === 1) return
    clearListForQueryChange()
    setSearch(value)
    if (page !== 1) setPage(1)
  }

  function changeStatus(value: 'all' | SupplierStatus) {
    if (value === status && page === 1) return
    clearListForQueryChange()
    setStatus(value)
    if (page !== 1) setPage(1)
  }

  function changePage(nextPage: number) {
    if (nextPage === page) return
    clearListForQueryChange()
    setPage(nextPage)
  }

  function retryLoad() {
    clearListForQueryChange()
    setReloadTick((value) => value + 1)
  }

  function reloadCurrentQuery() {
    clearListForQueryChange()
    setReloadTick((value) => value + 1)
  }

  function beginOperation(): SupplierOperation | null {
    if (!isOwned()) return null
    const lifetimeToken = lifetime.capture()
    if (!lifetimeToken) return null
    const owner = lock.tryAcquire()
    if (!owner) return null
    return { owner, lifetimeToken, scopeKey: supplierScopeKey(scope) }
  }

  function isOperationCurrent(operation: SupplierOperation): boolean {
    return isOwned()
      && lifetime.isCurrent(operation.lifetimeToken)
      && supplierScopeKey(scope) === operation.scopeKey
      && lock.isOwner(operation.owner)
  }

  function finishOperation(operation: SupplierOperation) {
    const released = lock.release(operation.owner)
    if (released && isOwned() && lifetime.isCurrent(operation.lifetimeToken) && supplierScopeKey(scope) === operation.scopeKey) {
      setPending(false)
    }
  }

  function openNew() {
    if (!isOwned() || !canManage || pending || lock.isLocked()) return
    setForm(blank)
    setFormError('')
    setEdit('new')
  }

  async function openEdit(row: Supplier) {
    if (!isOwned() || !canManage || edit !== null) return
    const shopId = scope.shopId
    const supplierId = row._id
    const operation = beginOperation()
    if (!operation) return
    setPending(true)
    try {
      const latest = await getSupplier(shopId, supplierId)
      if (!isOperationCurrent(operation)) return
      setForm({ name: latest.name, phone: latest.phone ?? '', email: latest.email ?? '', address: latest.address ?? '', gstNumber: latest.gstNumber ?? '', notes: latest.notes ?? '', status: latest.status })
      setFormError('')
      setEdit(latest)
    } catch (reason) {
      if (!isOperationCurrent(operation)) return
      failure(purchaseErrorMessage(reason))
    } finally {
      finishOperation(operation)
    }
  }

  async function save() {
    if (!isOwned() || !canManage) return
    const target = edit
    if (!target) return
    const formSnapshot = { ...form }
    const operation = beginOperation()
    if (!operation) return
    const mode = target === 'new' ? 'create' : 'update'
    const shopId = scope.shopId
    const supplierId = target === 'new' ? null : target._id
    const name = formSnapshot.name.trim()
    const phone = formSnapshot.phone?.trim() ?? ''
    const email = formSnapshot.email?.trim() ?? ''
    const address = formSnapshot.address?.trim() ?? ''
    const gstNumber = (formSnapshot.gstNumber?.trim() ?? '').toUpperCase()
    const notes = formSnapshot.notes?.trim() ?? ''
    let validationError = ''
    if (!name || name.length > 150) validationError = 'Supplier name is required and must be at most 150 characters.'
    else if (email && (email.length > 150 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) validationError = 'Enter a valid email address (maximum 150 characters).'
    else if (phone && phone.length > 20) validationError = 'Phone must be at most 20 characters.'
    else if (address && address.length > 500) validationError = 'Address must be at most 500 characters.'
    else if (notes && notes.length > 1000) validationError = 'Notes must be at most 1000 characters.'
    else if (gstNumber && !gstPattern.test(gstNumber)) validationError = 'Enter a valid 15-character Indian GSTIN.'
    if (validationError) {
      setFormError(validationError)
      finishOperation(operation)
      return
    }
    setPending(true)
    setFormError('')
    try {
      if (mode === 'create') {
        const createInput: SupplierInput = {
          name,
          phone: normalizeOptionalTextForCreate(phone),
          email: normalizeOptionalTextForCreate(email),
          address: normalizeOptionalTextForCreate(address),
          gstNumber: normalizeOptionalTextForCreate(gstNumber),
          notes: normalizeOptionalTextForCreate(notes),
        }
        await createSupplier(shopId, createInput)
      } else if (supplierId) {
        const updateInput: SupplierUpdateInput = {
          name,
          phone: normalizeOptionalTextForUpdate(phone),
          email: normalizeOptionalTextForUpdate(email),
          address: normalizeOptionalTextForUpdate(address),
          gstNumber: normalizeOptionalTextForUpdate(gstNumber),
          notes: normalizeOptionalTextForUpdate(notes),
          status: formSnapshot.status,
        }
        await updateSupplier(shopId, supplierId, updateInput)
      }
      if (!isOperationCurrent(operation)) return
      success(mode === 'create' ? 'Supplier created.' : 'Supplier updated.')
      setEdit(null)
      reloadCurrentQuery()
    } catch (reason) {
      if (!isOperationCurrent(operation)) return
      const messages = reason instanceof AuthError ? reason.validationMessages : []
      setFormError(messages.length ? messages.join(' ') : purchaseErrorMessage(reason))
      failure(messages.length ? messages.join(' ') : purchaseErrorMessage(reason))
    } finally {
      finishOperation(operation)
    }
  }

  async function deactivate(row: Supplier) {
    if (!isOwned() || !canManage) return
    const shopId = scope.shopId
    const supplierId = row._id
    const supplierName = row.name
    const operation = beginOperation()
    if (!operation) return
    if (!window.confirm(`Deactivate ${supplierName}? Existing purchase history will remain available.`)) {
      finishOperation(operation)
      return
    }
    if (!isOperationCurrent(operation)) {
      finishOperation(operation)
      return
    }
    setPending(true)
    try {
      await deactivateSupplier(shopId, supplierId)
      if (!isOperationCurrent(operation)) return
      success('Supplier deactivated.')
      reloadCurrentQuery()
    } catch (reason) {
      if (!isOperationCurrent(operation)) return
      failure(purchaseErrorMessage(reason))
    } finally {
      finishOperation(operation)
    }
  }

  return <>
    <PageHeader title="Suppliers" description="Manage supplier contacts used by purchase orders." actions={canManage ? <Button disabled={pending} onClick={openNew}><Plus /> Add supplier</Button> : undefined} />
    <div className="grid items-end gap-3 md:grid-cols-[1fr_200px]"><TextField id="supplier-search" label="Search suppliers" placeholder="Name, phone, or email" value={search} onChange={(e) => changeSearch(e.target.value)} /><SelectField id="supplier-status" label="Status" value={status} onValueChange={(v) => changeStatus(v as SupplierStatus | 'all')} options={[{ value: 'active', label: 'Active' }, { value: 'inactive', label: 'Inactive' }, { value: 'all', label: 'All suppliers' }]} /></div>
    {loading ? <LoadingBlock label="Loading suppliers" /> : error ? <><ErrorState title="Could not load suppliers" body={error} /><Button variant="outline" onClick={retryLoad}>Retry</Button></> : rows.length === 0 ? <EmptyState title="No suppliers found" body={search ? 'Try a different search.' : 'Create a supplier to select it on purchase drafts.'} /> : <Table className="stack-rows"><TableHeader><TableRow><TableHead>Supplier</TableHead><TableHead>Contact</TableHead><TableHead>GSTIN</TableHead><TableHead>Status</TableHead><TableHead>Actions</TableHead></TableRow></TableHeader><TableBody>{rows.map((row) => <TableRow key={row._id}><TableCell label="Supplier"><span className="font-medium">{row.name}</span>{row.address ? <span className="block text-xs text-muted-foreground">{row.address}</span> : null}</TableCell><TableCell label="Contact">{row.phone || row.email || '—'}{row.phone && row.email ? <span className="block text-xs text-muted-foreground">{row.email}</span> : null}</TableCell><TableCell label="GSTIN">{row.gstNumber ?? '—'}</TableCell><TableCell label="Status"><StatusBadge status={row.status} /></TableCell><TableCell label="Actions"><div className="flex flex-wrap gap-2">{canManage ? <Button variant="outline" size="sm" disabled={pending} onClick={() => void openEdit(row)}>Edit</Button> : null}{canManage && row.status === 'active' ? <Button variant="outline" size="sm" disabled={pending} onClick={() => void deactivate(row)}>Deactivate</Button> : null}</div></TableCell></TableRow>)}</TableBody></Table>}
    {!loading && !error ? <PaginationBar page={page} pageCount={totalPages} total={total} onPage={changePage} /> : null}
    <Dialog open={edit !== null} onOpenChange={(open) => !open && !pending && setEdit(null)}><DialogContent><DialogHeader><DialogTitle>{edit === 'new' ? 'New supplier' : 'Edit supplier'}</DialogTitle><DialogDescription>Supplier details are saved to the selected shop.</DialogDescription></DialogHeader><div className="grid gap-3">{formError ? <p role="alert" className="text-sm text-destructive">{formError}</p> : null}<TextField id="supplier-name" label="Name" required maxLength={150} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /><TextField id="supplier-phone" label="Phone" maxLength={20} value={form.phone ?? ''} onChange={(e) => setForm({ ...form, phone: e.target.value })} /><TextField id="supplier-email" label="Email" type="email" maxLength={150} value={form.email ?? ''} onChange={(e) => setForm({ ...form, email: e.target.value })} /><TextField id="supplier-gst" label="GSTIN" maxLength={20} value={form.gstNumber ?? ''} onChange={(e) => setForm({ ...form, gstNumber: e.target.value.toUpperCase() })} /><TextField id="supplier-address" label="Address" maxLength={500} value={form.address ?? ''} onChange={(e) => setForm({ ...form, address: e.target.value })} /><TextField id="supplier-notes" label="Notes" maxLength={1000} value={form.notes ?? ''} onChange={(e) => setForm({ ...form, notes: e.target.value })} />{edit !== 'new' ? <SelectField id="supplier-edit-status" label="Status" value={form.status} onValueChange={(value) => setForm({ ...form, status: value as SupplierStatus })} options={[{ value: 'active', label: 'Active' }, { value: 'inactive', label: 'Inactive' }]} /> : null}</div><DialogFooter><Button variant="outline" disabled={pending} onClick={() => setEdit(null)}>Cancel</Button><Button disabled={pending} onClick={() => void save()}>{pending ? 'Saving…' : 'Save supplier'}</Button></DialogFooter></DialogContent></Dialog>
  </>
}
