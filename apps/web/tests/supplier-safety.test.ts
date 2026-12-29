import assert from 'node:assert/strict'
import test from 'node:test'
import {
  normalizeOptionalTextForCreate,
  normalizeOptionalTextForUpdate,
} from '../src/lib/optional-text.ts'
import {
  canManageSuppliers,
  canViewSuppliers,
  createOwnerAwareLock,
  createScopedRequestGate,
  createShopOperationGate,
  createShopSelectionLifetime,
  createSupplierScope,
  createWorkspaceLifetime,
  resolveSupplierAccess,
  supplierScopeKey,
} from '../src/lib/supplier-safety.ts'

test('P2-A1.1: only owner, admin, and manager can view or manage suppliers', () => {
  for (const role of ['owner', 'admin', 'manager']) {
    assert.equal(canViewSuppliers(role), true)
    assert.equal(canManageSuppliers(role), true)
  }
  for (const role of ['cashier', 'staff', 'unknown', '', null, undefined]) {
    assert.equal(canViewSuppliers(role), false)
    assert.equal(canManageSuppliers(role), false)
  }
})

test('P2-A1.2: supplier scope is immutable and keys differ by user, shop, and role', () => {
  const scope = createSupplierScope({ userId: 'user-1', shopId: 'shop-a', role: 'owner' })
  assert.ok(scope)
  assert.equal(Object.isFrozen(scope), true)
  assert.equal(supplierScopeKey(scope), supplierScopeKey({ userId: 'user-1', shopId: 'shop-a', role: 'owner' }))
  assert.notEqual(supplierScopeKey(scope), supplierScopeKey({ userId: 'user-2', shopId: 'shop-a', role: 'owner' }))
  assert.notEqual(supplierScopeKey(scope), supplierScopeKey({ userId: 'user-1', shopId: 'shop-b', role: 'owner' }))
  assert.notEqual(supplierScopeKey(scope), supplierScopeKey({ userId: 'user-1', shopId: 'shop-a', role: 'admin' }))
  assert.equal(createSupplierScope({ userId: '', shopId: 'shop-a', role: 'owner' }), null)
  assert.equal(createSupplierScope({ userId: 'user-1', shopId: '', role: 'owner' }), null)
  assert.equal(createSupplierScope({ userId: 'user-1', shopId: 'shop-a', role: '' }), null)
})

test('P2-A1.3: access resolution fails closed while authentication or shop context is loading', () => {
  const base = {
    authUserId: 'user-1',
    authSessionKey: 1,
    membershipAccountId: 'user-1',
    membershipSessionKey: 1,
    membershipValid: true,
    contextShops: [{ shopId: 'shop-a', role: 'owner' }],
    activeShopId: 'shop-a',
  }
  assert.deepEqual(resolveSupplierAccess({ ...base, authLoading: true, shopLoading: false }), { status: 'loading' })
  assert.deepEqual(resolveSupplierAccess({ ...base, authLoading: false, shopLoading: true }), { status: 'loading' })
})

test('P2-A1.4: missing user or active shop cannot authorize supplier access', () => {
  const base = {
    authLoading: false,
    shopLoading: false,
    authSessionKey: 1,
    membershipAccountId: 'user-1',
    membershipSessionKey: 1,
    membershipValid: true,
    contextShops: [{ shopId: 'shop-a', role: 'owner' }],
    activeShopId: 'shop-a',
  }
  assert.deepEqual(resolveSupplierAccess({ ...base, authUserId: null }), { status: 'denied' })
  assert.deepEqual(resolveSupplierAccess({ ...base, authUserId: undefined }), { status: 'denied' })
  assert.deepEqual(resolveSupplierAccess({ ...base, authUserId: 'user-1', activeShopId: null }), { status: 'no-shop' })
})

