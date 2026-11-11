import { apiRequest, AuthError } from '@/services/auth-service'

type ApiResponse<T> = { success: boolean; data: T; message?: string }

export type InventoryItem = {
  _id: string
  productId: string
  variantId: string | null
  quantityOnHand: number
  reservedQuantity: number
  availableQuantity: number
  product: { _id: string; name: string; sku: string; barcode?: string; lowStockThreshold: number; hasVariants: boolean; status: string }
  variant?: { _id: string; name: string; sku: string; barcode?: string; status: string } | null
}

export type InventoryList = { items: InventoryItem[]; total: number; page: number; limit: number; totalPages: number }
export type ProductInventory = { product: InventoryItem['product']; inventory: Array<{ _id: string; variantId: string | null; variantName?: string; variantSku?: string; quantityOnHand: number; reservedQuantity: number; availableQuantity: number; updatedAt: string }> }
export type StockAdjustment = { productId: string; variantId?: string | null; type: 'adjustment_in' | 'adjustment_out'; quantity: number; reference?: string; note?: string }
export type StockMovementList = { movements: Array<{ _id: string; productId: string; variantId: string | null; type: string; quantity: number; quantityBefore: number; quantityAfter: number; note?: string; createdAt: string }>; total: number; page: number; limit: number; totalPages: number }

function basePath(shopId: string) {
  return `/shops/${encodeURIComponent(shopId)}/inventory`
}

export function inventoryErrorMessage(error: unknown) {
  if (error instanceof AuthError) {
    if (error.status === 400) return error.message
    if (error.status === 403) return 'You do not have permission to update inventory.'
    if (error.status === 404) return 'This product or inventory record is no longer available.'
    if (error.status === 409) return error.message
    if (error.status === 422) return 'Please check the highlighted stock fields.'
    if (error.status === 429) return 'Too many requests. Please wait and try again.'
    if (error.status >= 500) return 'SmartDukaan is temporarily unavailable. Please try again.'
    return error.message
  }
  return 'Something went wrong. Please try again.'
}

export async function listInventory(shopId: string, query: Record<string, string | number | boolean | undefined> = {}) {
  const search = new URLSearchParams()
  Object.entries({ limit: 100, ...query }).forEach(([key, value]) => {
    if (value !== undefined && String(value) !== '') search.set(key, String(value))
  })
  const response = await apiRequest<ApiResponse<InventoryList>>(`${basePath(shopId)}?${search}`)
  return response.data
}

export async function getInventoryByProduct(shopId: string, productId: string) {
  const response = await apiRequest<ApiResponse<ProductInventory>>(`${basePath(shopId)}/${encodeURIComponent(productId)}`)
  return response.data
}

export async function adjustStock(shopId: string, input: StockAdjustment) {
  const response = await apiRequest<ApiResponse<{ inventory: InventoryItem; movement: StockMovementList['movements'][number] }>>(`${basePath(shopId)}/adjust`, { method: 'POST', body: JSON.stringify(input) })
  return response.data
}

export async function listMovements(shopId: string, query: Record<string, string | number | undefined> = {}) {
  const search = new URLSearchParams()
  Object.entries({ limit: 100, ...query }).forEach(([key, value]) => {
    if (value !== undefined && String(value) !== '') search.set(key, String(value))
  })
  const response = await apiRequest<ApiResponse<StockMovementList>>(`${basePath(shopId)}/movements?${search}`)
  return response.data
}

export async function listLowStockAlerts(shopId: string) {
  const response = await apiRequest<ApiResponse<{ alerts: InventoryItem[]; total: number; page: number; limit: number; totalPages: number }>>(`${basePath(shopId)}/alerts/low-stock?limit=100`)
  return response.data
}
