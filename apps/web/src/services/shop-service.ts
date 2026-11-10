import { apiRequest, AuthError } from '@/services/auth-service'
import type { AuthShop, Role, ShopMember, UserShop } from '@/types/domain'

type ApiResponse<T> = {
  success: boolean
  data: T
  message?: string
}

export type CreateShopRequest = {
  name: string
  phone?: string
  email?: string
  address?: string
  currency?: string
  timezone?: string
}

export type UpdateShopRequest = Partial<CreateShopRequest>

export type AddMemberRequest = {
  email: string
  role: Role
}

export type UpdateMemberRequest = {
  role?: Role
  status?: 'active' | 'suspended'
}

export async function listShops() {
  const response = await apiRequest<ApiResponse<UserShop[]>>('/shops')
  return response.data
}

export async function createShop(input: CreateShopRequest) {
  const response = await apiRequest<ApiResponse<AuthShop>>('/shops', {
    method: 'POST',
    body: JSON.stringify(input),
  })
  return response.data
}

export async function getShop(shopId: string) {
  const response = await apiRequest<ApiResponse<AuthShop>>(`/shops/${encodeURIComponent(shopId)}`)
  return response.data
}

export async function updateShop(shopId: string, input: UpdateShopRequest) {
  const response = await apiRequest<ApiResponse<AuthShop>>(`/shops/${encodeURIComponent(shopId)}`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  })
  return response.data
}

export async function listMembers(shopId: string) {
  const response = await apiRequest<ApiResponse<ShopMember[]>>(`/shops/${encodeURIComponent(shopId)}/members`)
  return response.data
}

export async function addMember(shopId: string, input: AddMemberRequest) {
  const response = await apiRequest<ApiResponse<ShopMember>>(`/shops/${encodeURIComponent(shopId)}/members`, {
    method: 'POST',
    body: JSON.stringify(input),
  })
  return response.data
}

export async function updateMember(shopId: string, memberId: string, input: UpdateMemberRequest) {
  const response = await apiRequest<ApiResponse<ShopMember>>(`/shops/${encodeURIComponent(shopId)}/members/${encodeURIComponent(memberId)}`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  })
  return response.data
}

export async function removeMember(shopId: string, memberId: string) {
  await apiRequest<ApiResponse<null>>(`/shops/${encodeURIComponent(shopId)}/members/${encodeURIComponent(memberId)}`, {
    method: 'DELETE',
  })
}

export function shopErrorMessage(error: unknown) {
  if (error instanceof AuthError) {
    if (error.status === 400) return error.message
    if (error.status === 403) return 'You do not have permission to perform this shop action.'
    if (error.status === 404) return 'This shop or member is no longer available.'
    if (error.status === 409) return 'This user is already a member of the shop.'
    if (error.status === 422) return 'Please check the highlighted fields.'
    return error.message
  }
  return 'Something went wrong. Please try again.'
}

export function memberErrorMessage(error: unknown) {
  if (error instanceof AuthError) {
    if (error.status === 404) return 'No registered user found with this email address.'
    if (error.status === 409) return 'This user is already a member of this shop.'
    if (error.status === 400) return error.message
  }
  return shopErrorMessage(error)
}
