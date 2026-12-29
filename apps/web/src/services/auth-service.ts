import type { AuthUser, UserShop } from '../types/domain.ts'
import { readStorage, removeStorage, storageKeys, writeStorage } from '../lib/storage.ts'
import { classifyAuthFailure, createAuthSessionGate, isAbortError, linkAbortSignals, type AuthFailureKind } from '../lib/auth-session.ts'

const viteApiUrl = (import.meta as { env?: { VITE_API_URL?: string } }).env?.VITE_API_URL
const API_BASE_URL = (viteApiUrl ?? 'https://smartdukaan-b8fp.onrender.com/api/v1').replace(/\/$/, '')
const LOGOUT_TIMEOUT_MS = 10000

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
  readonly failureKind?: AuthFailureKind

  constructor(
    message: string,
    status: number,
    validationMessages: string[] = [],
    validationErrors: Record<string, string[]> = {},
    failureKind?: AuthFailureKind,
  ) {
    super(message)
    this.name = 'AuthError'
    this.status = status
    this.validationMessages = validationMessages
    this.validationErrors = validationErrors
    this.failureKind = failureKind
  }
}

const session = createAuthSessionGate()
const expiryListeners = new Set<() => void>()
let accessToken: string | null = null
let accessTokenGeneration = -1
let logoutPromise: Promise<void> | null = null

function setAccessTokenIfCurrent(generation: number, token: string) {
  session.commit(generation, () => {
    accessToken = token
    accessTokenGeneration = generation
  })
}

function clearCredentialsIfCurrent(generation: number) {
  session.commit(generation, () => {
    accessToken = null
    accessTokenGeneration = -1
    removeStorage(storageKeys.authSession)
  })
}

function clearCredentialsNow() {
  accessToken = null
  accessTokenGeneration = -1
  removeStorage(storageKeys.authSession)
}

function currentAccessToken(generation: number) {
  return accessTokenGeneration === generation ? accessToken : null
}

function notifySessionExpired() {
  for (const listener of expiryListeners) listener()
}

function expireSession(generation: number) {
  if (!session.isCurrent(generation)) return false
  session.begin()
  clearCredentialsNow()
  notifySessionExpired()
  return true
}

function failureKind(error: unknown, generation: number) {
  if (!session.isCurrent(generation)) return 'stale'
  if (error instanceof AuthError && error.failureKind) return error.failureKind
  return classifyAuthFailure(
    error instanceof AuthError ? error.status : null,
    generation,
    session.current(),
    isAbortError(error),
  )
}

function staleError(message = 'This request was superseded. Please try again.') {
  return new AuthError(message, 0, [], {}, 'stale')
}

function cancelledError() {
  return new AuthError('Request cancelled.', 0, [], {}, 'cancelled')
}

function assertCurrent(generation: number, message?: string) {
  if (!session.isCurrent(generation)) throw staleError(message)
}

function assertNotCancelled(generation: number, callerSignal?: AbortSignal | null) {
  assertCurrent(generation)
  if (callerSignal?.aborted || session.signal().aborted) throw cancelledError()
}

/**
 * Await the shared single-flight refresh for one caller. Aborting this
 * caller's signal rejects only this caller's wait; the shared refresh
 * promise itself is never tied to a caller signal, so other current
 * callers are unaffected. Stale generation outranks cancellation.
 */
function awaitRefreshForCaller(
  refreshPromise: Promise<string>,
  callerSignal: AbortSignal | undefined | null,
  expectedGeneration: number,
): Promise<string> {
  if (!callerSignal) return refreshPromise
  if (callerSignal.aborted) {
    assertNotCancelled(expectedGeneration, callerSignal)
  }
  return new Promise<string>((resolve, reject) => {
    const cleanup = () => callerSignal.removeEventListener('abort', onAbort)
    const onAbort = () => {
      cleanup()
      try {
        assertNotCancelled(expectedGeneration, callerSignal)
        settleReject(cancelledError())
      } catch (error) {
        settleReject(error)
      }
    }
    const settleResolve = (value: string) => { cleanup(); resolve(value) }
    const settleReject = (error: unknown) => { cleanup(); reject(error) }
    callerSignal.addEventListener('abort', onAbort, { once: true })
    refreshPromise.then(settleResolve, settleReject)
  })
}

