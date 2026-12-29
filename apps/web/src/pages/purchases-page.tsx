import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, Download, Plus, RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { EmptyState, ErrorState, LoadingBlock, Money, PageHeader, PaginationBar, SelectField, StatusBadge, TextField } from '@/components/shared/common'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useShopManagement } from '@/context/shop-context'
import { useAuth } from '@/context/auth-context'
import { parseAmount, parseQty, rupeesToPaise, formatWhen } from '@/lib/format'
import { normalizeOptionalTextForCreate, normalizeOptionalTextForUpdate } from '@/lib/optional-text'
import { success, failure } from '@/lib/toast'
import { listProducts, type ProductRecord } from '@/services/product-service'
import { AuthError } from '@/services/auth-service'
import {
  acquireReceiveLock, canonicalReceiveSignature, clearPendingReceiveIfCurrent, isPendingReceiveRecordSubmittable, isReceiveLockSupported,
  pendingReceiveStorageKey, readPendingReceiveState, reconcileAndClearPendingReceive,
  reconcilePendingReceive, resolveReceiveAttempt, shouldRetainPendingAfterError, writePendingReceiveIfCurrent,
  type PendingReceiveOperation, type PendingReceivePreservationReason, type PendingReceiveRecord, type ReceiveLockHandle,
} from '@/lib/receive-idempotency'
import { resolveSupplierAccess, supplierScopeKey, type ShopSelectionToken } from '@/lib/supplier-safety'
import {
  cancelPurchase, confirmPurchase, createPurchase, deleteAttachment, getAttachmentDownload, getPurchase,
  listAttachments, listPurchaseReceipts, listPurchases, purchaseErrorMessage, receivePurchase, recordPurchasePayment,
  updatePurchase, uploadAttachment, type Attachment, type Purchase, type PurchaseInput, type PurchaseItemInput,
  type PurchasePaymentMethod, type PurchaseReceipt, type PurchaseStatus, type PurchaseUpdateInput, type Supplier, listSuppliers,
} from '@/services/purchase-service'

const pageSize = 20
type DraftLine = { productId: string; variantId: string; quantity: string; unitCost: string; taxRate: string; discount: string }
type ReceiveDialogBaseline = { operation: PendingReceiveOperation | null }
type DraftOperationBaseline = { seq: number }
const newLine = (productId = ''): DraftLine => ({ productId, variantId: '', quantity: '1', unitCost: '', taxRate: '0', discount: '0' })
const statuses: { value: PurchaseStatus | 'all'; label: string }[] = [
  { value: 'all', label: 'All statuses' }, { value: 'draft', label: 'Draft' }, { value: 'confirmed', label: 'Confirmed' },
  { value: 'partially_received', label: 'Partially received' }, { value: 'received', label: 'Received' }, { value: 'cancelled', label: 'Cancelled' },
]
const statusText: Record<PurchaseStatus, string> = { draft: 'Draft', confirmed: 'Confirmed', partially_received: 'Partially received', received: 'Received', cancelled: 'Cancelled' }