test('P2-A1.5: missing, stale, mismatched, or unresolved membership snapshots never authorize the current account', () => {
  const base = {
    authLoading: false,
    shopLoading: false,
    authUserId: 'new-user',
    authSessionKey: 2,
    membershipValid: true,
    activeShopId: 'shop-a',
    contextShops: [{ shopId: 'shop-a', role: 'owner' }],
  }
  assert.deepEqual(resolveSupplierAccess({ ...base, membershipAccountId: 'old-user', membershipSessionKey: 2 }), { status: 'denied' })
  assert.deepEqual(resolveSupplierAccess({ ...base, membershipAccountId: 'new-user', membershipSessionKey: 1 }), { status: 'denied' })
  assert.deepEqual(resolveSupplierAccess({ ...base, membershipAccountId: null, membershipSessionKey: null }), { status: 'denied' })
  assert.deepEqual(resolveSupplierAccess({ ...base, membershipAccountId: 'new-user', membershipSessionKey: 2, contextShops: [] }), { status: 'denied' })
  assert.deepEqual(resolveSupplierAccess({ ...base, membershipAccountId: 'new-user', membershipSessionKey: 2, contextShops: [{ shopId: 'shop-b', role: 'owner' }] }), { status: 'denied' })
})

test('P2-A1.6: cashier, staff, and unknown roles are denied even when the account-bound snapshot agrees', () => {
  for (const role of ['cashier', 'staff', 'auditor', '']) {
    assert.deepEqual(resolveSupplierAccess({
      authLoading: false,
      shopLoading: false,
      authUserId: 'user-1',
      authSessionKey: 3,
      membershipAccountId: 'user-1',
      membershipSessionKey: 3,
      membershipValid: true,
      contextShops: [{ shopId: 'shop-a', role }],
      activeShopId: 'shop-a',
    }), { status: 'denied' })
  }
})

test('P2-A1.7: matching owner, admin, and manager memberships resolve an allowed immutable scope', () => {
  for (const role of ['owner', 'admin', 'manager']) {
    const resolution = resolveSupplierAccess({
      authLoading: false,
      shopLoading: false,
      authUserId: 'user-1',
      authSessionKey: 4,
      membershipAccountId: 'user-1',
      membershipSessionKey: 4,
      membershipValid: true,
      contextShops: [{ shopId: 'shop-a', role }],
      activeShopId: 'shop-a',
    })
    assert.equal(resolution.status, 'allowed')
    if (resolution.status !== 'allowed') continue
    assert.equal(resolution.canManage, true)
    assert.deepEqual(resolution.scope, { userId: 'user-1', shopId: 'shop-a', role })
    assert.equal(Object.isFrozen(resolution.scope), true)
  }
})

test('P2-A1.8: workspace lifetime invalidates tokens on dispose and grants new tokens only after activation', () => {
  const lifetime = createWorkspaceLifetime()
  assert.equal(lifetime.isActive(), false)
  assert.equal(lifetime.capture(), null)

  lifetime.activate()
  const token = lifetime.capture()
  assert.ok(token)
  assert.equal(lifetime.isCurrent(token), true)

  lifetime.dispose()
  assert.equal(lifetime.isActive(), false)
  assert.equal(lifetime.isCurrent(token), false)
  assert.equal(lifetime.capture(), null)

  lifetime.activate()
  const nextToken = lifetime.capture()
  assert.ok(nextToken)
  assert.equal(lifetime.isCurrent(token), false)
  assert.equal(lifetime.isCurrent(nextToken), true)
})

test('P2-A1.9: A → B → A with the same scope key creates a new workspace lifetime and never revives original A requests', () => {
  const scopeA = createSupplierScope({ userId: 'user-1', shopId: 'shop-a', role: 'owner' })
  const scopeA2 = createSupplierScope({ userId: 'user-1', shopId: 'shop-a', role: 'owner' })
  const scopeB = createSupplierScope({ userId: 'user-1', shopId: 'shop-b', role: 'owner' })
  assert.ok(scopeA && scopeA2 && scopeB)
  assert.equal(supplierScopeKey(scopeA), supplierScopeKey(scopeA2))
  assert.notEqual(supplierScopeKey(scopeA), supplierScopeKey(scopeB))

  const lifetimeA = createWorkspaceLifetime()
  lifetimeA.activate()
  const gateA = createScopedRequestGate(lifetimeA)
  const originalAToken = gateA.begin()
  assert.ok(originalAToken)

  lifetimeA.dispose()
  gateA.invalidate()

  const lifetimeB = createWorkspaceLifetime()
  lifetimeB.activate()
  const gateB = createScopedRequestGate(lifetimeB)
  const bToken = gateB.begin()
  assert.ok(bToken)
  assert.equal(gateB.isCurrent(originalAToken), false)

  const lifetimeA2 = createWorkspaceLifetime()
  lifetimeA2.activate()
  const gateA2 = createScopedRequestGate(lifetimeA2)
  const newAToken = gateA2.begin()
  assert.ok(newAToken)
  assert.equal(lifetimeA2.isCurrent(originalAToken), false)
  assert.equal(gateA2.isCurrent(originalAToken), false)
  assert.equal(gateA2.isCurrent(newAToken), true)
  assert.equal(gateA.isCurrent(originalAToken), false)
})

