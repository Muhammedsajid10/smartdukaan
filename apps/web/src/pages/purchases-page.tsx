import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, Download, Plus, RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { EmptyState, ErrorState, LoadingBlock, Money, PageHeader, PaginationBar, SelectField, StatusBadge, TextField } from '@/components/shared/common'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useShopManagement } from '@/context/shop-context'
import { useAuth } from '@/context/auth-context'
import { parseAmount, parseQty, rupeesToPaise, formatWhen } from '@/lib/format'
import { success, failure } from '@/lib/toast'
import { listProducts, type ProductRecord } from '@/services/product-service'
import { AuthError } from '@/services/auth-service'
import {
  cancelPurchase, confirmPurchase, createPurchase, deleteAttachment, getAttachmentDownload, getPurchase,
  listAttachments, listPurchaseReceipts, listPurchases, purchaseErrorMessage, receivePurchase, recordPurchasePayment,
  updatePurchase, uploadAttachment, type Attachment, type Purchase, type PurchaseInput, type PurchaseItemInput,
  type PurchasePaymentMethod, type PurchaseReceipt, type PurchaseStatus, type Supplier, listSuppliers,
} from '@/services/purchase-service'

const pageSize = 20
type DraftLine = { productId: string; variantId: string; quantity: string; unitCost: string; taxRate: string; discount: string }
const newLine = (productId = ''): DraftLine => ({ productId, variantId: '', quantity: '1', unitCost: '', taxRate: '0', discount: '0' })
const statuses: { value: PurchaseStatus | 'all'; label: string }[] = [
  { value: 'all', label: 'All statuses' }, { value: 'draft', label: 'Draft' }, { value: 'confirmed', label: 'Confirmed' },
  { value: 'partially_received', label: 'Partially received' }, { value: 'received', label: 'Received' }, { value: 'cancelled', label: 'Cancelled' },
]
const statusText: Record<PurchaseStatus, string> = { draft: 'Draft', confirmed: 'Confirmed', partially_received: 'Partially received', received: 'Received', cancelled: 'Cancelled' }

