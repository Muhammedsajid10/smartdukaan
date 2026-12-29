import { apiRequest, AuthError } from '@/services/auth-service'

type ApiResponse<T> = { success: boolean; data: T; message?: string }
type PageResult = { total: number; page: number; limit: number; totalPages: number }

export type SupplierStatus = 'active' | 'inactive'
export type Supplier = {
  _id: string
  name: string
  phone?: string
  email?: string
  address?: string
  gstNumber?: string
  notes?: string
  status: SupplierStatus
  createdAt: string
  updatedAt: string
}
export type SupplierInput = Pick<Supplier, 'name'> & Partial<Pick<Supplier, 'phone' | 'email' | 'address' | 'gstNumber' | 'notes'>>
export type SupplierUpdateInput = {
  name?: string
  phone?: string | null
  email?: string | null
  address?: string | null
  gstNumber?: string | null
  notes?: string | null
  status?: SupplierStatus
}
export type SupplierList = PageResult & { suppliers: Supplier[] }

export type PurchaseStatus = 'draft' | 'confirmed' | 'partially_received' | 'received' | 'cancelled'
export type PurchasePaymentMethod = 'cash' | 'upi' | 'bank_transfer' | 'other'
export type PurchaseItemInput = {
  productId: string
  variantId?: string | null
  orderedQuantity: number
  unitCostPaise: number
  taxRatePct?: number
  discountPaise?: number
}
export type PurchaseItem = Omit<PurchaseItemInput, 'taxRatePct' | 'discountPaise'> & {
  _id: string
  productName: string
  variantName?: string
  sku: string
  receivedQuantity: number
  taxRatePct: number
  discountPaise: number
  lineSubtotalPaise: number
  lineTaxPaise: number
  lineTotalPaise: number
}
export type Purchase = {
  _id: string
  supplierId: string | { _id: string; name: string; phone?: string; email?: string; gstNumber?: string } | null
  supplierName?: string
  invoiceNumber?: string
  purchaseDate: string
  taxMode: 'exclusive' | 'inclusive'
  status: PurchaseStatus
  items: PurchaseItem[]
  payment: { status: 'unpaid' | 'paid' | 'partial'; method?: PurchasePaymentMethod; paidAmountPaise: number; paymentDate?: string; paymentReference?: string }
  subtotalPaise: number
  totalDiscountPaise: number
  totalTaxPaise: number
  grandTotalPaise: number
  notes?: string
  attachments?: Attachment[]
  createdBy: string | { _id: string; fullName: string }
  createdAt: string
  updatedAt: string
}
export type PurchaseList = PageResult & { purchases: Purchase[] }
export type PurchaseInput = {
  supplierId?: string | null
  invoiceNumber?: string
  purchaseDate?: string
  taxMode?: 'exclusive' | 'inclusive'
  items?: PurchaseItemInput[]
  notes?: string
}
export type PurchaseUpdateInput = {
  supplierId?: string | null
  invoiceNumber?: string | null
  purchaseDate?: string
  taxMode?: 'exclusive' | 'inclusive'
  items?: PurchaseItemInput[]
  notes?: string | null
}
export type PurchaseReceipt = {
  _id: string
  purchaseId: string; idempotencyKey?: string;
  items: Array<{ purchaseItemId: string; productName: string; variantName?: string; sku: string; quantity: number }>
  notes?: string
  receivedBy: string | { _id: string; fullName: string }
  receivedAt: string
  createdAt: string
}
export type Attachment = {
  id: string
  originalName: string
  contentType: string
  sizeBytes: number
  category: 'invoice' | 'bill' | 'delivery_document' | 'other'
  status: 'active' | 'deleting'
  uploadedBy: string
  uploadedAt: string
}

const base = (shopId: string, resource: 'suppliers' | 'purchases') => `/shops/${encodeURIComponent(shopId)}/${resource}`
const json = <T,>(value: T): RequestInit => ({ method: 'POST', body: JSON.stringify(value) })

