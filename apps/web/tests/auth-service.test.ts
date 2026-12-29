import assert from 'node:assert/strict'
import test from 'node:test'
import {
  AuthError,
  apiRequest,
  login,
  logout,
} from '../src/services/auth-service.ts'
import { linkAbortSignals } from '../src/lib/auth-session.ts'

type RecordedCall = { url: string; method: string; authorization: string | null; signalAbortedAtCall: boolean }

function abortError() {
  return Object.assign(new Error('The operation was aborted.'), { name: 'AbortError' })
}

function rejectOnAbort(signal?: AbortSignal | null): Promise<never> {
  return new Promise<never>((_resolve, reject) => {
    if (!signal) return
    if (signal.aborted) { reject(abortError()); return }
    signal.addEventListener('abort', () => reject(abortError()), { once: true })
  })
}

function jsonResponse(status: number, body: unknown) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as Response
}

const USER = { _id: 'user-a', fullName: 'QA Owner A', email: 'qa@example.test', phone: '+910000000000', status: 'active' }
const SHOP = { _id: 'shop-a', name: 'QA Shop A' }

type Handler = (call: RecordedCall, init: RequestInit) => Promise<Response> | Response

function installFetch(calls: RecordedCall[], handler: Handler) {
  const original = globalThis.fetch
  globalThis.fetch = (async (input: unknown, init: RequestInit = {}) => {
    const url = String(input)
    const headers = new Headers(init.headers ?? undefined)
    const call: RecordedCall = {
      url,
      method: (init.method ?? 'GET').toUpperCase(),
      authorization: headers.get('authorization'),
      signalAbortedAtCall: Boolean(init.signal?.aborted),
    }
    calls.push(call)
    if (init.signal?.aborted) throw abortError()
    return handler(call, init)
  }) as typeof fetch
  return () => { globalThis.fetch = original }
}

async function loginAs(calls: RecordedCall[], handler: Handler) {
  const restore = installFetch(calls, (call, init) => {
    if (call.url.endsWith('/auth/login')) {
      return jsonResponse(200, {
        success: true,
        data: { user: USER, shops: [{ shop: SHOP, role: 'owner' }], accessToken: 'A1' },
      })
    }
    return handler(call, init)
  })
  await login({ email: 'qa@example.test', password: 'SyntheticPass123!' })
  return restore
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 0))

test('AUTH-SVC.1: logout begin aborts an in-flight protected request and stale outranks cancellation', async () => {
  const calls: RecordedCall[] = []
  let releaseData = () => {}
  const restore = await loginAs(calls, (call, init) => {
    if (call.url.endsWith('/auth/logout')) return jsonResponse(200, { success: true, data: null })
    if (call.url.endsWith('/data')) {
      return new Promise<Response>((resolve) => {
        releaseData = () => resolve(jsonResponse(200, { success: true, data: { late: true } }))
        init.signal?.addEventListener('abort', () => releaseData(), { once: true })
      })
    }
    return jsonResponse(404, { success: false, error: 'not found' })
  })
  try {
    const pending = apiRequest('/data')
    await tick()
    const assertion = assert.rejects(pending, (error: unknown) => {
      assert.ok(error instanceof AuthError)
      assert.equal((error as AuthError).failureKind, 'stale')
      return true
    })
    await logout()
    releaseData()
    await assertion
  } finally {
    restore()
  }
})

test('AUTH-SVC.2: caller cancellation rejects as cancelled while the session stays valid', async () => {
  const calls: RecordedCall[] = []
  const restore = await loginAs(calls, (call, init) => {
    if (call.url.endsWith('/data')) return rejectOnAbort(init.signal)
    if (call.url.endsWith('/ok')) return jsonResponse(200, { success: true, data: { ok: true } })
    return jsonResponse(404, { success: false, error: 'not found' })
  })
  try {
    const caller = new AbortController()
    const pending = apiRequest('/data', { signal: caller.signal })
    const assertion = assert.rejects(pending, (error: unknown) => {
      assert.ok(error instanceof AuthError)
      assert.equal((error as AuthError).failureKind, 'cancelled')
      return true
    })
    await tick()
    caller.abort()
    await assertion
    const after = await apiRequest<{ success: boolean; data: { ok: boolean } }>('/ok')
    assert.equal(after.data.ok, true)
  } finally {
    restore()
  }
})

test('AUTH-SVC.3: one caller aborting during single-flight refresh does not cancel the shared refresh', async () => {
  const calls: RecordedCall[] = []
  let releaseRefresh = () => {}
  const restore = await loginAs(calls, (call, _init) => {
    if (call.url.endsWith('/auth/refresh')) {
      return new Promise<Response>((resolve) => {
        releaseRefresh = () => resolve(jsonResponse(200, { success: true, data: { accessToken: 'A-NEXT' } }))
      })
    }
    if (call.url.endsWith('/data')) {
      if (call.authorization === 'Bearer A-NEXT') return jsonResponse(200, { success: true, data: { ok: true } })
      return jsonResponse(401, { success: false, error: 'expired' })
    }
    return jsonResponse(404, { success: false, error: 'not found' })
  })
  try {
    const callerA = new AbortController()
    const first = apiRequest('/data', { signal: callerA.signal })
    const second = apiRequest('/data')
    const firstAssertion = assert.rejects(first, (error: unknown) => {
      assert.ok(error instanceof AuthError)
      assert.equal((error as AuthError).failureKind, 'cancelled')
      return true
    })
    await tick(); await tick()
    callerA.abort()
    await firstAssertion
    releaseRefresh()
    const secondResult = await second
    assert.deepEqual(secondResult, { success: true, data: { ok: true } })
    assert.equal(calls.filter((c) => c.url.endsWith('/auth/refresh')).length, 1)
    assert.ok(calls.some((c) => c.url.endsWith('/data') && c.authorization === 'Bearer A-NEXT'))
  } finally {
    restore()
  }
})

