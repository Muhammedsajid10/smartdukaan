import type { AuthUser, UserShop } from '@/types/domain'
import { readStorage, removeStorage, storageKeys, writeStorage } from '@/lib/storage'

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

type ValidationDetails = {
  fieldErrors?: Record<string, string[]>
}

export class AuthError extends Error {
  readonly status: number
  readonly validationMessages: string[]
  readonly validationErrors: Record<string, string[]>

  constructor(message: string, status: number, validationMessages: string[] = [], validationErrors: Record<string, string[]> = {}) {
    super(message)
    this.name = 'AuthError'
    this.status = status
    this.validationMessages = validationMessages
    this.validationErrors = validationErrors
  }
}

let accessToken: string | null = null
let restorePromise: Promise<{ user: AuthUser; shops: UserShop[] } | null> | null = null
let refreshPromise: Promise<string> | null = null

function validationMessages(message: string | undefined) {
  if (!message) return []
  try {
    const details = JSON.parse(message) as ValidationDetails
    return Object.values(details.fieldErrors ?? {}).flat()
  } catch {
    return []
  }
}

function validationErrors(message: string | undefined) {
  if (!message) return {}
  try {
    return (JSON.parse(message) as ValidationDetails).fieldErrors ?? {}
  } catch {
    return {}
  }
}

async function request<T>(path: string, init: RequestInit = {}, token?: string | null, retry = true): Promise<T> {
  const headers = new Headers(init.headers)
  if (init.body instanceof FormData) headers.delete('Content-Type')
  else if (init.body !== undefined && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json')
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
    if (response.status === 401 && token && retry) {
      try {
        const nextToken = accessToken !== token && accessToken ? accessToken : await refreshAccessToken()
        return request<T>(path, init, nextToken, false)
      } catch {
        accessToken = null
        throw new AuthError('Your session has expired. Please sign in again.', 401)
      }
    }
    const error = body as ErrorResponse | null
    const messages = validationMessages(error?.message)
    const message = error?.error === 'Validation failed'
      ? 'Please check the highlighted fields and try again.'
      : error?.error ?? error?.message ?? 'The request could not be completed.'
    throw new AuthError(message, response.status, messages, validationErrors(error?.message))
  }
  return body as T
}

export async function login(input: LoginRequest): Promise<AuthSession> {
  const response = await request<ApiResponse<AuthSession>>('/auth/login', {
    method: 'POST',
    body: JSON.stringify(input),
  })
  accessToken = response.data.accessToken
  writeStorage(storageKeys.authSession, '1')
  return response.data
}

export async function register(input: RegisterRequest): Promise<AuthSession> {
  const response = await request<ApiResponse<{ user: AuthSession['user']; shop: UserShop['shop']; accessToken: string }>>('/auth/register', {
    method: 'POST',
    body: JSON.stringify(input),
  })
  accessToken = response.data.accessToken
  const current = await request<ApiResponse<{ user: AuthUser; shops: UserShop[] }>>('/auth/me', {}, accessToken)
  writeStorage(storageKeys.authSession, '1')
  return { user: current.data.user, shops: current.data.shops, accessToken: response.data.accessToken }
}

async function refreshAccessToken(): Promise<string> {
  if (refreshPromise) return refreshPromise
  refreshPromise = request<ApiResponse<{ accessToken: string }>>('/auth/refresh', { method: 'POST', body: JSON.stringify({}) })
    .then((response) => {
      accessToken = response.data.accessToken
      return response.data.accessToken
    })
    .catch((error: unknown) => {
      removeStorage(storageKeys.authSession)
      throw error
    })
    .finally(() => {
      refreshPromise = null
    })
  return refreshPromise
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
  if (!readStorage(storageKeys.authSession)) return null
  try {
    const token = accessToken ?? (await refreshAccessToken())
    const response = await request<ApiResponse<{ user: AuthUser; shops: UserShop[] }>>('/auth/me', {}, token)
    return response.data
  } catch (error) {
    accessToken = null
    if (error instanceof AuthError && error.status === 401) {
      removeStorage(storageKeys.authSession)
      return null
    }
    throw error
  }
}

export async function logout(): Promise<void> {
  try {
    await request('/auth/logout', { method: 'POST' })
  } finally {
    accessToken = null
    removeStorage(storageKeys.authSession)
  }
}

export function getAccessToken() {
  return accessToken
}

export function apiRequest<T>(path: string, init: RequestInit = {}) {
  if (!accessToken) throw new AuthError('You must be signed in to make this request.', 401)
  return request<T>(path, init, accessToken)
}
