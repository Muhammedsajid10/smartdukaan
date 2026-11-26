import { apiRequest } from '@/services/auth-service'

type ApiResponse<T> = { success: boolean; data: T; message?: string }

export type InventoryProduct = {
  _id: string
  name: string
  sku: string
  barcode?: string
  category?: string
  unit: string
  status: string
  hasVariants: boolean
  variants: Array<{ _id: string; name: string; sku: string; status: string }>
}

export type ProductSearchResult = {
  products: InventoryProduct[]
  total: number
  page: number
  limit: number
  totalPages: number
}

export type ProductInventory = {
  product: {
    _id: string
    name: string
    sku: string
    unit: string
    hasVariants: boolean
  }
  inventory: Array<{
    _id: string
    variantId: string | null
    variantName?: string
    variantSku?: string
    quantityOnHand: number
    reservedQuantity: number
    availableQuantity: number
  }>
}

export async function searchProducts(shopId: string, search: string, page: number, signal?: AbortSignal) {
  const params = new URLSearchParams({ status: 'active', page: String(page), limit: '50' })
  if (search.trim()) params.set('search', search.trim())
  const response = await apiRequest<ApiResponse<ProductSearchResult>>(
    `/shops/${encodeURIComponent(shopId)}/products?${params.toString()}`,
    { signal },
  )
  return response.data
}

export async function getProduct(shopId: string, productId: string, signal?: AbortSignal) {
  const response = await apiRequest<ApiResponse<{ product: InventoryProduct }>>(
    `/shops/${encodeURIComponent(shopId)}/products/${encodeURIComponent(productId)}`,
    { signal },
  )
  return response.data.product
}

export async function getInventoryByProduct(shopId: string, productId: string, signal?: AbortSignal) {
  const response = await apiRequest<ApiResponse<ProductInventory>>(
    `/shops/${encodeURIComponent(shopId)}/inventory/${encodeURIComponent(productId)}`,
    { signal },
  )
  return response.data
}

export async function adjustStock(input: {
  shopId: string
  productId: string
  variantId: string | null
  type: 'adjustment_in' | 'adjustment_out'
  quantity: number
  note?: string
}) {
  const { shopId, ...body } = input
  const response = await apiRequest<ApiResponse<unknown>>(
    `/shops/${encodeURIComponent(shopId)}/inventory/adjust`,
    { method: 'POST', body: JSON.stringify(body) },
  )
  return response.data
}
