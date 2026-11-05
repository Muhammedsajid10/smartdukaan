import type { AuthUser, UserShop } from '@/types/domain'

const API_BASE_URL = (import.meta.env.VITE_API_URL ?? 'https://smartdukaan-b8fp.onrender.com/api/v1').replace(/\/$/, '')

export type RegisterRequest = {
  fullName: string
  email: string
  password: string
  phone?: string
  shopName: string
}

export type LoginRequest = {
  email: string
  password: string
}

export type AuthSession = {
  user: AuthUser
  shops: UserShop[]
  accessToken: string
}

type ApiResponse<T> = {
  success: boolean
  data: T
  message?: string
}

type ErrorResponse = {
  success?: boolean
  error?: string
  message?: string
}

export class AuthError extends Error {
  readonly status: number

  constructor(message: string, status: number) {
    super(message)
    this.name = 'AuthError'
    this.status = status
  }
}

let accessToken: string | null = null
let restorePromise: Promise<{ user: AuthUser; shops: UserShop[] } | null> | null = null

async function request<T>(path: string, init: RequestInit = {}, token?: string | null): Promise<T> {
  const headers = new Headers(init.headers)
  headers.set('Content-Type', 'application/json')
  if (token) headers.set('Authorization', `Bearer ${token}`)

  let response: Response
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      ...init,
      headers,
      credentials: 'include',
    })
  } catch {
    throw new AuthError('Unable to reach SmartDukaan. Check your connection and try again.', 0)
  }

  const body = (await response.json().catch(() => null)) as ErrorResponse | T | null
  if (!response.ok) {
    const error = body as ErrorResponse | null
    throw new AuthError(error?.error ?? error?.message ?? 'The request could not be completed.', response.status)
  }
  return body as T
}

export async function login(input: LoginRequest): Promise<AuthSession> {
  const response = await request<ApiResponse<AuthSession>>('/auth/login', {
    method: 'POST',
    body: JSON.stringify(input),
  })
  accessToken = response.data.accessToken
  return response.data
}

export async function register(input: RegisterRequest): Promise<AuthSession> {
  const response = await request<ApiResponse<{ user: AuthSession['user']; shop: UserShop['shop']; accessToken: string }>>('/auth/register', {
    method: 'POST',
    body: JSON.stringify(input),
  })
  accessToken = response.data.accessToken
  return { user: response.data.user, shops: [{ shop: response.data.shop, role: 'owner', membershipId: '' }], accessToken: response.data.accessToken }
}

async function refreshAccessToken(): Promise<string> {
  const response = await request<ApiResponse<{ accessToken: string }>>('/auth/refresh', { method: 'POST' })
  accessToken = response.data.accessToken
  return response.data.accessToken
}

export async function restoreSession(): Promise<{ user: AuthUser; shops: UserShop[] } | null> {
  if (restorePromise) return restorePromise
  restorePromise = restoreSessionOnce()
  try {
    return await restorePromise
  } finally {
    restorePromise = null
  }
}

async function restoreSessionOnce(): Promise<{ user: AuthUser; shops: UserShop[] } | null> {
  try {
    const token = accessToken ?? (await refreshAccessToken())
    const response = await request<ApiResponse<{ user: AuthUser; shops: UserShop[] }>>('/auth/me', {}, token)
    return response.data
  } catch (error) {
    accessToken = null
    if (error instanceof AuthError && error.status === 401) return null
    throw error
  }
}

export async function logout(): Promise<void> {
  try {
    await request('/auth/logout', { method: 'POST' })
  } finally {
    accessToken = null
  }
}

export function getAccessToken() {
  return accessToken
}