test('P2-A1.10: StrictMode-style cleanup and re-execution invalidates first-effect requests but allows a new request', () => {
  const lifetime = createWorkspaceLifetime()
  lifetime.activate()
  const gate = createScopedRequestGate(lifetime)
  const firstEffectToken = gate.begin()
  assert.ok(firstEffectToken)

  gate.invalidate()
  lifetime.dispose()
  lifetime.activate()
  const secondEffectToken = gate.begin()
  assert.ok(secondEffectToken)

  assert.equal(gate.isCurrent(firstEffectToken), false)
  assert.equal(gate.isCurrent(secondEffectToken), true)
})

test('P2-A1.11: a newer query request invalidates the previous generation even before cleanup runs', () => {
  const lifetime = createWorkspaceLifetime()
  lifetime.activate()
  const gate = createScopedRequestGate(lifetime)
  const first = gate.begin()
  const second = gate.begin()
  assert.ok(first && second)
  assert.equal(gate.isCurrent(first), false)
  assert.equal(gate.isCurrent(second), true)

  gate.invalidate()
  assert.equal(gate.isCurrent(second), false)
  const third = gate.begin()
  assert.ok(third)
  assert.equal(gate.isCurrent(third), true)
  assert.equal(gate.isCurrent(second), false)
})

test('P2-A1.12: stale success and stale finally handlers cannot update rows, totals, loading, or error state', async () => {
  const lifetime = createWorkspaceLifetime()
  lifetime.activate()
  const gate = createScopedRequestGate(lifetime)
  const state = { rows: [] as string[], total: 0, loading: true, error: '' }

  const first = gate.begin()
  assert.ok(first)
  const firstPromise = Promise.resolve().then(() => {
    if (!gate.isCurrent(first)) return
    state.rows = ['old-shop']
    state.total = 99
  }).finally(() => {
    if (gate.isCurrent(first)) state.loading = false
  })

  const second = gate.begin()
  assert.ok(second)
  const secondPromise = Promise.resolve().then(() => {
    if (!gate.isCurrent(second)) return
    state.rows = ['new-shop']
    state.total = 1
  }).finally(() => {
    if (gate.isCurrent(second)) state.loading = false
  })

  await Promise.all([firstPromise, secondPromise])
  assert.deepEqual(state.rows, ['new-shop'])
  assert.equal(state.total, 1)
  assert.equal(state.loading, false)
  assert.equal(state.error, '')
})

test('P2-A1.13: stale errors and stale finally handlers after invalidation cannot affect the active query', async () => {
  const lifetime = createWorkspaceLifetime()
  lifetime.activate()
  const gate = createScopedRequestGate(lifetime)
  let loading = true
  let error = ''
  const errors: string[] = []

  const stale = gate.begin()
  assert.ok(stale)
  const stalePromise = Promise.reject(new Error('stale')).catch(() => {
    if (!gate.isCurrent(stale)) return
    errors.push('stale-error')
    error = 'stale'
  }).finally(() => {
    if (gate.isCurrent(stale)) loading = false
  })

  gate.invalidate()
  const current = gate.begin()
  assert.ok(current)
  const currentPromise = Promise.reject(new Error('current')).catch(() => {
    if (!gate.isCurrent(current)) return
    errors.push('current-error')
    error = 'current'
  }).finally(() => {
    if (gate.isCurrent(current)) loading = false
  })

  await Promise.all([stalePromise, currentPromise])
  assert.deepEqual(errors, ['current-error'])
  assert.equal(error, 'current')
  assert.equal(loading, false)

  const currentAfterError = gate.begin()
  assert.ok(currentAfterError)
  assert.equal(gate.isCurrent(stale), false)
  assert.equal(gate.isCurrent(current), false)
  assert.equal(gate.isCurrent(currentAfterError), true)
})