export function PurchasesPage() {
  const { purchaseId } = useParams()
  const navigate = useNavigate()
  const { user } = useAuth()
  const { activeShopId, shops } = useShopManagement()
  const role = shops.find(({ shop }) => shop._id === activeShopId)?.role
  const canView = role === 'owner' || role === 'admin' || role === 'manager'
  const canManageSuppliers = canView
  const [rows, setRows] = useState<Purchase[]>([])
  const [suppliers, setSuppliers] = useState<Supplier[]>([])
  const [products, setProducts] = useState<ProductRecord[]>([])
  const [total, setTotal] = useState(0)
  const [pages, setPages] = useState(1)
  const [page, setPage] = useState(1)
  const [status, setStatus] = useState<PurchaseStatus | 'all'>('all')
  const [supplierFilter, setSupplierFilter] = useState('all')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [referenceError, setReferenceError] = useState('')
  const [detail, setDetail] = useState<Purchase | null>(null)
  const [receipts, setReceipts] = useState<PurchaseReceipt[]>([])
  const [attachments, setAttachments] = useState<Attachment[]>([])
  const [dialog, setDialog] = useState<'edit' | 'payment' | 'receive' | null>(null)
  const [editing, setEditing] = useState<Purchase | null>(null)
  const [supplierId, setSupplierId] = useState('none')
  const [invoice, setInvoice] = useState('')
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10))
  const [taxMode, setTaxMode] = useState<'exclusive' | 'inclusive'>('exclusive')
  const [notes, setNotes] = useState('')
  const [lines, setLines] = useState<DraftLine[]>([newLine()])
  const [paymentMethod, setPaymentMethod] = useState<PurchasePaymentMethod>('cash')
  const [paymentDate, setPaymentDate] = useState(() => new Date().toISOString().slice(0, 10))
  const [paymentReference, setPaymentReference] = useState('')
  const [receiveLines, setReceiveLines] = useState<Record<string, string>>({})
  const [receiveNotes, setReceiveNotes] = useState('')
  const [fileCategory, setFileCategory] = useState<Attachment['category']>('invoice')
  const [pending, setPending] = useState(false)
  const [formError, setFormError] = useState('')
  const [retryReceive, setRetryReceive] = useState<{ signature: string; key: string } | null>(null)
  const [failedDeleteId, setFailedDeleteId] = useState<string | null>(null)
  const [failedDeleteAttachment, setFailedDeleteAttachment] = useState<Attachment | null>(null)

  async function loadList() {
    if (!activeShopId) { setRows([]); setLoading(false); return }
    setRows([])
    setLoading(true); setError('')
    try {
      const result = await listPurchases(activeShopId, { status, supplierId: supplierFilter, from: from || undefined, to: to || undefined, page, limit: pageSize })
      setRows(result.purchases); setTotal(result.total); setPages(result.totalPages)
    } catch (reason) { setError(purchaseErrorMessage(reason)) }
    finally { setLoading(false) }
  }
  async function loadDetail() {
    if (!activeShopId || !purchaseId) return
    setDetail(null); setReceipts([]); setAttachments([])
    setLoading(true); setError('')
    try {
      const [purchase, history, files] = await Promise.all([getPurchase(activeShopId, purchaseId), listPurchaseReceipts(activeShopId, purchaseId), listAttachments(activeShopId, purchaseId)])
      setDetail(purchase); setReceipts(history); setAttachments(files)
    } catch (reason) { setError(purchaseErrorMessage(reason)); setDetail(null) }
    finally { setLoading(false) }
  }
  async function loadReferences() {
    if (!activeShopId) return
    setReferenceError(''); setSuppliers([]); setProducts([])
    try {
      const [supplierResult, productResult] = await Promise.all([listSuppliers(activeShopId, { status: 'active', limit: 100 }), listProducts(activeShopId, { status: 'active', limit: 100 })])
      setSuppliers(supplierResult.suppliers); setProducts(productResult.products)
    } catch (reason) { setReferenceError(purchaseErrorMessage(reason)) }
  }
  useEffect(() => { void loadReferences() }, [activeShopId])
  useEffect(() => { if (purchaseId) void loadDetail(); else { setDetail(null); void loadList() } }, [activeShopId, purchaseId, status, supplierFilter, from, to, page])

  const productById = useMemo(() => new Map(products.map((product) => [product._id, product])), [products])
  const draftTotal = useMemo(() => lines.reduce((sum, line) => {
    const qty = parseQty(line.quantity) ?? 0; const unit = parseAmount(line.unitCost) ?? 0; const discount = parseAmount(line.discount) ?? 0
    const subtotalPaise = (rupeesToPaise(qty * unit) ?? 0) - (rupeesToPaise(discount) ?? 0)
    const tax = subtotalPaise * ((parseAmount(line.taxRate) ?? 0) / 100)
    return sum + (taxMode === 'exclusive' ? subtotalPaise + tax : subtotalPaise)
  }, 0), [lines, taxMode])

  function openCreate() {
    setEditing(null); setSupplierId('none'); setInvoice(''); setDate(new Date().toISOString().slice(0, 10)); setTaxMode('exclusive'); setNotes(''); setLines([newLine(products[0]?._id ?? '')]); setFormError(''); setDialog('edit')
  }
  function openEdit(purchase: Purchase) {
    setEditing(purchase); setSupplierId(typeof purchase.supplierId === 'string' ? purchase.supplierId : purchase.supplierId?._id ?? 'none'); setInvoice(purchase.invoiceNumber ?? '')
    setDate(purchase.purchaseDate.slice(0, 10)); setTaxMode(purchase.taxMode); setNotes(purchase.notes ?? '')
    setLines(purchase.items.map((item) => ({ productId: item.productId, variantId: item.variantId ?? '', quantity: String(item.orderedQuantity), unitCost: String(item.unitCostPaise / 100), taxRate: String(item.taxRatePct ?? 0), discount: String((item.discountPaise ?? 0) / 100) })))
    setFormError(''); setDialog('edit')
  }
  function parsedItems(): PurchaseItemInput[] | null {
    const out: PurchaseItemInput[] = []
    const seen = new Set<string>()
    for (const line of lines) {
      const product = productById.get(line.productId); const qty = parseQty(line.quantity); const unit = parseAmount(line.unitCost); const tax = parseAmount(line.taxRate); const discount = parseAmount(line.discount)
      if (!product) { setFormError('Choose a valid active product for every purchase line.'); return null }
      const variant = product.variants.find((item) => item._id === line.variantId)
      if (product.hasVariants && !variant) { setFormError(`Choose an active variant for ${product.name}.`); return null }
      if (!product.hasVariants && line.variantId) { setFormError(`${product.name} does not have variants.`); return null }
      if (!qty || !Number.isInteger(qty) || unit === null || tax === null || tax < 0 || tax > 100 || discount === null || discount < 0) { setFormError('Enter valid quantities and prices. Quantity must be a positive whole number; tax must be from 0 to 100%.'); return null }
      const key = `${line.productId}:${line.variantId || 'root'}`
      if (seen.has(key)) { setFormError('Each product and variant can appear once in a purchase.'); return null }
      seen.add(key)
      const unitCostPaise = rupeesToPaise(unit); const discountPaise = rupeesToPaise(discount)
      if (unitCostPaise === null || discountPaise === null) { setFormError('Unit cost and discount must be valid non-negative amounts.'); return null }
      if (discountPaise > qty * unitCostPaise) { setFormError('Line discount cannot exceed quantity multiplied by unit cost.'); return null }
      out.push({ productId: line.productId, variantId: line.variantId || null, orderedQuantity: qty, unitCostPaise, taxRatePct: tax, discountPaise })
    }
    if (!out.length) { setFormError('Add at least one purchase line.'); return null }
    return out
  }
  async function saveDraft() {
    if (!activeShopId || pending) return
    setFormError(''); const items = parsedItems(); if (!items) return
    if (supplierId !== 'none' && !suppliers.some((supplier) => supplier._id === supplierId)) { setFormError('Choose an active supplier.'); return }
    if (invoice.length > 100 || notes.length > 1000) { setFormError('Invoice number must be at most 100 characters and notes at most 1000 characters.'); return }
    const body: PurchaseInput = { supplierId: supplierId === 'none' ? null : supplierId, invoiceNumber: invoice.trim() || undefined, purchaseDate: date ? new Date(`${date}T12:00:00`).toISOString() : undefined, taxMode, items, notes: notes.trim() || undefined }
    setPending(true)
    try {
      const saved = editing ? await updatePurchase(activeShopId, editing._id, body) : await createPurchase(activeShopId, body)
      success(editing ? 'Draft updated.' : 'Purchase draft created.')
      setDialog(null)
      if (!editing) navigate(`/purchases/${saved._id}`)
      else { await loadDetail() }
    } catch (reason) { const message = reason instanceof AuthError && reason.validationMessages.length ? reason.validationMessages.join(' ') : purchaseErrorMessage(reason); setFormError(message); failure(message) }
    finally { setPending(false) }
  }

  async function mutate(action: () => Promise<unknown>, message: string) {
    if (pending) return
    setPending(true)
    try { await action(); success(message); await Promise.all([loadDetail(), loadList()]) }
    catch (reason) { failure(purchaseErrorMessage(reason)); setError(purchaseErrorMessage(reason)); if (reason instanceof AuthError && reason.status === 409) await loadDetail() }
    finally { setPending(false) }
  }
  async function confirm() { if (!activeShopId || !detail) return; if (!window.confirm('Confirm this purchase draft? Stock changes only when receiving is recorded.')) return; await mutate(() => confirmPurchase(activeShopId, detail._id), 'Purchase confirmed.') }
  async function cancel() { if (!activeShopId || !detail) return; if (!window.confirm('Cancel this purchase? This cannot be undone.')) return; await mutate(() => cancelPurchase(activeShopId, detail._id), 'Purchase cancelled.') }
  async function pay() {
    if (!activeShopId || !detail || pending) return
    setPending(true)
    try { await recordPurchasePayment(activeShopId, detail._id, { method: paymentMethod, paymentDate: paymentDate ? new Date(`${paymentDate}T12:00:00`).toISOString() : undefined, paymentReference: paymentReference.trim() || undefined }); success('Purchase payment recorded.'); setDialog(null); await loadDetail() }
    catch (reason) { const message = purchaseErrorMessage(reason); setFormError(message); failure(message); if (reason instanceof AuthError && reason.status === 409) await loadDetail() }
    finally { setPending(false) }
  }
  async function receive() {
    if (!activeShopId || !detail || pending) return
    const items = detail.items.flatMap((item) => { const quantity = parseQty(receiveLines[item._id] ?? '0'); return quantity && quantity > 0 ? [{ purchaseItemId: item._id, quantity }] : [] })
    if (!items.length) { setFormError('Enter at least one positive receiving quantity.'); return }
    for (const it of items) { const line = detail.items.find((item) => item._id === it.purchaseItemId)!; const remaining = line.orderedQuantity - line.receivedQuantity; if (it.quantity > remaining) { setFormError(`${line.productName}: quantity exceeds the remaining ${remaining}.`); return } }
    const payload = { items, notes: receiveNotes.trim() || undefined }
    const signature = JSON.stringify(payload)
    const idempotencyKey = retryReceive?.signature === signature ? retryReceive.key : crypto.randomUUID()
    setPending(true); setFormError('')
    try {
      const result = await receivePurchase(activeShopId, detail._id, { ...payload, idempotencyKey })
      setRetryReceive(null); setDialog(null); setReceiveLines({}); setReceiveNotes('')
      success(result.isIdempotentReplay ? 'Previous receiving operation confirmed.' : 'Stock received and inventory updated.')
      await Promise.all([loadDetail(), loadList()])
    } catch (reason) {
      setRetryReceive({ signature, key: idempotencyKey }); const message = purchaseErrorMessage(reason); setFormError(`${message} Retrying these exact quantities will reuse the same idempotency key.`); failure(message)
      if (reason instanceof AuthError && (reason.status === 409 || reason.status === 0)) await loadDetail()
    } finally { setPending(false) }
  }
  async function upload(file?: File) {
    if (!activeShopId || !detail || !file || pending) return
    if (file.size > 10 * 1024 * 1024) { setError('Files must be 10 MiB or smaller.'); return }
    setPending(true)
    try { await uploadAttachment(activeShopId, detail._id, file, fileCategory); success('Attachment uploaded.'); await Promise.all([loadDetail(), loadList()]) }
    catch (reason) { const message = purchaseErrorMessage(reason); setError(message); failure(message) }
    finally { setPending(false) }
  }
  async function download(attachment: Attachment) {
    if (!activeShopId || !detail) return
    try { const result = await getAttachmentDownload(activeShopId, detail._id, attachment.id); window.open(result.downloadUrl, '_blank', 'noopener,noreferrer') }
    catch (reason) { failure(purchaseErrorMessage(reason)) }
  }
  async function removeAttachment(attachment: Attachment) {
    if (!activeShopId || !detail || pending || !window.confirm(`Delete ${attachment.originalName}?`)) return
    setFailedDeleteId(attachment.id); setFailedDeleteAttachment(attachment); setPending(true)
    try { await deleteAttachment(activeShopId, detail._id, attachment.id); success('Attachment deleted.'); setFailedDeleteId(null); setFailedDeleteAttachment(null); await Promise.all([loadDetail(), loadList()]) }
    catch (reason) { failure(`${purchaseErrorMessage(reason)} Use Retry deletion to resume cleanup.`); setError(purchaseErrorMessage(reason)) }
    finally { setPending(false) }
  }

  if (!activeShopId) return <><PageHeader title={purchaseId ? 'Purchase details' : 'Purchases'} /><EmptyState title="No shop selected" body="Select an accessible shop to view purchases." /></>
  if (!canView) return <><PageHeader title="Purchases" /><ErrorState title="Access denied" body="Your active shop role does not have purchase-management permissions." /></>
  if (loading && (purchaseId ? !detail : rows.length === 0)) return <><PageHeader title={purchaseId ? 'Purchase details' : 'Purchases'} /><LoadingBlock label="Loading purchases" /></>
  if (purchaseId) {
    if (error && !detail) return <><PageHeader title="Purchase details" actions={<Button variant="outline" asChild><Link to="/purchases"><ArrowLeft /> Purchases</Link></Button>} /><ErrorState title="Could not load purchase" body={error} /><Button variant="outline" onClick={() => void loadDetail()}><RefreshCw /> Retry</Button></>
    if (!detail) return null
    const isDraft = detail.status === 'draft'
    const receivable = detail.status === 'confirmed' || detail.status === 'partially_received'
    const paid = detail.payment.status === 'paid'
    const createdById = typeof detail.createdBy === 'object' ? detail.createdBy._id : detail.createdBy
    const mayCancel = !paid && (detail.status === 'draft' || detail.status === 'confirmed') && (role !== 'manager' || detail.status === 'draft' && createdById === user?.id)
    return <>
      <PageHeader title={detail.invoiceNumber ? `Purchase · ${detail.invoiceNumber}` : 'Purchase details'} description={`Created ${formatWhen(detail.createdAt)} · Updated ${formatWhen(detail.updatedAt)}`} actions={<Button variant="outline" asChild><Link to="/purchases"><ArrowLeft /> Purchases</Link></Button>} />
      {error ? <ErrorState title="A request failed" body={error} /> : null}{referenceError ? <ErrorState title="Could not load purchase form data" body={referenceError} /> : null}
      <section className="grid gap-4 rounded-card border border-border bg-card p-4 md:grid-cols-3"><div><p className="text-xs text-muted-foreground">Status</p><p className="mt-1 font-medium">{statusText[detail.status]}</p></div><div><p className="text-xs text-muted-foreground">Supplier</p><p className="mt-1 font-medium">{(detail.supplierName ?? (detail.supplierId && typeof detail.supplierId === 'object' ? detail.supplierId.name : '')) || 'No supplier selected'}</p></div><div><p className="text-xs text-muted-foreground">Purchase date</p><p className="mt-1 font-medium">{formatWhen(detail.purchaseDate)}</p></div><div><p className="text-xs text-muted-foreground">Payment</p><p className="mt-1"><StatusBadge status={paid ? 'paid' : 'due'} />{detail.payment.method ? ` · ${detail.payment.method}` : ''}</p></div><div><p className="text-xs text-muted-foreground">Tax mode</p><p className="mt-1 font-medium">{detail.taxMode}</p></div><div><p className="text-xs text-muted-foreground">Notes</p><p className="mt-1 font-medium">{detail.notes || '—'}</p></div></section>
      <section className="grid gap-3 rounded-card border border-border bg-card p-4"><div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-semibold">Purchase lines</h2><div className="flex flex-wrap gap-2">{isDraft ? <Button variant="outline" disabled={pending} onClick={() => openEdit(detail)}>Edit draft</Button> : null}{isDraft ? <Button disabled={pending || !detail.items.length} onClick={() => void confirm()}>Confirm purchase</Button> : null}{mayCancel ? <Button variant="outline" disabled={pending} onClick={() => void cancel()}>Cancel purchase</Button> : null}{!paid && detail.grandTotalPaise > 0 && detail.status !== 'cancelled' ? <Button variant="outline" disabled={pending} onClick={() => { setFormError(''); setDialog('payment') }}>Record payment</Button> : null}{receivable ? <Button variant="outline" disabled={pending} onClick={() => { setReceiveLines(Object.fromEntries(detail.items.map((item) => [item._id, '0']))); setFormError(''); setDialog('receive') }}>Receive stock</Button> : null}</div></div>
        <Table className="stack-rows"><TableHeader><TableRow><TableHead>Product</TableHead><TableHead>SKU</TableHead><TableHead className="text-right">Ordered</TableHead><TableHead className="text-right">Received</TableHead><TableHead className="text-right">Unit cost</TableHead><TableHead className="text-right">Line total</TableHead></TableRow></TableHeader><TableBody>{detail.items.map((item) => <TableRow key={item._id}><TableCell label="Product">{item.productName}{item.variantName ? <span className="block text-xs text-muted-foreground">{item.variantName}</span> : null}</TableCell><TableCell label="SKU">{item.sku}</TableCell><TableCell label="Ordered" className="text-right">{item.orderedQuantity}</TableCell><TableCell label="Received" className="text-right">{item.receivedQuantity}<span className="block text-xs text-muted-foreground">{Math.max(0, item.orderedQuantity - item.receivedQuantity)} remaining</span></TableCell><TableCell label="Unit cost" className="text-right"><Money value={item.unitCostPaise / 100} /></TableCell><TableCell label="Line total" className="text-right"><Money value={item.lineTotalPaise / 100} /></TableCell></TableRow>)}</TableBody></Table>
        <div className="ml-auto grid w-full max-w-xs gap-1 text-right text-sm"><p>Subtotal <Money value={detail.subtotalPaise / 100} /></p><p>Discount <Money value={detail.totalDiscountPaise / 100} /></p><p>Tax <Money value={detail.totalTaxPaise / 100} /></p><p className="border-t pt-2 text-base font-bold">Total <Money value={detail.grandTotalPaise / 100} /></p></div>
      </section>
      <section className="grid gap-3 rounded-card border border-border bg-card p-4"><h2 className="font-semibold">Stock receipts</h2>{receipts.length ? receipts.map((receipt) => <article key={receipt._id} className="grid gap-2 border-b pb-3 last:border-0"><p className="text-sm font-medium">{formatWhen(receipt.receivedAt)} · {typeof receipt.receivedBy === 'object' ? receipt.receivedBy.fullName : 'Staff'}</p><ul className="text-sm text-muted-foreground">{receipt.items.map((item, index) => <li key={`${item.purchaseItemId}-${index}`}>{item.productName}{item.variantName ? ` · ${item.variantName}` : ''} × {item.quantity}</li>)}</ul>{receipt.notes ? <p className="text-sm">{receipt.notes}</p> : null}</article>) : <p className="text-sm text-muted-foreground">No stock receipts recorded.</p>}</section>
      <section className="grid gap-3 rounded-card border border-border bg-card p-4"><div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-semibold">Bill attachments ({attachments.length}/10)</h2><div className="flex flex-wrap items-end gap-2"><SelectField id="attachment-category" label="Category" value={fileCategory} onValueChange={(value) => setFileCategory(value as Attachment['category'])} options={[{ value: 'invoice', label: 'Invoice' }, { value: 'bill', label: 'Bill' }, { value: 'delivery_document', label: 'Delivery document' }, { value: 'other', label: 'Other' }]} /><label className="grid gap-1 text-sm"><span>Upload file</span><input type="file" accept=".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp" disabled={pending || attachments.length >= 10 || !canManageSuppliers} onChange={(event) => { void upload(event.target.files?.[0]); event.currentTarget.value = '' }} /></label></div></div>{attachments.map((attachment) => <div key={attachment.id} className="flex flex-wrap items-center justify-between gap-2 border-t pt-3 text-sm"><span>{attachment.originalName} · {(attachment.sizeBytes / 1024).toFixed(0)} KB · {attachment.category}</span><div className="flex gap-2"><Button size="sm" variant="outline" onClick={() => void download(attachment)}><Download /> Download</Button>{canManageSuppliers ? <Button size="sm" variant="outline" disabled={pending} onClick={() => void removeAttachment(attachment)}>{failedDeleteId === attachment.id ? 'Retry deletion' : 'Delete'}</Button> : null}</div></div>)}{failedDeleteAttachment ? <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3 text-sm"><span>Deletion pending for {failedDeleteAttachment.originalName}</span><Button size="sm" variant="outline" disabled={pending} onClick={() => void removeAttachment(failedDeleteAttachment)}>Retry deletion</Button></div> : null}{attachments.length === 0 && !failedDeleteAttachment ? <p className="text-sm text-muted-foreground">No attachments.</p> : null}</section>
      <Dialog open={dialog === 'payment'} onOpenChange={(open) => !open && setDialog(null)}><DialogContent><DialogHeader><DialogTitle>Record full payment</DialogTitle><DialogDescription>Payment and stock receiving are separate workflows. Amount recorded: ₹{(detail.grandTotalPaise / 100).toFixed(2)}.</DialogDescription></DialogHeader><div className="grid gap-3">{formError ? <p role="alert" className="text-sm text-destructive">{formError}</p> : null}<SelectField id="payment-method" label="Method" value={paymentMethod} onValueChange={(v) => setPaymentMethod(v as PurchasePaymentMethod)} options={[{ value: 'cash', label: 'Cash' }, { value: 'upi', label: 'UPI' }, { value: 'bank_transfer', label: 'Bank transfer' }, { value: 'other', label: 'Other' }]} /><TextField id="payment-date" label="Payment date" type="date" value={paymentDate} onChange={(e) => setPaymentDate(e.target.value)} /><TextField id="payment-reference" label="Payment reference (optional)" maxLength={200} value={paymentReference} onChange={(e) => setPaymentReference(e.target.value)} /></div><DialogFooter><Button variant="outline" disabled={pending} onClick={() => setDialog(null)}>Cancel</Button><Button disabled={pending} onClick={() => void pay()}>{pending ? 'Recording…' : 'Record payment'}</Button></DialogFooter></DialogContent></Dialog>
      <Dialog open={dialog === 'receive'} onOpenChange={(open) => !open && setDialog(null)}><DialogContent className="max-w-2xl"><DialogHeader><DialogTitle>Receive stock</DialogTitle><DialogDescription>Enter quantities received now. Quantities are checked against each line’s remaining amount.</DialogDescription></DialogHeader><div className="grid gap-3">{formError ? <p role="alert" className="text-sm text-destructive">{formError}</p> : null}<Button type="button" variant="outline" className="w-fit" onClick={() => setReceiveLines(Object.fromEntries(detail.items.map((item) => [item._id, String(Math.max(0, item.orderedQuantity - item.receivedQuantity))])))}>Receive all remaining</Button>{detail.items.map((item) => { const remaining = Math.max(0, item.orderedQuantity - item.receivedQuantity); return <div key={item._id} className="grid items-end gap-2 rounded-md border p-3 sm:grid-cols-[1fr_120px]"><div><p className="font-medium">{item.productName}{item.variantName ? ` · ${item.variantName}` : ''}</p><p className="text-xs text-muted-foreground">{item.receivedQuantity} received of {item.orderedQuantity} · {remaining} remaining</p></div><TextField id={`receive-${item._id}`} label="Receive now" type="number" min="0" max={remaining} step="1" value={receiveLines[item._id] ?? '0'} onChange={(e) => setReceiveLines({ ...receiveLines, [item._id]: e.target.value })} disabled={!remaining} /></div> })}<TextField id="receive-notes" label="Receiving notes (optional)" maxLength={500} value={receiveNotes} onChange={(e) => setReceiveNotes(e.target.value)} /></div><DialogFooter><Button variant="outline" disabled={pending} onClick={() => setDialog(null)}>Cancel</Button><Button disabled={pending} onClick={() => void receive()}>{pending ? 'Receiving…' : 'Record receipt'}</Button></DialogFooter></DialogContent></Dialog>
      <Dialog open={dialog === 'edit'} onOpenChange={(open) => !open && !pending && setDialog(null)}><DialogContent className="max-w-3xl"><DialogHeader><DialogTitle>{editing ? 'Edit purchase draft' : 'Create purchase draft'}</DialogTitle><DialogDescription>All totals are calculated by the backend in integer paise. Receiving stock happens only after confirmation.</DialogDescription></DialogHeader><div className="grid gap-3">{formError ? <p role="alert" className="text-sm text-destructive">{formError}</p> : null}<div className="grid gap-3 sm:grid-cols-2"><SelectField id="purchase-supplier" label="Supplier" value={supplierId} onValueChange={setSupplierId} options={[{ value: 'none', label: 'No supplier' }, ...suppliers.map((supplier) => ({ value: supplier._id, label: supplier.name }))]} /><TextField id="purchase-invoice" label="Invoice number" maxLength={100} value={invoice} onChange={(e) => setInvoice(e.target.value)} /><TextField id="purchase-date" label="Purchase date" type="date" value={date} onChange={(e) => setDate(e.target.value)} /><SelectField id="purchase-tax-mode" label="Tax mode" value={taxMode} onValueChange={(v) => setTaxMode(v as 'exclusive' | 'inclusive')} options={[{ value: 'exclusive', label: 'Tax exclusive' }, { value: 'inclusive', label: 'Tax inclusive' }]} /></div>{lines.map((line, index) => { const product = productById.get(line.productId); const variants = product?.variants.filter((variant) => variant.status === 'active') ?? []; return <div key={index} className="grid gap-3 rounded-md border p-3 sm:grid-cols-2 lg:grid-cols-3"><SelectField id={`draft-product-${index}`} label="Product" value={line.productId} onValueChange={(value) => setLines(lines.map((row, i) => i === index ? { ...newLine(value), quantity: row.quantity } : row))} options={products.map((p) => ({ value: p._id, label: `${p.name} · ${p.sku}` }))} />{product?.hasVariants ? <SelectField id={`draft-variant-${index}`} label="Variant" value={line.variantId} onValueChange={(value) => setLines(lines.map((row, i) => i === index ? { ...row, variantId: value } : row))} options={[{ value: '', label: 'Choose variant' }, ...variants.map((v) => ({ value: v._id, label: `${v.name} · ${v.sku}` }))]} /> : null}<TextField id={`draft-qty-${index}`} label="Ordered quantity" type="number" min="1" step="1" value={line.quantity} onChange={(e) => setLines(lines.map((row, i) => i === index ? { ...row, quantity: e.target.value } : row))} /><TextField id={`draft-cost-${index}`} label="Unit cost (₹)" inputMode="decimal" value={line.unitCost} onChange={(e) => setLines(lines.map((row, i) => i === index ? { ...row, unitCost: e.target.value } : row))} /><TextField id={`draft-tax-${index}`} label="Tax rate (%)" type="number" min="0" max="100" step="0.01" value={line.taxRate} onChange={(e) => setLines(lines.map((row, i) => i === index ? { ...row, taxRate: e.target.value } : row))} /><TextField id={`draft-discount-${index}`} label="Line discount (₹)" inputMode="decimal" value={line.discount} onChange={(e) => setLines(lines.map((row, i) => i === index ? { ...row, discount: e.target.value } : row))} /><Button type="button" variant="outline" disabled={lines.length === 1} onClick={() => setLines(lines.filter((_, i) => i !== index))}>Remove line</Button></div> })}<Button type="button" variant="outline" className="w-fit" onClick={() => setLines([...lines, newLine(products[0]?._id ?? '')])}><Plus /> Add line</Button><TextField id="purchase-notes" label="Notes" maxLength={1000} value={notes} onChange={(e) => setNotes(e.target.value)} /><p className="text-right text-sm font-semibold">Estimated total <Money value={draftTotal / 100} /></p></div><DialogFooter><Button variant="outline" disabled={pending} onClick={() => setDialog(null)}>Cancel</Button><Button disabled={pending} onClick={() => void saveDraft()}>{pending ? 'Saving…' : editing ? 'Save draft' : 'Create draft'}</Button></DialogFooter></DialogContent></Dialog>
    </>
  }

  return <>
    <PageHeader title="Purchases" description="Create supplier purchase drafts, track confirmation, payment, receiving and bills." actions={<div className="flex flex-wrap gap-2"><Button variant="outline" asChild><Link to="/suppliers">Manage suppliers</Link></Button><Button disabled={!products.length || Boolean(referenceError)} onClick={openCreate}><Plus /> New purchase</Button></div>} />
    {error ? <><ErrorState title="Could not load purchases" body={error} /><Button variant="outline" onClick={() => void loadList()}><RefreshCw /> Retry</Button></> : null}{referenceError ? <><ErrorState title="Could not load purchase form data" body={referenceError} /><Button variant="outline" onClick={() => void loadReferences()}><RefreshCw /> Retry</Button></> : null}{!products.length && !referenceError && !loading ? <p role="status" className="text-sm text-muted-foreground">Add an active product before creating a purchase draft.</p> : null}
    <div className="grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-5"><SelectField id="purchase-status-filter" label="Status" value={status} onValueChange={(v) => { setStatus(v as PurchaseStatus | 'all'); setPage(1) }} options={statuses} /><SelectField id="purchase-supplier-filter" label="Supplier" value={supplierFilter} onValueChange={(v) => { setSupplierFilter(v); setPage(1) }} options={[{ value: 'all', label: 'All suppliers' }, ...suppliers.map((s) => ({ value: s._id, label: s.name }))]} /><TextField id="purchases-from" label="From date" type="date" value={from} onChange={(e) => { setFrom(e.target.value); setPage(1) }} /><TextField id="purchases-to" label="To date" type="date" value={to} onChange={(e) => { setTo(e.target.value); setPage(1) }} /><Button variant="outline" onClick={() => { setStatus('all'); setSupplierFilter('all'); setFrom(''); setTo(''); setPage(1) }}>Clear filters</Button></div>
    {!error && rows.length === 0 ? <EmptyState title="No purchases found" body="Create a draft to begin a purchase order." /> : null}
    {rows.length ? <Table className="stack-rows"><TableHeader><TableRow><TableHead>Invoice</TableHead><TableHead>Supplier</TableHead><TableHead>Date</TableHead><TableHead>Status</TableHead><TableHead>Payment</TableHead><TableHead className="text-right">Total</TableHead><TableHead>Details</TableHead></TableRow></TableHeader><TableBody>{rows.map((purchase) => <TableRow key={purchase._id}><TableCell label="Invoice">{purchase.invoiceNumber || 'No invoice'}</TableCell><TableCell label="Supplier">{(purchase.supplierName ?? (purchase.supplierId && typeof purchase.supplierId === 'object' ? purchase.supplierId.name : '')) || '—'}</TableCell><TableCell label="Date">{formatWhen(purchase.purchaseDate)}</TableCell><TableCell label="Status"><span className="text-sm">{statusText[purchase.status]}</span></TableCell><TableCell label="Payment"><StatusBadge status={purchase.payment.status === 'paid' ? 'paid' : purchase.payment.status === 'partial' ? 'partial' : 'due'} /></TableCell><TableCell label="Total" className="text-right"><Money value={purchase.grandTotalPaise / 100} /></TableCell><TableCell label="Details"><Button variant="outline" size="sm" asChild><Link to={`/purchases/${purchase._id}`}>View</Link></Button></TableCell></TableRow>)}</TableBody></Table> : null}
    <PaginationBar page={page} pageCount={pages} total={total} onPage={setPage} />
    <Dialog open={dialog === 'edit'} onOpenChange={(open) => !open && !pending && setDialog(null)}><DialogContent className="max-w-3xl"><DialogHeader><DialogTitle>{editing ? 'Edit purchase draft' : 'Create purchase draft'}</DialogTitle><DialogDescription>Amounts are submitted as paise integers; final totals come from the backend.</DialogDescription></DialogHeader><div className="grid gap-3">{formError ? <p role="alert" className="text-sm text-destructive">{formError}</p> : null}<div className="grid gap-3 sm:grid-cols-2"><SelectField id="purchase-supplier" label="Supplier" value={supplierId} onValueChange={setSupplierId} options={[{ value: 'none', label: 'No supplier' }, ...suppliers.map((supplier) => ({ value: supplier._id, label: supplier.name }))]} /><TextField id="purchase-invoice" label="Invoice number" maxLength={100} value={invoice} onChange={(e) => setInvoice(e.target.value)} /><TextField id="purchase-date" label="Purchase date" type="date" value={date} onChange={(e) => setDate(e.target.value)} /><SelectField id="purchase-tax-mode" label="Tax mode" value={taxMode} onValueChange={(v) => setTaxMode(v as 'exclusive' | 'inclusive')} options={[{ value: 'exclusive', label: 'Tax exclusive' }, { value: 'inclusive', label: 'Tax inclusive' }]} /></div>{lines.map((line, index) => <div key={index} className="grid gap-3 rounded-md border p-3 sm:grid-cols-2 lg:grid-cols-3"><SelectField id={`purchase-product-${index}`} label="Product" value={line.productId} onValueChange={(value) => setLines(lines.map((row, i) => i === index ? { ...newLine(value), quantity: row.quantity } : row))} options={products.map((p) => ({ value: p._id, label: `${p.name} · ${p.sku}` }))} />{productById.get(line.productId)?.hasVariants ? <SelectField id={`purchase-variant-${index}`} label="Variant" value={line.variantId} onValueChange={(value) => setLines(lines.map((row, i) => i === index ? { ...row, variantId: value } : row))} options={[{ value: '', label: 'Choose variant' }, ...(productById.get(line.productId)?.variants.filter((v) => v.status === 'active').map((v) => ({ value: v._id, label: `${v.name} · ${v.sku}` })) ?? [])]} /> : null}<TextField id={`purchase-quantity-${index}`} label="Ordered quantity" type="number" min="1" step="1" value={line.quantity} onChange={(e) => setLines(lines.map((row, i) => i === index ? { ...row, quantity: e.target.value } : row))} /><TextField id={`purchase-cost-${index}`} label="Unit cost (₹)" inputMode="decimal" value={line.unitCost} onChange={(e) => setLines(lines.map((row, i) => i === index ? { ...row, unitCost: e.target.value } : row))} /><TextField id={`purchase-tax-${index}`} label="Tax rate (%)" type="number" min="0" max="100" step="0.01" value={line.taxRate} onChange={(e) => setLines(lines.map((row, i) => i === index ? { ...row, taxRate: e.target.value } : row))} /><TextField id={`purchase-discount-${index}`} label="Line discount (₹)" inputMode="decimal" value={line.discount} onChange={(e) => setLines(lines.map((row, i) => i === index ? { ...row, discount: e.target.value } : row))} /><Button type="button" variant="outline" disabled={lines.length === 1} onClick={() => setLines(lines.filter((_, i) => i !== index))}>Remove line</Button></div>)}<Button type="button" variant="outline" className="w-fit" onClick={() => setLines([...lines, newLine(products[0]?._id ?? '')])}><Plus /> Add line</Button><TextField id="purchase-notes" label="Notes" maxLength={1000} value={notes} onChange={(e) => setNotes(e.target.value)} /><p className="text-right text-sm font-semibold">Estimated total <Money value={draftTotal / 100} /></p></div><DialogFooter><Button variant="outline" disabled={pending} onClick={() => setDialog(null)}>Cancel</Button><Button disabled={pending} onClick={() => void saveDraft()}>{pending ? 'Saving…' : 'Create draft'}</Button></DialogFooter></DialogContent></Dialog>
  </>
}