export function PurchasesPage() {
  const { purchaseId } = useParams()
  const navigate = useNavigate()
  const { user, loading: authLoading, sessionKey: authSessionKey } = useAuth()
  const {
    accountId: membershipAccountId,
    sessionKey: membershipSessionKey,
    membershipValid,
    activeShopId,
    selectionVersion,
    captureSelection,
    isSelectionCurrent,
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
  const canView = access.status === 'allowed'
  const accessKey = access.status === 'allowed' ? `${supplierScopeKey(access.scope)}:${authSessionKey}:${selectionVersion}` : ''
  const authorizedShopId = access.status === 'allowed' ? access.scope.shopId : null
  const authorizedUserId = access.status === 'allowed' ? access.scope.userId : null
  const role = access.status === 'allowed' ? access.scope.role : undefined
  const canManageSuppliers = access.status === 'allowed' && access.canManage
  const [prevAccessKey, setPrevAccessKey] = useState(accessKey)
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
  const [pendingReceive, setPendingReceive] = useState<PendingReceiveOperation | null>(null)
  const [pendingRecordIssue, setPendingRecordIssue] = useState<'recovered' | 'blocked' | 'inaccessible' | null>(null)
  const [verifyingPending, setVerifyingPending] = useState(false)
  const submitLockRef = useRef<symbol | null>(null)
  const draftSubmitLockRef = useRef<symbol | null>(null)
  const draftBaselineRef = useRef<DraftOperationBaseline | null>(null)
  const draftOperationSeqRef = useRef(0)
  const receiveBaselineRef = useRef<ReceiveDialogBaseline | null>(null)
  const receiveLockRef = useRef<ReceiveLockHandle | null>(null)
  const receiveLockRequestRef = useRef<symbol | null>(null)
  const mountedRef = useRef(true)
  const listSeqRef = useRef(0)
  const refsSeqRef = useRef(0)
  const detailSeqRef = useRef(0)
  const activeContextRef = useRef({ userId: '', shopId: '', purchaseId: purchaseId ?? '', accessKey: '', selection: null as ShopSelectionToken | null })
  useLayoutEffect(() => {
    activeContextRef.current = {
      userId: authorizedUserId ?? '',
      shopId: authorizedShopId ?? '',
      purchaseId: purchaseId ?? '',
      accessKey,
      selection: captureSelection(),
    }
  })
  const [failedDeleteId, setFailedDeleteId] = useState<string | null>(null)
  const [failedDeleteAttachment, setFailedDeleteAttachment] = useState<Attachment | null>(null)

  // NEW-01-D2: when the authorized workspace (accessKey covers user, shop,
  // auth session and selection version) changes, reset list query state
  // synchronously during render (React's adjust-state-during-render pattern).
  // The first list request for the new shop therefore uses default
  // filters/page instead of carrying the previous shop's query, and
  // previous-shop rows are cleared before commit so they cannot render
  // under the new workspace. Same-workspace navigation and filter edits
  // never change accessKey, so they are untouched; membership gates and
  // stale-response ownership below are unchanged.
  if (prevAccessKey !== accessKey) {
    setPrevAccessKey(accessKey)
    setRows([]); setTotal(0); setPages(1); setPage(1)
    setStatus('all'); setSupplierFilter('all'); setFrom(''); setTo('')
    setLoading(true); setError('')
  }

  function releaseReceiveLock(expected?: ReceiveLockHandle | null) {
    const handle = receiveLockRef.current
    if (expected !== undefined && handle !== expected) return
    receiveLockRef.current = null
    handle?.release()
  }
  function setReceiveBaseline(operation: PendingReceiveOperation | null) {
    receiveBaselineRef.current = { operation }
  }
  function invalidateReceiveBaseline(expected?: ReceiveDialogBaseline) {
    if (!expected || receiveBaselineRef.current === expected) receiveBaselineRef.current = null
  }
  function updateReceiveBaselineOperation(expected: ReceiveDialogBaseline, operation: PendingReceiveOperation | null) {
    if (receiveBaselineRef.current !== expected) return false
    expected.operation = operation
    return true
  }
  function applyPendingRecord(record: PendingReceiveRecord) {
    if (record.status === 'valid') { setPendingReceive(record.operation); setPendingRecordIssue(null); return }
    if (record.status === 'corrupted') {
      if (record.recovered) { setPendingReceive(record.recovered); setPendingRecordIssue('recovered') }
      else { setPendingReceive(null); setPendingRecordIssue('blocked') }
      return
    }
    if (record.status === 'inaccessible') { setPendingReceive(null); setPendingRecordIssue('inaccessible'); return }
    setPendingReceive(null); setPendingRecordIssue(null)
  }
  function applyPreservedPendingRecord(reason: PendingReceivePreservationReason, userId: string, shopId: string, purchaseId: string) {
    applyPendingRecord(readPendingReceiveState(userId, shopId, purchaseId))
    if (reason === 'record_unreadable') setPendingRecordIssue('blocked')
    else if (reason === 'storage_failure') setPendingRecordIssue('inaccessible')
  }
  function preservedPendingMessage(reason: PendingReceivePreservationReason) {
    if (reason === 'record_changed') return 'The pending receiving operation changed in another tab. The newer operation was kept; review it before recording another receipt.'
    if (reason === 'record_unreadable') return 'The pending receiving operation could not be safely read, so it was kept. Do not clear browser storage; contact support.'
    return 'The pending receiving operation could not be safely archived or cleared, so it was kept. Allow site storage and retry.'
  }
  function handlePreservedPendingRecord(reason: PendingReceivePreservationReason, userId: string, shopId: string, purchaseId: string) {
    applyPreservedPendingRecord(reason, userId, shopId, purchaseId)
    const message = preservedPendingMessage(reason)
    setFormError(message); failure(message)
    return message
  }
  function reconcileMessage(outcome: Exclude<ReturnType<typeof reconcilePendingReceive>, 'unresolved'>, subject: 'previous' | 'this') {
    if (outcome === 'committed_with_different_items') return subject === 'previous'
      ? 'A previous receiving operation for this key was recorded with different quantities. Review the stock receipts below.'
      : 'This receiving operation was already recorded with different quantities. Review the stock receipts below.'
    if (outcome === 'committed_unverified_items') return subject === 'previous'
      ? 'A previous receiving operation was recorded, but its item quantities could not be verified from the receipt. Review the stock receipts below before recording another receipt.'
      : 'This receiving operation was already recorded, but its item quantities could not be verified from the receipt. Review the stock receipts below before recording another receipt.'
    return 'Previous receiving operation confirmed from server receipts.'
  }
  function isCurrentWorkspace(userId: string, shopId: string) {
    const current = activeContextRef.current
    return Boolean(accessKey)
      && current.accessKey === accessKey
      && current.userId === userId
      && current.shopId === shopId
      && isSelectionCurrent(current.selection)
  }
  function isCurrentContext(userId: string, shopId: string, targetPurchaseId: string) {
    return isCurrentWorkspace(userId, shopId) && activeContextRef.current.purchaseId === targetPurchaseId
  }
  async function loadList() {
    const targetUserId = authorizedUserId ?? ''
    const targetShopId = authorizedShopId ?? ''
    if (!canView || !targetUserId || !targetShopId || !isCurrentWorkspace(targetUserId, targetShopId)) return
    const seq = ++listSeqRef.current
    invalidateReceiveBaseline()
    releaseReceiveLock()
    setPendingReceive(null); setPendingRecordIssue(null); setReceiveLines({}); setReceiveNotes('')
    setDialog((current) => (current === 'receive' ? null : current))
    setRows([])
    setLoading(true); setError('')
    const isCurrent = () => isCurrentWorkspace(targetUserId, targetShopId)
    let clamped = false
    try {
      const result = await listPurchases(targetShopId, { status, supplierId: supplierFilter, from: from || undefined, to: to || undefined, page, limit: pageSize })
      if (seq !== listSeqRef.current || !isCurrent()) return
      if (page > result.totalPages) {
        // NEW-01-D1: out-of-range page after the list shrank. Do not render
        // its empty rows as genuine zero data; move to the last valid page
        // and let the effect issue one bounded corrective fetch. The
        // clamped page satisfies page <= totalPages, so this terminates.
        clamped = true
        setTotal(result.total); setPages(result.totalPages); setPage(Math.max(1, result.totalPages))
        return
      }
      setRows(result.purchases); setTotal(result.total); setPages(result.totalPages)
    } catch (reason) { if (seq === listSeqRef.current && isCurrent()) setError(purchaseErrorMessage(reason)) }
    finally { if (!clamped && seq === listSeqRef.current && isCurrent()) setLoading(false) }
  }
  async function syncPurchaseAndReceipts(shopId: string, targetPurchaseId: string, userId: string, pendingOp: PendingReceiveOperation | null, baseline: ReceiveDialogBaseline) {
    if (!isCurrentContext(userId, shopId, targetPurchaseId)) return 'stale' as const
    const [purchase, history] = await Promise.all([getPurchase(shopId, targetPurchaseId), listPurchaseReceipts(shopId, targetPurchaseId)])
    if (!isCurrentContext(userId, shopId, targetPurchaseId) || receiveBaselineRef.current !== baseline) return 'stale' as const
    setDetail(purchase); setReceipts(history)
    if (pendingOp) {
      const result = reconcileAndClearPendingReceive({
        userId, shopId, purchaseId: targetPurchaseId, expected: pendingOp, receipts: history,
      })
      if (result.status === 'unresolved') return 'unresolved' as const
      if (result.status === 'preserved') {
        handlePreservedPendingRecord(result.reason, userId, shopId, targetPurchaseId)
        return 'stale' as const
      }
      invalidateReceiveBaseline(baseline)
      setPendingReceive(null); setPendingRecordIssue(null); setDialog(null); setReceiveLines({}); setReceiveNotes(''); setFormError('')
      success(reconcileMessage(result.outcome, 'this'))
      await loadList()
      return result.outcome
    }
    return 'unresolved' as const
  }
  async function loadDetail() {
    const targetUserId = authorizedUserId ?? ''
    const targetShopId = authorizedShopId ?? ''
    const targetPurchaseId = purchaseId ?? ''
    if (!canView || !targetUserId || !targetShopId || !targetPurchaseId || !isCurrentContext(targetUserId, targetShopId, targetPurchaseId)) return
    const seq = ++detailSeqRef.current
    invalidateReceiveBaseline()
    releaseReceiveLock()
    setDialog((current) => (current === 'receive' ? null : current))
    setDetail(null); setReceipts([]); setAttachments([])
    setLoading(true); setError('')
    const isCurrent = () => isCurrentContext(targetUserId, targetShopId, targetPurchaseId)
    try {
      const [purchase, history, files] = await Promise.all([getPurchase(targetShopId, targetPurchaseId), listPurchaseReceipts(targetShopId, targetPurchaseId), listAttachments(targetShopId, targetPurchaseId)])
      if (seq !== detailSeqRef.current || !isCurrent()) return
      setDetail(purchase); setReceipts(history); setAttachments(files)
      const record: PendingReceiveRecord = targetUserId ? readPendingReceiveState(targetUserId, targetShopId, targetPurchaseId) : { status: 'missing' }
      applyPendingRecord(record)
      if (!isPendingReceiveRecordSubmittable(record)) return
      const pendingOp = record.status === 'valid' ? record.operation : record.status === 'corrupted' ? record.recovered : null
      if (!pendingOp) return
      const result = reconcileAndClearPendingReceive({
        userId: targetUserId, shopId: targetShopId, purchaseId: targetPurchaseId, expected: pendingOp, receipts: history,
      })
      if (result.status === 'unresolved') { setPendingReceive(pendingOp); return }
      if (result.status === 'preserved') { handlePreservedPendingRecord(result.reason, targetUserId, targetShopId, targetPurchaseId); return }
      setPendingReceive(null); setPendingRecordIssue(null)
      success(reconcileMessage(result.outcome, 'previous'))
    } catch (reason) { if (seq === detailSeqRef.current && isCurrent()) { setError(purchaseErrorMessage(reason)); setDetail(null) } }
    finally { if (seq === detailSeqRef.current && isCurrent()) setLoading(false) }
  }
  async function loadReferences() {
    const targetUserId = authorizedUserId ?? ''
    const targetShopId = authorizedShopId ?? ''
    if (!canView || !targetUserId || !targetShopId || !isCurrentWorkspace(targetUserId, targetShopId)) return
    const seq = ++refsSeqRef.current
    setReferenceError(''); setSuppliers([]); setProducts([])
    const isCurrent = () => isCurrentWorkspace(targetUserId, targetShopId)
    try {
      const [supplierResult, productResult] = await Promise.all([listSuppliers(targetShopId, { status: 'active', limit: 100 }), listProducts(targetShopId, { status: 'active', limit: 100 })])
      if (seq !== refsSeqRef.current || !isCurrent()) return
      setSuppliers(supplierResult.suppliers); setProducts(productResult.products)
    } catch (reason) { if (seq === refsSeqRef.current && isCurrent()) setReferenceError(purchaseErrorMessage(reason)) }
  }
  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      activeContextRef.current = { userId: '', shopId: '', purchaseId: '', accessKey: '', selection: null }
      listSeqRef.current += 1
      refsSeqRef.current += 1
      detailSeqRef.current += 1
      submitLockRef.current = null
      draftSubmitLockRef.current = null
      draftBaselineRef.current = null
      receiveLockRequestRef.current = null
      invalidateReceiveBaseline()
      releaseReceiveLock()
    }
  }, [])
  useEffect(() => {
    listSeqRef.current += 1
    refsSeqRef.current += 1
    detailSeqRef.current += 1
    submitLockRef.current = null
    draftSubmitLockRef.current = null
    draftBaselineRef.current = null
    receiveLockRequestRef.current = null
    invalidateReceiveBaseline()
    releaseReceiveLock()
    setPending(false)
    setVerifyingPending(false)
  }, [accessKey, purchaseId])
  useEffect(() => {
    if (accessKey) return
    setRows([]); setSuppliers([]); setProducts([])
    setTotal(0); setPages(1); setPage(1)
    setStatus('all'); setSupplierFilter('all'); setFrom(''); setTo('')
    setLoading(false); setError(''); setReferenceError('')
    setDetail(null); setReceipts([]); setAttachments([])
    setDialog(null); setEditing(null); setFormError('')
    setPending(false); setPendingReceive(null); setPendingRecordIssue(null); setVerifyingPending(false)
    setFailedDeleteId(null); setFailedDeleteAttachment(null)
    setReceiveLines({}); setReceiveNotes(''); setLines([newLine()]); setSupplierId('none'); setInvoice(''); setNotes('')
  }, [accessKey])
  useEffect(() => { void loadReferences() }, [accessKey, authorizedShopId])
  useEffect(() => { if (purchaseId) void loadDetail(); else { setDetail(null); void loadList() } }, [accessKey, authorizedShopId, purchaseId, status, supplierFilter, from, to, page])
  useEffect(() => {
    const userId = authorizedUserId ?? ''
    const shopId = authorizedShopId ?? ''
    if (!accessKey || !userId || !shopId || !purchaseId) return
    const key = pendingReceiveStorageKey(userId, shopId, purchaseId)
    if (!key) return
    const targetPurchaseId = purchaseId
    function onStorage(event: StorageEvent) {
      if (event.key !== null && event.key !== key) return
      applyPendingRecord(readPendingReceiveState(userId, shopId, targetPurchaseId))
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [accessKey, authorizedUserId, authorizedShopId, purchaseId])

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
    const operationUserId = authorizedUserId
    const operationShopId = authorizedShopId
    const targetPurchaseId = purchaseId ?? ''
    // Synchronous lock (G1): acquired before the first await, so rapid
    // double-submits before React re-renders cannot both pass. The pending
    // state check remains as the post-render guard.
    if (!operationUserId || !operationShopId || pending || draftSubmitLockRef.current || !isCurrentContext(operationUserId, operationShopId, targetPurchaseId)) return
    setFormError(''); const items = parsedItems(); if (!items) return
    if (supplierId !== 'none' && !suppliers.some((supplier) => supplier._id === supplierId)) { setFormError('Choose an active supplier.'); return }
    if (invoice.length > 100 || notes.length > 1000) { setFormError('Invoice number must be at most 100 characters and notes at most 1000 characters.'); return }
    const common = { supplierId: supplierId === 'none' ? null : supplierId, purchaseDate: date ? new Date(`${date}T12:00:00`).toISOString() : undefined, taxMode, items }
    const createBody: PurchaseInput = { ...common, invoiceNumber: normalizeOptionalTextForCreate(invoice), notes: normalizeOptionalTextForCreate(notes) }
    const updateBody: PurchaseUpdateInput = { ...common, invoiceNumber: normalizeOptionalTextForUpdate(invoice), notes: normalizeOptionalTextForUpdate(notes) }
    // Monotonic operation baseline (G2): identity-bound to this submit and
    // invalidated by workspace/route/membership changes and unmount, so an
    // older operation cannot resurrect after returning to identical IDs.
    // Client-side suppression only — an ignored response may still have
    // committed server-side; it is never treated as rolled back.
    const baseline: DraftOperationBaseline = { seq: ++draftOperationSeqRef.current }
    const lock = Symbol('draft-submit')
    draftSubmitLockRef.current = lock
    draftBaselineRef.current = baseline
    const isCurrent = () => draftBaselineRef.current === baseline && isCurrentContext(operationUserId, operationShopId, targetPurchaseId)
    setPending(true)
    try {
      const saved = editing ? await updatePurchase(operationShopId, editing._id, updateBody) : await createPurchase(operationShopId, createBody)
      if (!isCurrent()) return
      success(editing ? 'Draft updated.' : 'Purchase draft created.')
      setDialog(null)
      if (!editing) navigate(`/purchases/${saved._id}`)
      else { await loadDetail() }
    } catch (reason) {
      if (!isCurrent()) return
      const message = reason instanceof AuthError && reason.validationMessages.length ? reason.validationMessages.join(' ') : purchaseErrorMessage(reason)
      setFormError(message); failure(message)
    }
    finally {
      // Identity-guarded cleanup: only the owning operation may clear its
      // baseline, lock and pending state; a stale completion must never
      // disturb a newer operation.
      if (draftBaselineRef.current === baseline) {
        draftBaselineRef.current = null
        if (draftSubmitLockRef.current === lock) draftSubmitLockRef.current = null
        if (isCurrentContext(operationUserId, operationShopId, targetPurchaseId)) setPending(false)
      }
    }
  }

  async function mutate(action: (shopId: string) => Promise<unknown>, message: string) {
    const operationUserId = authorizedUserId
    const operationShopId = authorizedShopId
    const targetPurchaseId = purchaseId ?? ''
    if (!operationUserId || !operationShopId || pending || !isCurrentContext(operationUserId, operationShopId, targetPurchaseId)) return
    const isCurrent = () => isCurrentContext(operationUserId, operationShopId, targetPurchaseId)
    setPending(true)
    try {
      await action(operationShopId)
      if (!isCurrent()) return
      success(message)
      await Promise.all([loadDetail(), loadList()])
    } catch (reason) {
      if (!isCurrent()) return
      failure(purchaseErrorMessage(reason)); setError(purchaseErrorMessage(reason))
      if (reason instanceof AuthError && reason.status === 409) await loadDetail()
    }
    finally { if (isCurrent()) setPending(false) }
  }
  async function confirm() { if (!authorizedShopId || !detail || !accessKey) return; if (!window.confirm('Confirm this purchase draft? Stock changes only when receiving is recorded.')) return; await mutate((shopId) => confirmPurchase(shopId, detail._id), 'Purchase confirmed.') }
  async function cancel() { if (!authorizedShopId || !detail || !accessKey) return; if (!window.confirm('Cancel this purchase? This cannot be undone.')) return; await mutate((shopId) => cancelPurchase(shopId, detail._id), 'Purchase cancelled.') }
  async function pay() {
    const operationUserId = authorizedUserId
    const operationShopId = authorizedShopId
    const targetPurchaseId = purchaseId ?? ''
    if (!operationUserId || !operationShopId || !detail || pending || !isCurrentContext(operationUserId, operationShopId, targetPurchaseId)) return
    const isCurrent = () => isCurrentContext(operationUserId, operationShopId, targetPurchaseId)
    setPending(true)
    try {
      await recordPurchasePayment(operationShopId, detail._id, { method: paymentMethod, paymentDate: paymentDate ? new Date(`${paymentDate}T12:00:00`).toISOString() : undefined, paymentReference: paymentReference.trim() || undefined })
      if (!isCurrent()) return
      success('Purchase payment recorded.'); setDialog(null); await loadDetail()
    }
    catch (reason) {
      if (!isCurrent()) return
      const message = purchaseErrorMessage(reason); setFormError(message); failure(message)
      if (reason instanceof AuthError && reason.status === 409) await loadDetail()
    }
    finally { if (isCurrent()) setPending(false) }
  }
  function buildReceiveLinesFromPending(purchase: Purchase, pendingOp: PendingReceiveOperation | null) {
    const pendingMap = new Map(pendingOp?.items.map((item) => [item.purchaseItemId, String(item.quantity)]) ?? [])
    return Object.fromEntries(purchase.items.map((item) => [item._id, pendingMap.get(item._id) ?? '0']))
  }
  function closeReceiveDialog() {
    if (pending || submitLockRef.current) return
    invalidateReceiveBaseline()
    setDialog(null)
    releaseReceiveLock()
  }
  async function openReceiveDialog() {
    if (receiveLockRequestRef.current) return
    const userId = authorizedUserId ?? ''
    const shopId = authorizedShopId ?? ''
    const target = detail
    if (!userId || !shopId || !accessKey || !target || pending || !isCurrentContext(userId, shopId, target._id)) return
    const lockRequest = Symbol('receive-lock-request')
    invalidateReceiveBaseline()
    if (!isReceiveLockSupported()) {
      failure('This browser cannot safely coordinate stock receiving across tabs. Use a current browser over HTTPS or localhost.')
      return
    }
    receiveLockRequestRef.current = lockRequest
    try {
      const result = await acquireReceiveLock({ shopId, purchaseId: target._id })
      if (!mountedRef.current || !isCurrentContext(userId, shopId, target._id)) {
        if (result.status === 'acquired') result.handle.release()
        return
      }
      if (result.status === 'busy') { failure('Another tab is already recording a receipt for this purchase. Finish or close it there.'); return }
      if (result.status === 'unsupported') { failure('This browser cannot safely coordinate stock receiving across tabs. Use a current browser over HTTPS or localhost.'); return }
      if (result.status === 'error') { failure('Could not lock receiving for this purchase. Close other SmartDukaan tabs and try again.'); return }
      receiveLockRef.current = result.handle
      const acquiredHandle = result.handle
      let freshPurchase: Purchase
      let history: PurchaseReceipt[]
      try {
        ;[freshPurchase, history] = await Promise.all([getPurchase(shopId, target._id), listPurchaseReceipts(shopId, target._id)])
      } catch (reason) {
        if (isCurrentContext(userId, shopId, target._id)) failure(purchaseErrorMessage(reason))
        releaseReceiveLock(acquiredHandle)
        return
      }
      if (!mountedRef.current || !isCurrentContext(userId, shopId, target._id)) { releaseReceiveLock(acquiredHandle); return }
      if (freshPurchase.status !== 'confirmed' && freshPurchase.status !== 'partially_received') { failure('This purchase can no longer be received.'); releaseReceiveLock(acquiredHandle); return }
      setDetail(freshPurchase); setReceipts(history)
      const record = readPendingReceiveState(userId, shopId, target._id)
      applyPendingRecord(record)
      if (!isPendingReceiveRecordSubmittable(record)) {
        failure(record.status === 'inaccessible'
          ? 'Browser storage is not accessible, so receiving is blocked to avoid duplicate stock. Allow site storage and retry.'
          : 'A previous receiving operation on this device could not be safely read. Receiving is blocked for this purchase to avoid duplicate stock. Do not clear browser storage; contact support for reconciliation.')
        releaseReceiveLock(acquiredHandle)
        return
      }
      const currentPending = record.status === 'valid' ? record.operation : record.status === 'corrupted' ? record.recovered : null
      if (currentPending) {
        const cleanup = reconcileAndClearPendingReceive({
          userId, shopId, purchaseId: target._id, expected: currentPending, receipts: history,
        })
        if (cleanup.status === 'preserved') {
          handlePreservedPendingRecord(cleanup.reason, userId, shopId, target._id)
          setReceiveLines(buildReceiveLinesFromPending(freshPurchase, null))
          releaseReceiveLock(acquiredHandle)
          return
        }
        if (cleanup.status === 'finalized') {
          setPendingReceive(null); setPendingRecordIssue(null); setFormError('')
          success(reconcileMessage(cleanup.outcome, 'previous'))
          setReceiveLines(buildReceiveLinesFromPending(freshPurchase, null))
          releaseReceiveLock(acquiredHandle)
          return
        }
      }
      setReceiveBaseline(currentPending)
      setReceiveLines(buildReceiveLinesFromPending(freshPurchase, currentPending))
      setReceiveNotes(''); setFormError(''); setDialog('receive')
    } finally {
      if (receiveLockRequestRef.current === lockRequest) receiveLockRequestRef.current = null
    }
  }
  function restorePendingQuantities() {
    const userId = authorizedUserId ?? ''
    const shopId = authorizedShopId ?? ''
    if (!userId || !shopId || !accessKey || !detail || !pendingReceive || !isCurrentContext(userId, shopId, detail._id)) return
    const record = readPendingReceiveState(userId, shopId, detail._id)
    applyPendingRecord(record)
    if (!isPendingReceiveRecordSubmittable(record)) {
      invalidateReceiveBaseline()
      const message = record.status === 'inaccessible'
        ? 'Browser storage is not accessible, so the latest pending operation cannot be reviewed. Allow site storage and reopen the dialog.'
        : 'The latest pending operation could not be safely read. Do not clear browser storage; contact support for reconciliation.'
      setFormError(message); failure(message); return
    }
    const current = record.status === 'valid' ? record.operation : record.status === 'corrupted' ? record.recovered : null
    if (!current) {
      invalidateReceiveBaseline()
      setFormError('The pending operation no longer exists. Close and reopen the receive dialog before recording a receipt.')
      return
    }
    setReceiveBaseline(current)
    setReceiveLines(buildReceiveLinesFromPending(detail, current))
    setFormError('')
  }
  async function verifyPendingWithServer() {
    const userId = authorizedUserId ?? ''
    const shopId = authorizedShopId ?? ''
    const target = detail
    const baseline = receiveBaselineRef.current
    if (!userId || !shopId || !accessKey || !target || !pendingReceive || verifyingPending || !isCurrentContext(userId, shopId, target._id)) return
    if (!baseline) {
      const message = 'This receiving session is no longer valid. Close and reopen the receive dialog to verify the pending operation.'
      setFormError(message); failure(message); return
    }
    const pendingOp = pendingReceive
    setVerifyingPending(true)
    try {
      const outcome = await syncPurchaseAndReceipts(shopId, target._id, userId, pendingOp, baseline)
      if (outcome === 'unresolved' && mountedRef.current && isCurrentContext(userId, shopId, target._id) && receiveBaselineRef.current === baseline) {
        setFormError('The server has no recorded receipt for this key yet. The original request may still be processing, so the same idempotency key is kept. Retrying these quantities is safe; do not start a separate receiving operation.')
      }
    } catch {
      if (mountedRef.current && isCurrentContext(userId, shopId, target._id) && receiveBaselineRef.current === baseline) {
        setFormError('Could not reach the server to verify receipts. The pending idempotency key is kept to prevent duplicate stock.')
      }
    } finally {
      if (isCurrentContext(userId, shopId, target._id)) setVerifyingPending(false)
    }
  }
  async function receive() {
    if (submitLockRef.current) return
    const userId = authorizedUserId ?? ''
    const shopId = authorizedShopId ?? ''
    const target = detail
    if (!userId || !shopId || !accessKey || !target || pending || !isCurrentContext(userId, shopId, target._id)) return
    const submitLock = Symbol('receive-submit')
    submitLockRef.current = submitLock
    const lockHandle = receiveLockRef.current
    try {
      if (!lockHandle || lockHandle.isReleased()) {
        const message = 'Receiving is locked for safety. Close and reopen the receive dialog to retry.'
        setFormError(message); failure(message); return
      }
      const baseline = receiveBaselineRef.current
      if (!baseline) {
        const message = 'This receiving session is no longer valid. Close and reopen the receive dialog to review the current pending operation.'
        setFormError(message); failure(message); return
      }
      const items = target.items.flatMap((item) => { const quantity = parseQty(receiveLines[item._id] ?? '0'); return quantity && quantity > 0 ? [{ purchaseItemId: item._id, quantity }] : [] })
      if (!items.length) { setFormError('Enter at least one positive receiving quantity.'); return }
      const submittedShopId = shopId; const submittedPurchaseId = target._id
      let freshPurchase: Purchase
      let history: PurchaseReceipt[]
      try {
        ;[freshPurchase, history] = await Promise.all([getPurchase(submittedShopId, submittedPurchaseId), listPurchaseReceipts(submittedShopId, submittedPurchaseId)])
      } catch (reason) {
        if (mountedRef.current && isCurrentContext(userId, submittedShopId, submittedPurchaseId)) { const message = purchaseErrorMessage(reason); setFormError(message); failure(message) }
        return
      }
      if (!mountedRef.current || !isCurrentContext(userId, submittedShopId, submittedPurchaseId)) return
      if (lockHandle.isReleased()) { setFormError('Receiving was unlocked before submission. Close and reopen the receive dialog to retry.'); return }
      if (freshPurchase.status !== 'confirmed' && freshPurchase.status !== 'partially_received') { setFormError('This purchase can no longer be received.'); return }
      setDetail(freshPurchase); setReceipts(history)
      for (const it of items) {
        const line = freshPurchase.items.find((item) => item._id === it.purchaseItemId)
        if (!line) { setFormError('A purchase line changed. Close and reopen the receive dialog.'); return }
        const remaining = line.orderedQuantity - line.receivedQuantity
        if (it.quantity > remaining) { setFormError(`${line.productName}: quantity exceeds the remaining ${remaining}.`); return }
      }
      const record = readPendingReceiveState(userId, submittedShopId, submittedPurchaseId)
      applyPendingRecord(record)
      if (!isPendingReceiveRecordSubmittable(record)) {
        const message = record.status === 'inaccessible'
          ? 'Browser storage is not accessible, so the receipt was not submitted. Allow site storage and retry.'
          : 'A previous receiving operation could not be safely read, so the receipt was not submitted. Do not clear browser storage; contact support for reconciliation.'
        setFormError(message); failure(message); return
      }
      const expectedPending = baseline.operation
      if (expectedPending) {
        const cleanup = reconcileAndClearPendingReceive({
          userId, shopId: submittedShopId, purchaseId: submittedPurchaseId, expected: expectedPending, receipts: history,
        })
        if (cleanup.status === 'preserved') {
          handlePreservedPendingRecord(cleanup.reason, userId, submittedShopId, submittedPurchaseId)
          return
        }
        if (cleanup.status === 'finalized') {
          invalidateReceiveBaseline(baseline)
          setPendingReceive(null); setPendingRecordIssue(null); setDialog(null); setReceiveLines({}); setReceiveNotes(''); setFormError('')
          success(reconcileMessage(cleanup.outcome, 'this'))
          releaseReceiveLock(lockHandle)
          await loadList()
          return
        }
      }
      if (lockHandle.isReleased()) { setFormError('Receiving was unlocked before submission. Close and reopen the receive dialog to retry.'); return }
      const resolution = resolveReceiveAttempt({ purchaseId: submittedPurchaseId, items, existingPending: expectedPending })
      const persisted = writePendingReceiveIfCurrent({
        userId, shopId: submittedShopId, purchaseId: submittedPurchaseId, expected: expectedPending, operation: resolution.operation,
      })
      if (persisted.status === 'preserved') {
        applyPreservedPendingRecord(persisted.reason, userId, submittedShopId, submittedPurchaseId)
        const message = persisted.reason === 'record_changed'
          ? 'The pending receiving operation changed in another tab, so no receipt was submitted. Review the latest pending operation or close and reopen the receive dialog before retrying.'
          : persisted.reason === 'record_unreadable'
            ? 'A previous receiving operation could not be safely read, so the receipt was not submitted. Do not clear browser storage; contact support for reconciliation.'
            : resolution.reused
              ? 'This browser could not save the updated receiving operation, so no receipt was submitted. The existing operation and idempotency key were kept. Allow site storage (or leave private browsing) and retry.'
              : 'This browser could not safely save the receiving operation, so it was not submitted. Allow site storage (or leave private browsing) and retry.'
        setFormError(message); failure(message); return
      }
      if (lockHandle.isReleased()) { setFormError('Receiving was unlocked before submission. Close and reopen the receive dialog to retry.'); return }
      if (!mountedRef.current || !isCurrentContext(userId, submittedShopId, submittedPurchaseId)) { invalidateReceiveBaseline(baseline); return }
      updateReceiveBaselineOperation(baseline, resolution.operation)
      setPendingReceive(resolution.operation); setPendingRecordIssue(null)
      setPending(true); setFormError('')
      lockHandle.beginRequest()
      try {
        const result = await receivePurchase(submittedShopId, submittedPurchaseId, { items: resolution.operation.items, notes: receiveNotes.trim() || undefined, idempotencyKey: resolution.idempotencyKey })
        if (mountedRef.current && isCurrentContext(userId, submittedShopId, submittedPurchaseId) && receiveBaselineRef.current === baseline) {
          const cleanup = clearPendingReceiveIfCurrent({
            userId, shopId: submittedShopId, purchaseId: submittedPurchaseId, expected: resolution.operation,
          })
          if (cleanup.status === 'preserved') applyPreservedPendingRecord(cleanup.reason, userId, submittedShopId, submittedPurchaseId)
          else { setPendingReceive(null); setPendingRecordIssue(null) }
          setDialog(null); setReceiveLines({}); setReceiveNotes('')
          invalidateReceiveBaseline(baseline)
          success(result.isIdempotentReplay ? 'Previous receiving operation confirmed.' : 'Stock received and inventory updated.')
          releaseReceiveLock(lockHandle)
          await Promise.all([loadDetail(), loadList()])
        } else {
          invalidateReceiveBaseline(baseline)
          releaseReceiveLock(lockHandle)
        }
      } catch (reason) {
        const status = reason instanceof AuthError ? reason.status : undefined; const message = purchaseErrorMessage(reason)
        if (!shouldRetainPendingAfterError(status, resolution.reused)) {
          const stillCurrent = mountedRef.current && isCurrentContext(userId, submittedShopId, submittedPurchaseId) && receiveBaselineRef.current === baseline
          if (!stillCurrent) {
            invalidateReceiveBaseline(baseline)
            return
          }
          const cleanup = clearPendingReceiveIfCurrent({
            userId, shopId: submittedShopId, purchaseId: submittedPurchaseId, expected: resolution.operation,
          })
          if (cleanup.status === 'preserved') applyPreservedPendingRecord(cleanup.reason, userId, submittedShopId, submittedPurchaseId)
          if (cleanup.status !== 'preserved') {
            setPendingReceive(null)
            updateReceiveBaselineOperation(baseline, null)
          }
          setFormError(message); failure(message)
          return
        }
        if (mountedRef.current && isCurrentContext(userId, submittedShopId, submittedPurchaseId)) { setFormError(`${message} The same idempotency key is kept; retrying is safe and will not create a second receipt.`); failure(message) }
        try { await syncPurchaseAndReceipts(submittedShopId, submittedPurchaseId, userId, resolution.operation, baseline) } catch { /* Keep the key until receipts prove what committed */ }
      } finally {
        if (mountedRef.current && isCurrentContext(userId, submittedShopId, submittedPurchaseId)) setPending(false)
        lockHandle.endRequest()
      }
    } finally {
      if (submitLockRef.current === submitLock) submitLockRef.current = null
    }
  }
  async function upload(file?: File) {
    const operationUserId = authorizedUserId
    const operationShopId = authorizedShopId
    const targetPurchaseId = purchaseId ?? ''
    if (!operationUserId || !operationShopId || !file || !detail || pending || !isCurrentContext(operationUserId, operationShopId, targetPurchaseId)) return
    if (file.size > 10 * 1024 * 1024) { setError('Files must be 10 MiB or smaller.'); return }
    const isCurrent = () => isCurrentContext(operationUserId, operationShopId, targetPurchaseId)
    setPending(true)
    try {
      await uploadAttachment(operationShopId, detail._id, file, fileCategory)
      if (!isCurrent()) return
      success('Attachment uploaded.')
      await Promise.all([loadDetail(), loadList()])
    }
    catch (reason) {
      if (!isCurrent()) return
      const message = purchaseErrorMessage(reason); setError(message); failure(message)
    }
    finally { if (isCurrent()) setPending(false) }
  }
  async function download(attachment: Attachment) {
    const operationUserId = authorizedUserId
    const operationShopId = authorizedShopId
    const targetPurchaseId = purchaseId ?? ''
    if (!operationUserId || !operationShopId || !detail || !isCurrentContext(operationUserId, operationShopId, targetPurchaseId)) return
    const isCurrent = () => isCurrentContext(operationUserId, operationShopId, targetPurchaseId)
    try {
      const result = await getAttachmentDownload(operationShopId, detail._id, attachment.id)
      if (!isCurrent()) return
      window.open(result.downloadUrl, '_blank', 'noopener,noreferrer')
    }
    catch (reason) { if (isCurrent()) failure(purchaseErrorMessage(reason)) }
  }
  async function removeAttachment(attachment: Attachment) {
    const operationUserId = authorizedUserId
    const operationShopId = authorizedShopId
    const targetPurchaseId = purchaseId ?? ''
    if (!operationUserId || !operationShopId || !detail || pending || !isCurrentContext(operationUserId, operationShopId, targetPurchaseId) || !window.confirm(`Delete ${attachment.originalName}?`)) return
    const isCurrent = () => isCurrentContext(operationUserId, operationShopId, targetPurchaseId)
    setFailedDeleteId(attachment.id); setFailedDeleteAttachment(attachment); setPending(true)
    try {
      await deleteAttachment(operationShopId, detail._id, attachment.id)
      if (!isCurrent()) return
      success('Attachment deleted.'); setFailedDeleteId(null); setFailedDeleteAttachment(null); await Promise.all([loadDetail(), loadList()])
    }
    catch (reason) {
      if (!isCurrent()) return
      failure(`${purchaseErrorMessage(reason)} Use Retry deletion to resume cleanup.`); setError(purchaseErrorMessage(reason))
    }
    finally { if (isCurrent()) setPending(false) }
  }

  if (access.status === 'loading') return <><PageHeader title={purchaseId ? 'Purchase details' : 'Purchases'} /><LoadingBlock label="Loading purchases" /></>
  if (access.status === 'unverified') return <><PageHeader title="Purchases" /><ErrorState title="Could not verify shop access" body={shopError ?? 'Shop membership could not be confirmed. Retry before viewing purchases.'} /><Button variant="outline" onClick={() => void refreshShops()}>Retry shop access</Button></>
  if (access.status === 'no-shop') return <><PageHeader title={purchaseId ? 'Purchase details' : 'Purchases'} /><EmptyState title="No shop selected" body="Select an accessible shop to view purchases." /></>
  if (access.status === 'denied') return <><PageHeader title="Purchases" /><ErrorState title="Access denied" body="Your active shop role does not have purchase-management permissions." /></>
  if (loading && (purchaseId ? !detail : rows.length === 0)) return <><PageHeader title={purchaseId ? 'Purchase details' : 'Purchases'} /><LoadingBlock label="Loading purchases" /></>
  if (purchaseId) {
    if (error && !detail) return <><PageHeader title="Purchase details" actions={<Button variant="outline" asChild><Link to="/purchases"><ArrowLeft /> Purchases</Link></Button>} /><ErrorState title="Could not load purchase" body={error} /><Button variant="outline" onClick={() => void loadDetail()}><RefreshCw /> Retry</Button></>
    if (!detail) return null
    const isDraft = detail.status === 'draft'
    const receivable = detail.status === 'confirmed' || detail.status === 'partially_received'
    const paid = detail.payment.status === 'paid'
    const createdById = typeof detail.createdBy === 'object' ? detail.createdBy._id : detail.createdBy
    const mayCancel = !paid && (detail.status === 'draft' || detail.status === 'confirmed') && (role !== 'manager' || detail.status === 'draft' && createdById === user?.id)
    const currentReceiveItems = detail.items.flatMap((item) => { const quantity = parseQty(receiveLines[item._id] ?? '0'); return quantity && quantity > 0 ? [{ purchaseItemId: item._id, quantity }] : [] })
    const pendingMismatch = Boolean(pendingReceive && canonicalReceiveSignature(detail._id, currentReceiveItems) !== pendingReceive.signature)
    return <>
      <PageHeader title={detail.invoiceNumber ? `Purchase · ${detail.invoiceNumber}` : 'Purchase details'} description={`Created ${formatWhen(detail.createdAt)} · Updated ${formatWhen(detail.updatedAt)}`} actions={<Button variant="outline" asChild><Link to="/purchases"><ArrowLeft /> Purchases</Link></Button>} />
      {error ? <ErrorState title="A request failed" body={error} /> : null}{referenceError ? <ErrorState title="Could not load purchase form data" body={referenceError} /> : null}
      {pendingRecordIssue === 'recovered' ? <p role="status" className="rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-sm">A previous receiving operation was recovered from a damaged local record. It will be retried with the same idempotency key to prevent duplicate stock.</p> : null}
      {pendingRecordIssue === 'blocked' ? <ErrorState title="Receiving blocked" body="A previous receiving operation on this device could not be safely read. Receiving is blocked for this purchase to avoid duplicate stock. Do not clear browser storage; contact support for reconciliation." /> : null}
      {pendingRecordIssue === 'inaccessible' ? <ErrorState title="Receiving blocked" body="Browser storage is not accessible, so receiving is blocked to avoid duplicate stock. Allow site storage (or leave private browsing) and retry." /> : null}
      <section className="grid gap-4 rounded-card border border-border bg-card p-4 md:grid-cols-3"><div><p className="text-xs text-muted-foreground">Status</p><p className="mt-1 font-medium">{statusText[detail.status]}</p></div><div><p className="text-xs text-muted-foreground">Supplier</p><p className="mt-1 font-medium">{(detail.supplierName ?? (detail.supplierId && typeof detail.supplierId === 'object' ? detail.supplierId.name : '')) || 'No supplier selected'}</p></div><div><p className="text-xs text-muted-foreground">Purchase date</p><p className="mt-1 font-medium">{formatWhen(detail.purchaseDate)}</p></div><div><p className="text-xs text-muted-foreground">Payment</p><p className="mt-1"><StatusBadge status={paid ? 'paid' : 'due'} />{detail.payment.method ? ` · ${detail.payment.method}` : ''}</p></div><div><p className="text-xs text-muted-foreground">Tax mode</p><p className="mt-1 font-medium">{detail.taxMode}</p></div><div><p className="text-xs text-muted-foreground">Notes</p><p className="mt-1 font-medium">{detail.notes || '—'}</p></div></section>
      <section className="grid gap-3 rounded-card border border-border bg-card p-4"><div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-semibold">Purchase lines</h2><div className="flex flex-wrap gap-2">{isDraft ? <Button variant="outline" disabled={pending} onClick={() => openEdit(detail)}>Edit draft</Button> : null}{isDraft ? <Button disabled={pending || !detail.items.length} onClick={() => void confirm()}>Confirm purchase</Button> : null}{mayCancel ? <Button variant="outline" disabled={pending} onClick={() => void cancel()}>Cancel purchase</Button> : null}{!paid && detail.grandTotalPaise > 0 && detail.status !== 'cancelled' ? <Button variant="outline" disabled={pending} onClick={() => { setFormError(''); setDialog('payment') }}>Record payment</Button> : null}{receivable ? <Button variant="outline" disabled={pending || pendingRecordIssue === 'blocked' || pendingRecordIssue === 'inaccessible'} onClick={() => void openReceiveDialog()}>Receive stock</Button> : null}</div></div>
        <Table className="stack-rows"><TableHeader><TableRow><TableHead>Product</TableHead><TableHead>SKU</TableHead><TableHead className="text-right">Ordered</TableHead><TableHead className="text-right">Received</TableHead><TableHead className="text-right">Unit cost</TableHead><TableHead className="text-right">Line total</TableHead></TableRow></TableHeader><TableBody>{detail.items.map((item) => <TableRow key={item._id}><TableCell label="Product">{item.productName}{item.variantName ? <span className="block text-xs text-muted-foreground">{item.variantName}</span> : null}</TableCell><TableCell label="SKU">{item.sku}</TableCell><TableCell label="Ordered" className="text-right">{item.orderedQuantity}</TableCell><TableCell label="Received" className="text-right">{item.receivedQuantity}<span className="block text-xs text-muted-foreground">{Math.max(0, item.orderedQuantity - item.receivedQuantity)} remaining</span></TableCell><TableCell label="Unit cost" className="text-right"><Money value={item.unitCostPaise / 100} /></TableCell><TableCell label="Line total" className="text-right"><Money value={item.lineTotalPaise / 100} /></TableCell></TableRow>)}</TableBody></Table>
        <div className="ml-auto grid w-full max-w-xs gap-1 text-right text-sm"><p>Subtotal <Money value={detail.subtotalPaise / 100} /></p><p>Discount <Money value={detail.totalDiscountPaise / 100} /></p><p>Tax <Money value={detail.totalTaxPaise / 100} /></p><p className="border-t pt-2 text-base font-bold">Total <Money value={detail.grandTotalPaise / 100} /></p></div>
      </section>
      <section className="grid gap-3 rounded-card border border-border bg-card p-4"><h2 className="font-semibold">Stock receipts</h2>{receipts.length ? receipts.map((receipt) => <article key={receipt._id} className="grid gap-2 border-b pb-3 last:border-0"><p className="text-sm font-medium">{formatWhen(receipt.receivedAt)} · {typeof receipt.receivedBy === 'object' ? receipt.receivedBy.fullName : 'Staff'}</p><ul className="text-sm text-muted-foreground">{receipt.items.map((item, index) => <li key={`${item.purchaseItemId}-${index}`}>{item.productName}{item.variantName ? ` · ${item.variantName}` : ''} × {item.quantity}</li>)}</ul>{receipt.notes ? <p className="text-sm">{receipt.notes}</p> : null}</article>) : <p className="text-sm text-muted-foreground">No stock receipts recorded.</p>}</section>
      <section className="grid gap-3 rounded-card border border-border bg-card p-4"><div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-semibold">Bill attachments ({attachments.length}/10)</h2><div className="flex flex-wrap items-end gap-2"><SelectField id="attachment-category" label="Category" value={fileCategory} onValueChange={(value) => setFileCategory(value as Attachment['category'])} options={[{ value: 'invoice', label: 'Invoice' }, { value: 'bill', label: 'Bill' }, { value: 'delivery_document', label: 'Delivery document' }, { value: 'other', label: 'Other' }]} /><label className="grid gap-1 text-sm"><span>Upload file</span><input type="file" accept=".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp" disabled={pending || attachments.length >= 10 || !canManageSuppliers} onChange={(event) => { void upload(event.target.files?.[0]); event.currentTarget.value = '' }} /></label></div></div>{attachments.map((attachment) => <div key={attachment.id} className="flex flex-wrap items-center justify-between gap-2 border-t pt-3 text-sm"><span>{attachment.originalName} · {(attachment.sizeBytes / 1024).toFixed(0)} KB · {attachment.category}</span><div className="flex gap-2"><Button size="sm" variant="outline" onClick={() => void download(attachment)}><Download /> Download</Button>{canManageSuppliers ? <Button size="sm" variant="outline" disabled={pending} onClick={() => void removeAttachment(attachment)}>{failedDeleteId === attachment.id ? 'Retry deletion' : 'Delete'}</Button> : null}</div></div>)}{failedDeleteAttachment ? <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3 text-sm"><span>Deletion pending for {failedDeleteAttachment.originalName}</span><Button size="sm" variant="outline" disabled={pending} onClick={() => void removeAttachment(failedDeleteAttachment)}>Retry deletion</Button></div> : null}{attachments.length === 0 && !failedDeleteAttachment ? <p className="text-sm text-muted-foreground">No attachments.</p> : null}</section>
      <Dialog open={dialog === 'payment'} onOpenChange={(open) => !open && setDialog(null)}><DialogContent><DialogHeader><DialogTitle>Record full payment</DialogTitle><DialogDescription>Payment and stock receiving are separate workflows. Amount recorded: ₹{(detail.grandTotalPaise / 100).toFixed(2)}.</DialogDescription></DialogHeader><div className="grid gap-3">{formError ? <p role="alert" className="text-sm text-destructive">{formError}</p> : null}<SelectField id="payment-method" label="Method" value={paymentMethod} onValueChange={(v) => setPaymentMethod(v as PurchasePaymentMethod)} options={[{ value: 'cash', label: 'Cash' }, { value: 'upi', label: 'UPI' }, { value: 'bank_transfer', label: 'Bank transfer' }, { value: 'other', label: 'Other' }]} /><TextField id="payment-date" label="Payment date" type="date" value={paymentDate} onChange={(e) => setPaymentDate(e.target.value)} /><TextField id="payment-reference" label="Payment reference (optional)" maxLength={200} value={paymentReference} onChange={(e) => setPaymentReference(e.target.value)} /></div><DialogFooter><Button variant="outline" disabled={pending} onClick={() => setDialog(null)}>Cancel</Button><Button disabled={pending} onClick={() => void pay()}>{pending ? 'Recording…' : 'Record payment'}</Button></DialogFooter></DialogContent></Dialog>
      <Dialog open={dialog === 'receive'} onOpenChange={(open) => { if (!open) closeReceiveDialog() }}><DialogContent className="max-w-2xl"><DialogHeader><DialogTitle>Receive stock</DialogTitle><DialogDescription>Enter quantities received now. Quantities are checked against each line’s remaining amount.</DialogDescription></DialogHeader><div className="grid gap-3">{formError ? <p role="alert" className="text-sm text-destructive">{formError}</p> : null}{pendingReceive ? <div role="status" className="grid gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-sm"><p>{pendingMismatch ? 'You edited quantities for an unresolved receiving operation. Submitting now reuses the original idempotency key, so only one version can be recorded.' : 'Retrying this unresolved receipt (even with edited notes) reuses the same idempotency key to prevent duplicate stock.'}</p>                <div className="flex flex-wrap gap-2"><Button type="button" size="sm" variant="outline" disabled={pending || verifyingPending} onClick={restorePendingQuantities}>Review latest pending quantities</Button><Button type="button" size="sm" variant="outline" disabled={pending || verifyingPending} onClick={() => void verifyPendingWithServer()}>{verifyingPending ? 'Checking receipts…' : 'Verify with server'}</Button></div></div> : null}<Button type="button" variant="outline" className="w-fit" disabled={pending} onClick={() => setReceiveLines(Object.fromEntries(detail.items.map((item) => [item._id, String(Math.max(0, item.orderedQuantity - item.receivedQuantity))])))}>Receive all remaining</Button>{detail.items.map((item) => { const remaining = Math.max(0, item.orderedQuantity - item.receivedQuantity); return <div key={item._id} className="grid items-end gap-2 rounded-md border p-3 sm:grid-cols-[1fr_120px]"><div><p className="font-medium">{item.productName}{item.variantName ? ` · ${item.variantName}` : ''}</p><p className="text-xs text-muted-foreground">{item.receivedQuantity} received of {item.orderedQuantity} · {remaining} remaining</p></div><TextField id={`receive-${item._id}`} label="Receive now" type="number" min="0" max={remaining} step="1" value={receiveLines[item._id] ?? '0'} onChange={(e) => setReceiveLines({ ...receiveLines, [item._id]: e.target.value })} disabled={!remaining} /></div> })}<TextField id="receive-notes" label="Receiving notes (optional)" maxLength={500} value={receiveNotes} onChange={(e) => setReceiveNotes(e.target.value)} /></div><DialogFooter><Button variant="outline" disabled={pending} onClick={closeReceiveDialog}>Cancel</Button><Button disabled={pending} onClick={() => void receive()}>{pending ? 'Receiving…' : 'Record receipt'}</Button></DialogFooter></DialogContent></Dialog>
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