export async function listSuppliers(shopId: string, query: { search?: string; status?: SupplierStatus | 'all'; page?: number; limit?: number } = {}) {
  const params = new URLSearchParams()
  Object.entries({ limit: 50, ...query }).forEach(([key, value]) => { if (value !== undefined && value !== '' && value !== 'all') params.set(key, String(value)) })
  return (await apiRequest<ApiResponse<SupplierList>>(`${base(shopId, 'suppliers')}?${params}`)).data
}
export async function getSupplier(shopId: string, id: string) { return (await apiRequest<ApiResponse<Supplier>>(`${base(shopId, 'suppliers')}/${encodeURIComponent(id)}`)).data }
export async function createSupplier(shopId: string, input: SupplierInput) { return (await apiRequest<ApiResponse<Supplier>>(base(shopId, 'suppliers'), { ...json(input) })).data }
export async function updateSupplier(shopId: string, id: string, input: SupplierUpdateInput) { return (await apiRequest<ApiResponse<Supplier>>(`${base(shopId, 'suppliers')}/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(input) })).data }
export async function deactivateSupplier(shopId: string, id: string) { return (await apiRequest<ApiResponse<Supplier>>(`${base(shopId, 'suppliers')}/${encodeURIComponent(id)}`, { method: 'DELETE' })).data }

export async function listPurchases(shopId: string, query: { status?: PurchaseStatus | 'all'; supplierId?: string; from?: string; to?: string; page?: number; limit?: number } = {}) {
  const params = new URLSearchParams()
  Object.entries({ limit: 50, ...query }).forEach(([key, value]) => { if (value !== undefined && value !== '' && value !== 'all') params.set(key, String(value)) })
  return (await apiRequest<ApiResponse<PurchaseList>>(`${base(shopId, 'purchases')}?${params}`)).data
}
export async function getPurchase(shopId: string, id: string) { return (await apiRequest<ApiResponse<Purchase>>(`${base(shopId, 'purchases')}/${encodeURIComponent(id)}`)).data }
export async function createPurchase(shopId: string, input: PurchaseInput) { return (await apiRequest<ApiResponse<Purchase>>(base(shopId, 'purchases'), { ...json(input) })).data }
export async function updatePurchase(shopId: string, id: string, input: PurchaseUpdateInput) { return (await apiRequest<ApiResponse<Purchase>>(`${base(shopId, 'purchases')}/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(input) })).data }
export async function confirmPurchase(shopId: string, id: string) { return (await apiRequest<ApiResponse<Purchase>>(`${base(shopId, 'purchases')}/${encodeURIComponent(id)}/confirm`, { method: 'POST' })).data }
export async function cancelPurchase(shopId: string, id: string) { return (await apiRequest<ApiResponse<Purchase>>(`${base(shopId, 'purchases')}/${encodeURIComponent(id)}/cancel`, { method: 'POST' })).data }
export async function recordPurchasePayment(shopId: string, id: string, input: { method: PurchasePaymentMethod; paymentDate?: string; paymentReference?: string }) { return (await apiRequest<ApiResponse<Purchase>>(`${base(shopId, 'purchases')}/${encodeURIComponent(id)}/pay`, json(input))).data }
export async function receivePurchase(shopId: string, id: string, input: { idempotencyKey: string; items: Array<{ purchaseItemId: string; quantity: number }>; notes?: string }) {
  return (await apiRequest<ApiResponse<{ receipt: PurchaseReceipt; purchase: Purchase; isIdempotentReplay: boolean }>>(`${base(shopId, 'purchases')}/${encodeURIComponent(id)}/receive`, json(input))).data
}
export async function listPurchaseReceipts(shopId: string, id: string) { return (await apiRequest<ApiResponse<PurchaseReceipt[]>>(`${base(shopId, 'purchases')}/${encodeURIComponent(id)}/receipts`)).data }
export async function listAttachments(shopId: string, id: string) { return (await apiRequest<ApiResponse<Attachment[]>>(`${base(shopId, 'purchases')}/${encodeURIComponent(id)}/attachments`)).data }
export async function uploadAttachment(shopId: string, id: string, file: File, category: Attachment['category']) {
  const form = new FormData(); form.append('file', file); form.append('category', category)
  return (await apiRequest<ApiResponse<Attachment>>(`${base(shopId, 'purchases')}/${encodeURIComponent(id)}/attachments`, { method: 'POST', body: form })).data
}
export async function getAttachmentDownload(shopId: string, id: string, attachmentId: string) {
  return (await apiRequest<ApiResponse<{ downloadUrl: string; expiresInSeconds: number; originalName: string }>>(`${base(shopId, 'purchases')}/${encodeURIComponent(id)}/attachments/${encodeURIComponent(attachmentId)}/download`)).data
}
export async function deleteAttachment(shopId: string, id: string, attachmentId: string) {
  return (await apiRequest<ApiResponse<{ success: boolean; attachmentId: string }>>(`${base(shopId, 'purchases')}/${encodeURIComponent(id)}/attachments/${encodeURIComponent(attachmentId)}`, { method: 'DELETE' })).data
}

export function purchaseErrorMessage(error: unknown) {
  if (!(error instanceof AuthError)) return 'Unable to reach SmartDukaan. Check your connection and try again.'
  if (error.status === 403) return 'You do not have permission to perform this action.'
  if (error.status === 401) return error.message
  if (error.status === 0) return 'Unable to reach SmartDukaan. Check your connection and try again.'
  return error.message || 'The request could not be completed.'
}