test('P2-A1.14: owner-aware lock blocks rapid duplicate acquisition synchronously', () => {
  const lock = createOwnerAwareLock()
  assert.equal(lock.isLocked(), false)
  const first = lock.tryAcquire()
  assert.ok(first)
  assert.equal(lock.isLocked(), true)
  assert.equal(lock.isOwner(first), true)
  assert.equal(lock.tryAcquire(), null)
  assert.equal(lock.isOwner(null), false)
  assert.equal(lock.isOwner(undefined), false)
  assert.equal(lock.release(first), true)
  assert.equal(lock.isLocked(), false)
  const second = lock.tryAcquire()
  assert.ok(second)
  assert.notEqual(second, first)
})

test('P2-A1.15: an old operation cannot release a newer operation lock or clear newer pending state', () => {
  const lock = createOwnerAwareLock()
  const first = lock.tryAcquire()
  assert.ok(first)
  assert.equal(lock.release(first), true)

  const second = lock.tryAcquire()
  assert.ok(second)
  assert.equal(lock.isOwner(second), true)
  assert.equal(lock.release(first), false)
  assert.equal(lock.isOwner(first), false)
  assert.equal(lock.isOwner(second), true)
  assert.equal(lock.isLocked(), true)
  assert.equal(lock.release(second), true)
  assert.equal(lock.isLocked(), false)
})

test('P2-A1.16: cleanup releaseCurrent releases the lock without letting the old owner release a later owner', () => {
  const lock = createOwnerAwareLock()
  const oldOwner = lock.tryAcquire()
  assert.ok(oldOwner)
  assert.equal(lock.releaseCurrent(), true)
  assert.equal(lock.isLocked(), false)
  assert.equal(lock.release(oldOwner), false)

  const newOwner = lock.tryAcquire()
  assert.ok(newOwner)
  assert.equal(lock.release(oldOwner), false)
  assert.equal(lock.isOwner(newOwner), true)
  assert.equal(lock.releaseCurrent(), true)
  assert.equal(lock.isLocked(), false)
})

test('P2-A1.17: failed membership refresh resolves unverified instead of denied or allowed and keeps identity checks first', () => {
  const base = {
    authLoading: false,
    shopLoading: false,
    authUserId: 'user-1',
    authSessionKey: 7,
    membershipAccountId: 'user-1',
    membershipSessionKey: 7,
    membershipValid: false,
    contextShops: [{ shopId: 'shop-a', role: 'owner' }],
    activeShopId: 'shop-a',
  }
  assert.deepEqual(resolveSupplierAccess(base), { status: 'unverified' })
  assert.deepEqual(resolveSupplierAccess({ ...base, activeShopId: null }), { status: 'unverified' })
  assert.deepEqual(resolveSupplierAccess({ ...base, membershipValid: true, activeShopId: null }), { status: 'no-shop' })
  assert.deepEqual(resolveSupplierAccess({ ...base, membershipAccountId: 'old-user' }), { status: 'denied' })
  assert.deepEqual(resolveSupplierAccess({ ...base, membershipSessionKey: 6 }), { status: 'denied' })
  assert.deepEqual(resolveSupplierAccess({ ...base, membershipValid: true, contextShops: [] }), { status: 'denied' })
  assert.equal(resolveSupplierAccess({ ...base, membershipValid: true }).status, 'allowed')
})

test('P2-A1.18: manual shop selection invalidates a delayed refresh token and later selections get new lifetimes', () => {
  const selection = createShopSelectionLifetime()
  const firstRefresh = selection.capture()
  const selected = selection.select()
  assert.equal(selection.isCurrent(firstRefresh), false)
  assert.equal(selection.isCurrent(selected), true)
  assert.equal(selection.isCurrent(selection.capture()), true)

  const secondRefresh = selection.capture()
  const selectedAgain = selection.select()
  assert.equal(selection.isCurrent(secondRefresh), false)
  assert.equal(selection.isCurrent(selected), false)
  assert.equal(selection.isCurrent(selectedAgain), true)

  const otherRenderer = createShopSelectionLifetime()
  const otherSelection = otherRenderer.select()
  assert.equal(selection.isCurrent(otherSelection), false)
  assert.equal(otherRenderer.isCurrent(selected), false)
  assert.equal(otherRenderer.isCurrent(otherSelection), true)
})

