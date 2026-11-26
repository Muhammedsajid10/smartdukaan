import { apiRequest, AuthError } from '@/services/auth-service'

type ApiResponse<T> = { success: boolean; data: T; message?: string }

export type ProductVariant = {
  _id: string
  name: string
  sku: string
  barcode?: string
  costPrice: number
  sellingPrice: number
  attributes?: Record<string, string>
  status: 'active' | 'inactive'
}

export type ProductRecord = {
  _id: string
  name: string
  sku: string
  barcode?: string
  category?: string
  brand?: string
  description?: string
  unit: 'pcs' | 'box' | 'kg' | 'g' | 'l' | 'ml' | 'pair' | 'set'
  costPrice: number
  sellingPrice: number
  taxRate: number
  hasVariants: boolean
  variants: ProductVariant[]
  status: 'active' | 'inactive' | 'archived'
  lowStockThreshold: number
}

export type ProductList = { products: ProductRecord[]; total: number; page: number; limit: number; totalPages: number }
export type ProductInventoryRow = { variantId: string | null; quantityOnHand: number; reservedQuantity: number; availableQuantity: number }
export type ProductDetails = { product: ProductRecord; inventory: ProductInventoryRow[] }

export type ProductInput = {
  name: string
  sku?: string
  barcode?: string
  category?: string
  brand?: string
  description?: string
  unit?: ProductRecord['unit']
  costPrice: number
  sellingPrice?: number
  taxRate?: number
  hasVariants: boolean
  lowStockThreshold?: number
  openingQuantity?: number
  variants?: VariantInput[]
}

export type VariantInput = {
  name: string
  sku?: string
  barcode?: string
  costPrice: number
  sellingPrice: number
  attributes?: Record<string, string>
  status?: 'active' | 'inactive'
  openingQuantity?: number
}

function basePath(shopId: string) {
  return `/shops/${encodeURIComponent(shopId)}/products`
}

export function productErrorMessage(error: unknown) {
  if (error instanceof AuthError) {
    if (error.status === 400) return error.message
    if (error.status === 403) return 'You do not have permission to manage products.'
    if (error.status === 404) return 'This product or variant is no longer available.'
    if (error.status === 409) return error.message
    if (error.status === 422) return 'Please check the highlighted product fields.'
    if (error.status === 429) return 'Too many requests. Please wait and try again.'
    if (error.status >= 500) return 'SmartDukaan is temporarily unavailable. Please try again.'
    return error.message
  }
  return 'Something went wrong. Please try again.'
}

export async function listProducts(shopId: string, query: Record<string, string | number | boolean | undefined> = {}) {
  const search = new URLSearchParams()
  Object.entries({ status: 'active', limit: 100, ...query }).forEach(([key, value]) => {
    if (value !== undefined && String(value) !== '') search.set(key, String(value))
  })
  const response = await apiRequest<ApiResponse<ProductList>>(`${basePath(shopId)}?${search}`)
  return response.data
}

export async function createProduct(shopId: string, input: ProductInput) {
  const response = await apiRequest<ApiResponse<ProductRecord>>(basePath(shopId), { method: 'POST', body: JSON.stringify(input) })
  return response.data
}

export async function getProduct(shopId: string, productId: string) {
  const response = await apiRequest<ApiResponse<ProductDetails>>(`${basePath(shopId)}/${encodeURIComponent(productId)}`)
  return response.data
}

export async function updateProduct(shopId: string, productId: string, input: Partial<ProductInput>) {
  const response = await apiRequest<ApiResponse<ProductRecord>>(`${basePath(shopId)}/${encodeURIComponent(productId)}`, { method: 'PATCH', body: JSON.stringify(input) })
  return response.data
}

export async function archiveProduct(shopId: string, productId: string) {
  const response = await apiRequest<ApiResponse<ProductRecord>>(`${basePath(shopId)}/${encodeURIComponent(productId)}/archive`, { method: 'PATCH' })
  return response.data
}

export async function addVariant(shopId: string, productId: string, input: VariantInput) {
  const response = await apiRequest<ApiResponse<ProductRecord>>(`${basePath(shopId)}/${encodeURIComponent(productId)}/variants`, { method: 'POST', body: JSON.stringify(input) })
  return response.data
}

export async function updateVariant(shopId: string, productId: string, variantId: string, input: Partial<VariantInput>) {
  const response = await apiRequest<ApiResponse<ProductRecord>>(`${basePath(shopId)}/${encodeURIComponent(productId)}/variants/${encodeURIComponent(variantId)}`, { method: 'PATCH', body: JSON.stringify(input) })
  return response.data
}