test('AUTH-SVC.4: abort during response body parsing classifies cancelled without expiring the session', async () => {
  const calls: RecordedCall[] = []
  const restore = await loginAs(calls, (call, init) => {
    if (call.url.endsWith('/data')) {
      return {
        ok: true,
        status: 200,
        json: async () => rejectOnAbort(init.signal),
      } as Response
    }
    if (call.url.endsWith('/ok')) return jsonResponse(200, { success: true, data: { ok: true } })
    return jsonResponse(404, { success: false, error: 'not found' })
  })
  try {
    const caller = new AbortController()
    const pending = apiRequest('/data', { signal: caller.signal })
    const assertion = assert.rejects(pending, (error: unknown) => {
      assert.ok(error instanceof AuthError)
      assert.equal((error as AuthError).failureKind, 'cancelled')
      return true
    })
    await tick()
    caller.abort()
    await assertion
    assert.equal(calls.filter((c) => c.url.endsWith('/auth/logout')).length, 0)
    const after = await apiRequest<{ success: boolean; data: { ok: boolean } }>('/ok')
    assert.equal(after.data.ok, true)
  } finally {
    restore()
  }
})

test('AUTH-SVC.5: already-aborted caller signal fails fast as cancelled', async () => {
  const calls: RecordedCall[] = []
  const restore = await loginAs(calls, () => jsonResponse(200, { success: true, data: {} }))
  try {
    const caller = new AbortController()
    caller.abort()
    await assert.rejects(apiRequest('/data', { signal: caller.signal }), (error: unknown) => {
      assert.ok(error instanceof AuthError)
      assert.equal((error as AuthError).failureKind, 'cancelled')
      return true
    })
    const dataCall = calls[calls.length - 1]
    assert.equal(dataCall.signalAbortedAtCall, true)
  } finally {
    restore()
  }
})

test('AUTH-SVC.6: login waits for an in-flight logout before posting credentials', async () => {
  const calls: RecordedCall[] = []
  let releaseLogout = () => {}
  const restore = await loginAs(calls, (call) => {
    if (call.url.endsWith('/auth/logout')) {
      return new Promise<Response>((resolve) => {
        releaseLogout = () => resolve(jsonResponse(200, { success: true, data: null }))
      })
    }
    return jsonResponse(404, { success: false, error: 'not found' })
  })
  try {
    const loginCountBefore = calls.filter((c) => c.url.endsWith('/auth/login')).length
    const logoutPromise = logout()
    await tick()
    const nextLogin = login({ email: 'qa@example.test', password: 'SyntheticPass123!' })
    await tick(); await tick()
    assert.equal(calls.filter((c) => c.url.endsWith('/auth/login')).length, loginCountBefore)
    releaseLogout()
    await logoutPromise
    await nextLogin
    assert.equal(calls.filter((c) => c.url.endsWith('/auth/login')).length, loginCountBefore + 1)
  } finally {
    restore()
  }
})

test('AUTH-SVC.7: replay 401 after successful refresh expires the session exactly once', async () => {
  const calls: RecordedCall[] = []
  const restore = await loginAs(calls, (call) => {
    if (call.url.endsWith('/auth/refresh')) return jsonResponse(200, { success: true, data: { accessToken: 'A-NEXT' } })
    if (call.url.endsWith('/data')) return jsonResponse(401, { success: false, error: 'expired' })
    return jsonResponse(404, { success: false, error: 'not found' })
  })
  try {
    await assert.rejects(apiRequest('/data'), (error: unknown) => {
      assert.ok(error instanceof AuthError)
      assert.equal((error as AuthError).status, 401)
      return true
    })
    assert.equal(calls.filter((c) => c.url.endsWith('/auth/refresh')).length, 1)
    const dataCallsAfter = calls.filter((c) => c.url.endsWith('/data')).length
    await assert.rejects(async () => apiRequest('/data'), (error: unknown) => {
      assert.ok(error instanceof AuthError)
      assert.equal((error as AuthError).status, 401)
      return true
    })
    // Expired: no further fetch is issued without a token.
    assert.equal(calls.filter((c) => c.url.endsWith('/data')).length, dataCallsAfter)
  } finally {
    restore()
  }
})

test('LINK.1: merge preserves a custom abort reason from an already-aborted source', () => {
  const reason = new Error('caller stopped')
  const caller = new AbortController()
  caller.abort(reason)
  const session = new AbortController()
  const linked = linkAbortSignals(caller.signal, session.signal)
  assert.equal(linked.signal.aborted, true)
  assert.equal((linked.signal as { reason?: unknown }).reason, reason)
  linked.dispose()
})

test('LINK.2: merge aborts when either source aborts and dispose stops fallback forwarding', () => {
  const a = new AbortController()
  const b = new AbortController()
  const linked = linkAbortSignals(a.signal, b.signal)
  b.abort()
  assert.equal(linked.signal.aborted, true)
  linked.dispose()

  const anyFn = (AbortSignal as { any?: unknown }).any
  ;(AbortSignal as { any?: unknown }).any = undefined
  try {
    const c = new AbortController()
    const d = new AbortController()
    const fallback = linkAbortSignals(c.signal, d.signal)
    fallback.dispose()
    c.abort()
    d.abort()
    assert.equal(fallback.signal.aborted, false)
  } finally {
    ;(AbortSignal as { any?: unknown }).any = anyFn
  }
})