export function subscribeToSessionExpiry(listener: () => void) {
  expiryListeners.add(listener)
  return () => {
    expiryListeners.delete(listener)
  }
}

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

async function request<T>(
  path: string,
  init: RequestInit = {},
  token?: string | null,
  retry = true,
  expectedGeneration = session.current(),
): Promise<T> {
  assertCurrent(expectedGeneration)
  const headers = new Headers(init.headers)
  if (init.body instanceof FormData) headers.delete('Content-Type')
  else if (init.body !== undefined && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json')
  if (token) headers.set('Authorization', `Bearer ${token}`)

  // Merge the caller's signal (if any) with the current session signal so
  // logout/login begins and caller cancellation both abort this attempt.
  // Stale generation is always classified before cancellation (assertCurrent
  // first), preserving the existing stale > cancelled priority.
  const linked = linkAbortSignals(init.signal, session.signal())
  let response: Response
  let body: ErrorResponse | T | null = null
  try {
    try {
      response = await fetch(`${API_BASE_URL}${path}`, {
        ...init,
        signal: linked.signal,
        headers,
        credentials: 'include',
      })
    } catch (error) {
      assertCurrent(expectedGeneration)
      if (isAbortError(error) || linked.signal.aborted) throw cancelledError()
      throw new AuthError('Unable to reach SmartDukaan. Check your connection and try again.', 0)
    }
    assertCurrent(expectedGeneration)

    try {
      body = (await response.json()) as ErrorResponse | T | null
    } catch (error) {
      assertCurrent(expectedGeneration)
      if (isAbortError(error) || linked.signal.aborted) throw cancelledError()
    }
  } finally {
    linked.dispose()
  }
  assertCurrent(expectedGeneration)
  if (!response.ok) {
    if (response.status === 401 && token && retry) {
      try {
        const nextToken = accessToken && accessTokenGeneration === expectedGeneration && accessToken !== token
          ? accessToken
          : await awaitRefreshForCaller(refreshAccessToken(expectedGeneration), init.signal, expectedGeneration)
        assertNotCancelled(expectedGeneration, init.signal)
        // Replay recomputes the merged signal from the original caller
        // signal inside the recursive request() call.
        return request<T>(path, init, nextToken, false, expectedGeneration)
      } catch (error) {
        if (error instanceof AuthError && error.status === 401) expireSession(expectedGeneration)
        throw error
      }
    }
    if (response.status === 401 && token && !retry) expireSession(expectedGeneration)

    const error = body as ErrorResponse | null
    const messages = validationMessages(error?.message)
    const message = error?.error === 'Validation failed'
      ? 'Please check the highlighted fields and try again.'
      : error?.error ?? error?.message ?? 'The request could not be completed.'
    throw new AuthError(message, response.status, messages, validationErrors(error?.message))
  }
  return body as T
}

function refreshAccessToken(expectedGeneration: number): Promise<string> {
  if (!session.isCurrent(expectedGeneration)) return Promise.reject(staleError())

  const existing = session.get<string>('refresh', expectedGeneration)
  if (existing) return existing

  const promise = (async () => {
    try {
      const response = await request<ApiResponse<{ accessToken: string }>>(
        '/auth/refresh',
        { method: 'POST', body: JSON.stringify({}), signal: session.signal() },
        null,
        false,
        expectedGeneration,
      )
      assertCurrent(expectedGeneration)
      setAccessTokenIfCurrent(expectedGeneration, response.data.accessToken)
      return response.data.accessToken
    } catch (error) {
      if (failureKind(error, expectedGeneration) === 'definitive') expireSession(expectedGeneration)
      throw error
    }
  })()

  session.track('refresh', expectedGeneration, promise)
  void promise.then(
    () => session.clear('refresh', expectedGeneration, promise),
    () => session.clear('refresh', expectedGeneration, promise),
  )
  return promise
}

export async function login(input: LoginRequest): Promise<AuthSession> {
  if (logoutPromise) await logoutPromise
  const generation = session.begin()
  clearCredentialsNow()

  const response = await request<ApiResponse<AuthSession>>(
    '/auth/login',
    { method: 'POST', body: JSON.stringify(input), signal: session.signal() },
    null,
    false,
    generation,
  )
  assertCurrent(generation, 'Sign-in was superseded. Please try again.')
  session.commit(generation, () => {
    accessToken = response.data.accessToken
    accessTokenGeneration = generation
    writeStorage(storageKeys.authSession, '1')
  })
  return response.data
}

export async function register(input: RegisterRequest): Promise<AuthSession> {
  if (logoutPromise) await logoutPromise
  const generation = session.begin()
  clearCredentialsNow()

  const response = await request<ApiResponse<{ user: AuthSession['user']; shop: UserShop['shop']; accessToken: string }>>(
    '/auth/register',
    { method: 'POST', body: JSON.stringify(input), signal: session.signal() },
    null,
    false,
    generation,
  )
  assertCurrent(generation, 'Registration was superseded. Please try again.')
  setAccessTokenIfCurrent(generation, response.data.accessToken)

  const current = await request<ApiResponse<{ user: AuthUser; shops: UserShop[] }>>(
    '/auth/me',
    { signal: session.signal() },
    response.data.accessToken,
    true,
    generation,
  )
  assertCurrent(generation, 'Registration was superseded. Please try again.')
  session.commit(generation, () => writeStorage(storageKeys.authSession, '1'))
  return { user: current.data.user, shops: current.data.shops, accessToken: response.data.accessToken }
}

export async function restoreSession(): Promise<{ user: AuthUser; shops: UserShop[] } | null> {
  if (logoutPromise) return null
  const generation = session.current()
  if (!readStorage(storageKeys.authSession)) return null

  const existing = session.get<{ user: AuthUser; shops: UserShop[] } | null>('restore', generation)
  if (existing) return existing

  const promise = restoreSessionOnce(generation)
  session.track('restore', generation, promise)
  try {
    return await promise
  } finally {
    session.clear('restore', generation, promise)
  }
}

async function restoreSessionOnce(generation: number): Promise<{ user: AuthUser; shops: UserShop[] } | null> {
  if (!session.isCurrent(generation)) return null
  try {
    const token = currentAccessToken(generation) ?? await refreshAccessToken(generation)
    if (!session.isCurrent(generation)) return null
    const response = await request<ApiResponse<{ user: AuthUser; shops: UserShop[] }>>(
      '/auth/me',
      { signal: session.signal() },
      token,
      true,
      generation,
    )
    return session.isCurrent(generation) ? response.data : null
  } catch (error) {
    const kind = failureKind(error, generation)
    if (kind === 'stale' || kind === 'cancelled') return null
    if (error instanceof AuthError && error.status === 401) {
      clearCredentialsIfCurrent(generation)
      return null
    }
    throw error
  }
}

export async function logout(): Promise<void> {
  const generation = session.begin()
  clearCredentialsNow()
  const timeout = setTimeout(() => {
    if (session.isCurrent(generation)) session.abort()
  }, LOGOUT_TIMEOUT_MS)
  const requestPromise = request('/auth/logout', { method: 'POST', signal: session.signal() }, null, false, generation)
  const settled = requestPromise.then(() => undefined, () => undefined)
  let tracked: Promise<void>
  tracked = settled.finally(() => {
    if (logoutPromise === tracked) logoutPromise = null
  })
  logoutPromise = tracked

  try {
    await requestPromise
  } catch {
    // Local sign-out is already complete; server revocation may remain unconfirmed.
  } finally {
    clearTimeout(timeout)
    clearCredentialsIfCurrent(generation)
  }
}

export function getAccessToken() {
  return currentAccessToken(session.current())
}

export function apiRequest<T>(path: string, init: RequestInit = {}) {
  const generation = session.current()
  const token = currentAccessToken(generation)
  if (!token) throw new AuthError('You must be signed in to make this request.', 401)
  return request<T>(path, init, token, true, generation)
}