test('P2-A1.19: A → B → A invalidates an old mutation operation, permits a new one, and never revives the old token', () => {
  const selection = createShopSelectionLifetime()
  const gate = createShopOperationGate(selection)
  const originalA = gate.begin()
  const originalSelection = selection.capture()

  selection.select()
  selection.select()

  assert.equal(selection.isCurrent(originalSelection), false)
  assert.equal(gate.isCurrent(originalA), false)
  assert.equal(selection.isCurrent(originalSelection), false)

  const newA = gate.begin()
  assert.notEqual(newA.operationId, originalA.operationId)
  assert.equal(gate.isCurrent(originalA), false)
  assert.equal(gate.isCurrent(newA), true)
  assert.equal(gate.complete(originalA), false)
  assert.equal(gate.isCurrent(newA), true)
})

test('P2-A1.20: a newer mutation on the same selection preempts the older operation', () => {
  const selection = createShopSelectionLifetime()
  const gate = createShopOperationGate(selection)
  const first = gate.begin()
  const second = gate.begin()

  assert.equal(gate.isCurrent(first), false)
  assert.equal(gate.isCurrent(second), true)
  assert.equal(gate.complete(first), false)
  assert.equal(gate.isCurrent(second), true)
  assert.equal(gate.complete(second), true)
  assert.equal(gate.isCurrent(second), false)
})

test('P2-A1.21: a stale operation cannot release or clear a newer operation after a selection change', () => {
  const selection = createShopSelectionLifetime()
  const gate = createShopOperationGate(selection)
  const first = gate.begin()
  selection.select()
  const second = gate.begin()
  selection.select()
  const third = gate.begin()

  assert.equal(gate.complete(first), false)
  assert.equal(gate.complete(second), false)
  assert.equal(gate.isCurrent(third), true)
  assert.equal(gate.complete(third), true)
  assert.equal(gate.isCurrent(first), false)
  assert.equal(gate.isCurrent(second), false)
})

test('P2-A1.22: stale success and stale failure outcomes cannot mutate state or complete a newer operation', async () => {
  const selection = createShopSelectionLifetime()
  const gate = createShopOperationGate(selection)
  const stale = gate.begin()
  const current = gate.begin()
  let state = 'initial'
  const errors: string[] = []

  const staleSuccess = Promise.resolve('stale-success').then((value) => {
    if (!gate.isCurrent(stale)) return { status: 'stale' as const }
    state = value
    return { status: 'applied' as const, value }
  })
  const staleFailure = Promise.reject(new Error('stale-failure')).catch(() => {
    if (!gate.isCurrent(stale)) return { status: 'stale' as const }
    errors.push('stale-failure')
    return { status: 'applied' as const, value: null }
  })

  const [successOutcome, failureOutcome] = await Promise.all([staleSuccess, staleFailure])
  assert.deepEqual(successOutcome, { status: 'stale' })
  assert.deepEqual(failureOutcome, { status: 'stale' })
  assert.equal(state, 'initial')
  assert.deepEqual(errors, [])
  assert.equal(gate.complete(stale), false)
  assert.equal(gate.isCurrent(current), true)
  assert.equal(gate.complete(current), true)
})

test('P2-A3.1: create normalization omits empty optional text and trims valid values', () => {
  assert.equal(normalizeOptionalTextForCreate(undefined), undefined)
  assert.equal(normalizeOptionalTextForCreate(null), undefined)
  assert.equal(normalizeOptionalTextForCreate(''), undefined)
  assert.equal(normalizeOptionalTextForCreate('   '), undefined)
  assert.equal(normalizeOptionalTextForCreate('  +919876543210  '), '+919876543210')
  assert.equal(normalizeOptionalTextForCreate('  abc  ', (value) => value.toUpperCase()), 'ABC')
})

test('P2-A3.2: update normalization keeps undefined omitted and emits explicit null for empty values', () => {
  assert.equal(normalizeOptionalTextForUpdate(undefined), undefined)
  assert.equal(normalizeOptionalTextForUpdate(null), null)
  assert.equal(normalizeOptionalTextForUpdate(''), null)
  assert.equal(normalizeOptionalTextForUpdate('   '), null)
  assert.equal(normalizeOptionalTextForUpdate('  Updated value  '), 'Updated value')
  assert.equal(normalizeOptionalTextForUpdate('  abc  ', (value) => value.toUpperCase()), 'ABC')
})
