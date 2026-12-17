import { Plus } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { EmptyState, ErrorState, LoadingBlock, PageHeader, PaginationBar, SelectField, StatusBadge, TextField } from '@/components/shared/common'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useShopManagement } from '@/context/shop-context'
import { success, failure } from '@/lib/toast'
import { AuthError } from '@/services/auth-service'
import { createSupplier, deactivateSupplier, getSupplier, listSuppliers, purchaseErrorMessage, updateSupplier, type Supplier, type SupplierInput, type SupplierStatus } from '@/services/purchase-service'

type SupplierForm = SupplierInput & { status: SupplierStatus }
const blank: SupplierForm = { name: '', phone: '', email: '', address: '', gstNumber: '', notes: '', status: 'active' }
const pageSize = 20
const gstPattern = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/

export function SuppliersPage() {
  const { activeShopId, shops } = useShopManagement()
  const role = shops.find(({ shop }) => shop._id === activeShopId)?.role
  const canManage = role === 'owner' || role === 'admin' || role === 'manager'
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

  async function load() {
    if (!activeShopId) { setRows([]); setLoading(false); return }
    setLoading(true); setError('')
    try {
      const result = await listSuppliers(activeShopId, { search, status, page, limit: pageSize })
      setRows(result.suppliers); setTotal(result.total); setTotalPages(result.totalPages)
    } catch (reason) { setError(purchaseErrorMessage(reason)) }
    finally { setLoading(false) }
  }
  useEffect(() => { void load() }, [activeShopId, search, status, page])

  function openNew() { setForm(blank); setFormError(''); setEdit('new') }
  async function openEdit(row: Supplier) {
    if (!activeShopId || pending) return
    setPending(true)
    try {
      const latest = await getSupplier(activeShopId, row._id)
      setForm({ name: latest.name, phone: latest.phone ?? '', email: latest.email ?? '', address: latest.address ?? '', gstNumber: latest.gstNumber ?? '', notes: latest.notes ?? '', status: latest.status })
      setFormError(''); setEdit(latest)
    } catch (reason) { failure(purchaseErrorMessage(reason)) }
    finally { setPending(false) }
  }

  async function save() {
    if (!activeShopId || pending || !canManage) return
    const input = { ...form, name: form.name.trim(), phone: form.phone?.trim() || undefined, email: form.email?.trim() || undefined, address: form.address?.trim() || undefined, gstNumber: form.gstNumber?.trim().toUpperCase() || undefined, notes: form.notes?.trim() || undefined }
    if (!input.name || input.name.length > 150) { setFormError('Supplier name is required and must be at most 150 characters.'); return }
    if (input.email && (input.email.length > 150 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.email))) { setFormError('Enter a valid email address (maximum 150 characters).'); return }
    if (input.phone && input.phone.length > 20) { setFormError('Phone must be at most 20 characters.'); return }
    if (input.address && input.address.length > 500) { setFormError('Address must be at most 500 characters.'); return }
    if (input.notes && input.notes.length > 1000) { setFormError('Notes must be at most 1000 characters.'); return }
    if (input.gstNumber && !gstPattern.test(input.gstNumber)) { setFormError('Enter a valid 15-character Indian GSTIN.'); return }
    setPending(true); setFormError('')
    try {
      if (edit === 'new') { const createInput: SupplierInput = { name: input.name, phone: input.phone, email: input.email, address: input.address, gstNumber: input.gstNumber, notes: input.notes }; await createSupplier(activeShopId, createInput); success('Supplier created.') }
      else if (edit) { await updateSupplier(activeShopId, edit._id, input); success('Supplier updated.') }
      setEdit(null); await load()
    } catch (reason) {
      const messages = reason instanceof AuthError ? reason.validationMessages : []
      setFormError(messages.length ? messages.join(' ') : purchaseErrorMessage(reason)); failure(messages.length ? messages.join(' ') : purchaseErrorMessage(reason))
    } finally { setPending(false) }
  }

  async function deactivate(row: Supplier) {
    if (!activeShopId || pending || !canManage || !window.confirm(`Deactivate ${row.name}? Existing purchase history will remain available.`)) return
    setPending(true)
    try { await deactivateSupplier(activeShopId, row._id); success('Supplier deactivated.'); await load() }
    catch (reason) { failure(purchaseErrorMessage(reason)) }
    finally { setPending(false) }
  }

  if (!activeShopId) return <><PageHeader title="Suppliers" /><EmptyState title="No shop selected" body="Select an accessible shop to manage suppliers." /></>
  if (loading && rows.length === 0) return <><PageHeader title="Suppliers" /><LoadingBlock label="Loading suppliers" /></>
  return <>
    <PageHeader title="Suppliers" description="Manage supplier contacts used by purchase orders." actions={canManage ? <Button onClick={openNew}><Plus /> Add supplier</Button> : undefined} />
    <div className="grid items-end gap-3 md:grid-cols-[1fr_200px]"><TextField id="supplier-search" label="Search suppliers" placeholder="Name, phone, or email" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1) }} /><SelectField id="supplier-status" label="Status" value={status} onValueChange={(v) => { setStatus(v as SupplierStatus | 'all'); setPage(1) }} options={[{ value: 'active', label: 'Active' }, { value: 'inactive', label: 'Inactive' }, { value: 'all', label: 'All suppliers' }]} /></div>
    {error ? <><ErrorState title="Could not load suppliers" body={error} /><Button variant="outline" onClick={() => void load()}>Retry</Button></> : null}
    {!error && rows.length === 0 ? <EmptyState title="No suppliers found" body={search ? 'Try a different search.' : 'Create a supplier to select it on purchase drafts.'} /> : null}
    {rows.length > 0 ? <Table className="stack-rows"><TableHeader><TableRow><TableHead>Supplier</TableHead><TableHead>Contact</TableHead><TableHead>GSTIN</TableHead><TableHead>Status</TableHead><TableHead>Actions</TableHead></TableRow></TableHeader><TableBody>{rows.map((row) => <TableRow key={row._id}><TableCell label="Supplier"><span className="font-medium">{row.name}</span>{row.address ? <span className="block text-xs text-muted-foreground">{row.address}</span> : null}</TableCell><TableCell label="Contact">{row.phone || row.email || '—'}{row.phone && row.email ? <span className="block text-xs text-muted-foreground">{row.email}</span> : null}</TableCell><TableCell label="GSTIN">{row.gstNumber ?? '—'}</TableCell><TableCell label="Status"><StatusBadge status={row.status} /></TableCell><TableCell label="Actions"><div className="flex flex-wrap gap-2">{canManage ? <Button variant="outline" size="sm" disabled={pending} onClick={() => void openEdit(row)}>Edit</Button> : null}{canManage && row.status === 'active' ? <Button variant="outline" size="sm" disabled={pending} onClick={() => void deactivate(row)}>Deactivate</Button> : null}</div></TableCell></TableRow>)}</TableBody></Table> : null}
    <PaginationBar page={page} pageCount={totalPages} total={total} onPage={setPage} />
    <Dialog open={edit !== null} onOpenChange={(open) => !open && !pending && setEdit(null)}><DialogContent><DialogHeader><DialogTitle>{edit === 'new' ? 'New supplier' : 'Edit supplier'}</DialogTitle><DialogDescription>Supplier details are saved to the selected shop.</DialogDescription></DialogHeader><div className="grid gap-3">{formError ? <p role="alert" className="text-sm text-destructive">{formError}</p> : null}<TextField id="supplier-name" label="Name" required maxLength={150} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /><TextField id="supplier-phone" label="Phone" maxLength={20} value={form.phone ?? ''} onChange={(e) => setForm({ ...form, phone: e.target.value })} /><TextField id="supplier-email" label="Email" type="email" maxLength={150} value={form.email ?? ''} onChange={(e) => setForm({ ...form, email: e.target.value })} /><TextField id="supplier-gst" label="GSTIN" maxLength={20} value={form.gstNumber ?? ''} onChange={(e) => setForm({ ...form, gstNumber: e.target.value.toUpperCase() })} /><TextField id="supplier-address" label="Address" maxLength={500} value={form.address ?? ''} onChange={(e) => setForm({ ...form, address: e.target.value })} /><TextField id="supplier-notes" label="Notes" maxLength={1000} value={form.notes ?? ''} onChange={(e) => setForm({ ...form, notes: e.target.value })} />{edit !== 'new' ? <SelectField id="supplier-edit-status" label="Status" value={form.status} onValueChange={(value) => setForm({ ...form, status: value as SupplierStatus })} options={[{ value: 'active', label: 'Active' }, { value: 'inactive', label: 'Inactive' }]} /> : null}</div><DialogFooter><Button variant="outline" disabled={pending} onClick={() => setEdit(null)}>Cancel</Button><Button disabled={pending} onClick={() => void save()}>{pending ? 'Saving…' : 'Save supplier'}</Button></DialogFooter></DialogContent></Dialog>
  </>
}
