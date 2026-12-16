import assert from 'node:assert/strict'
import test from 'node:test'
import {
  acquireReceiveLock,
  canonicalReceiveSignature,
  clearPendingReceive,
  clearPendingReceiveIfCurrent,
  isAmbiguousReceiveError,
  isPendingReceiveRecordSubmittable,
  isReceiveLockSupported,
  normalizeReceiveItems,
  pendingReceiveStorageKey,
  quarantinePendingReceiveRecord,
  readPendingReceive,
  readPendingReceiveState,
  receiveLockName,
  reconcileAndClearPendingReceive,
  reconcilePendingReceive,
  resolveReceiveAttempt,
  shouldRetainPendingAfterError,
  writePendingReceive,
  writePendingReceiveIfCurrent,
  type LockManagerLike,
  type PendingReceiveOperation,
  type StorageLike,
} from '../src/lib/receive-idempotency.ts'

function createInspectableStorage() {
  const map = new Map<string, string>()
  const storage: StorageLike = {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value)
    },
    removeItem: (key) => {
      map.delete(key)
    },
  }
  return { storage, map }
}

function createLoggedStorage() {
  const map = new Map<string, string>()
  const events: string[] = []
  const storage: StorageLike = {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      events.push(`set:${key}`)
      map.set(key, value)
    },
    removeItem: (key) => {
      events.push(`remove:${key}`)
      map.delete(key)
    },
  }
  return { storage, map, events }
}

function createMemoryStorage(): StorageLike {
  return createInspectableStorage().storage
}

function createFailingStorage(): StorageLike {
  return {
    getItem() {
      throw new Error('storage access denied')
    },
    setItem() {
      throw new Error('storage access denied')
    },
    removeItem() {
      throw new Error('storage access denied')
    },
  }
}

function createWriteFailingStorage(initial: Record<string, string>): StorageLike {
  const map = new Map(Object.entries(initial))
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem() {
      throw new Error('storage write denied')
    },
    removeItem: (key) => {
      map.delete(key)
    },
  }
}

function createInspectableWriteFailingStorage(initial: Record<string, string>) {
  const map = new Map(Object.entries(initial))
  const storage: StorageLike = {
    getItem: (key) => map.get(key) ?? null,
    setItem() {
      throw new Error('storage write denied')
    },
    removeItem: (key) => {
      map.delete(key)
    },
  }
  return { storage, map }
}

function createInspectableRemoveFailingStorage(initial: Record<string, string>) {
  const map = new Map(Object.entries(initial))
  const storage: StorageLike = {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value)
    },
    removeItem() {
      throw new Error('storage remove denied')
    },
  }
  return { storage, map }
}

function corruptedRawFor(operation: PendingReceiveOperation): string {
  return JSON.stringify({ ...operation, items: 'corrupted-items-field' })
}

function createFakeLockManager() {
  let held = false
  const manager: LockManagerLike = {
    request(_name, options, callback) {
      if (options.ifAvailable && held) {
        return Promise.resolve(callback(null))
      }
      held = true
      const result = callback({ name: _name, mode: 'exclusive' })
      return Promise.resolve(result).finally(() => {
        held = false
      })
    },
  }
  return manager
}

function flush() {
  return new Promise<void>((resolve) => setTimeout(resolve, 0))
}

function seedPending(overrides: Partial<PendingReceiveOperation> = {}): PendingReceiveOperation {
  const items = overrides.items ?? [{ purchaseItemId: 'line-a', quantity: 5 }]
  return {
    idempotencyKey: overrides.idempotencyKey ?? 'key-original',
    signature: overrides.signature ?? canonicalReceiveSignature('pur-1', items),
    items,
    createdAt: overrides.createdAt ?? '2026-12-10T00:00:00.000Z',
  }
}

test('LQ-04.1: canonical signature ignores item order so equivalent retries match', () => {
  const a = canonicalReceiveSignature('pur-1', [
    { purchaseItemId: 'line-b', quantity: 2 },
    { purchaseItemId: 'line-a', quantity: 5 },
  ])
  const b = canonicalReceiveSignature('pur-1', [
    { purchaseItemId: 'line-a', quantity: 5 },
    { purchaseItemId: 'line-b', quantity: 2 },
  ])
  assert.equal(a, b)
})

test('LQ-04.2: a fresh operation mints one key and stores normalized items', () => {
  const resolution = resolveReceiveAttempt({
    purchaseId: 'pur-1',
    items: [
      { purchaseItemId: 'line-a', quantity: 5 },
      { purchaseItemId: 'line-b', quantity: 0 },
    ],
    existingPending: null,
    randomUuid: () => 'key-1',
    now: () => '2026-12-10T00:00:00.000Z',
  })
  assert.equal(resolution.reused, false)
  assert.equal(resolution.quantityChanged, false)
  assert.equal(resolution.idempotencyKey, 'key-1')
  assert.deepEqual(resolution.operation.items, [{ purchaseItemId: 'line-a', quantity: 5 }])
})

test('LQ-04.3: same-key retry with edited quantities reuses the retained key instead of minting a new one', () => {
  const existingPending = seedPending({ items: [{ purchaseItemId: 'line-a', quantity: 5 }] })
  const resolution = resolveReceiveAttempt({
    purchaseId: 'pur-1',
    items: [{ purchaseItemId: 'line-a', quantity: 4 }],
    existingPending,
    randomUuid: () => 'should-not-be-used',
  })
  assert.equal(resolution.reused, true)
  assert.equal(resolution.quantityChanged, true)
  assert.equal(resolution.idempotencyKey, 'key-original')
  assert.deepEqual(resolution.operation.items, [{ purchaseItemId: 'line-a', quantity: 4 }])
  assert.equal(resolution.operation.createdAt, existingPending.createdAt)
})

test('LQ-04.4: unresolved operation retains its key when identical quantities are retried', () => {
  const existingPending = seedPending({ items: [{ purchaseItemId: 'line-a', quantity: 3 }] })
  const resolution = resolveReceiveAttempt({
    purchaseId: 'pur-1',
    items: [{ purchaseItemId: 'line-a', quantity: 3 }],
    existingPending,
    randomUuid: () => 'should-not-be-used',
  })
  assert.equal(resolution.reused, true)
  assert.equal(resolution.quantityChanged, false)
  assert.equal(resolution.idempotencyKey, 'key-original')
})

test('LQ-04.5: receipt with matching key and matching normalized items reconciles as committed', () => {
  const pending = seedPending({ idempotencyKey: 'match-key', items: [{ purchaseItemId: 'line-a', quantity: 3 }] })
  const outcome = reconcilePendingReceive(pending, [
    { idempotencyKey: 'other-key', items: [{ purchaseItemId: 'line-a', quantity: 9 }] },
    { idempotencyKey: 'match-key', items: [{ purchaseItemId: 'line-a', quantity: 3 }] },
  ])
  assert.equal(outcome, 'committed')
})

test('LQ-04.6: receipt with matching key but different quantities reconciles as committed_with_different_items', () => {
  const pending = seedPending({ idempotencyKey: 'edited-key', items: [{ purchaseItemId: 'line-a', quantity: 4 }] })
  const outcome = reconcilePendingReceive(pending, [
    { idempotencyKey: 'edited-key', items: [{ purchaseItemId: 'line-a', quantity: 5 }] },
  ])
  assert.equal(outcome, 'committed_with_different_items')
})

test('LQ-04.7: receipt with matching key but no item detail reconciles as committed_unverified_items', () => {
  const pending = seedPending({ idempotencyKey: 'legacy-key' })
  assert.equal(reconcilePendingReceive(pending, [{ idempotencyKey: 'legacy-key' }]), 'committed_unverified_items')
  assert.equal(reconcilePendingReceive(pending, [{ idempotencyKey: 'legacy-key', items: [] }]), 'committed_unverified_items')
})

test('LQ-04.8: no receipt for the exact key reconciles as unresolved (absence is not proof of failure)', () => {
  const pending = seedPending({ idempotencyKey: 'still-processing' })
  assert.equal(reconcilePendingReceive(pending, [{ idempotencyKey: 'other-key' }]), 'unresolved')
  assert.equal(reconcilePendingReceive(pending, []), 'unresolved')
  assert.equal(reconcilePendingReceive(null, [{ idempotencyKey: 'still-processing' }]), 'unresolved')
})

test('LQ-04.9: storage write failure is reported so a brand-new submission can be blocked', () => {
  const storage = createFailingStorage()
  const operation = seedPending()
  assert.equal(writePendingReceive('user-1', 'shop-1', 'pur-1', operation, storage), false)
  assert.equal(readPendingReceive('user-1', 'shop-1', 'pur-1', storage), null)
  assert.doesNotThrow(() => clearPendingReceive('user-1', 'shop-1', 'pur-1', storage))
})

test('LQ-04.10: ambiguous original followed by a definitive-looking retry still retains the key', () => {
  assert.equal(shouldRetainPendingAfterError(400, true), true)
  assert.equal(shouldRetainPendingAfterError(403, true), true)
  assert.equal(shouldRetainPendingAfterError(404, true), true)
  assert.equal(shouldRetainPendingAfterError(422, true), true)
  assert.equal(shouldRetainPendingAfterError(undefined, true), true)
  assert.equal(shouldRetainPendingAfterError(503, true), true)

  assert.equal(shouldRetainPendingAfterError(400, false), false)
  assert.equal(shouldRetainPendingAfterError(403, false), false)
  assert.equal(shouldRetainPendingAfterError(404, false), false)
  assert.equal(shouldRetainPendingAfterError(422, false), false)

  assert.equal(shouldRetainPendingAfterError(undefined, false), true)
  assert.equal(shouldRetainPendingAfterError(0, false), true)
  assert.equal(shouldRetainPendingAfterError(409, false), true)
  assert.equal(shouldRetainPendingAfterError(429, false), true)
  assert.equal(shouldRetainPendingAfterError(500, false), true)
})

test('LQ-04.11: reload recovery reads back the retained key and the latest edited quantities', () => {
  const storage = createMemoryStorage()
  const operation = seedPending({ idempotencyKey: 'reload-key', items: [{ purchaseItemId: 'line-a', quantity: 2 }] })
  assert.equal(writePendingReceive('user-1', 'shop-1', 'pur-1', operation, storage), true)
  assert.deepEqual(readPendingReceive('user-1', 'shop-1', 'pur-1', storage), operation)

  const edited = resolveReceiveAttempt({
    purchaseId: 'pur-1',
    items: [{ purchaseItemId: 'line-a', quantity: 6 }],
    existingPending: readPendingReceive('user-1', 'shop-1', 'pur-1', storage),
  })
  assert.equal(writePendingReceive('user-1', 'shop-1', 'pur-1', edited.operation, storage), true)
  const recovered = readPendingReceive('user-1', 'shop-1', 'pur-1', storage)
  assert.equal(recovered?.idempotencyKey, 'reload-key')
  assert.deepEqual(recovered?.items, [{ purchaseItemId: 'line-a', quantity: 6 }])
})

test('LQ-04.12: two independent fresh contexts mint different keys (documented cross-tab/device residual)', () => {
  let counter = 0
  const randomUuid = () => `key-${++counter}`
  const first = resolveReceiveAttempt({ purchaseId: 'pur-1', items: [{ purchaseItemId: 'line-a', quantity: 2 }], existingPending: null, randomUuid })
  const second = resolveReceiveAttempt({ purchaseId: 'pur-1', items: [{ purchaseItemId: 'line-a', quantity: 2 }], existingPending: null, randomUuid })
  assert.notEqual(first.idempotencyKey, second.idempotencyKey)

  const shared = resolveReceiveAttempt({
    purchaseId: 'pur-1',
    items: [{ purchaseItemId: 'line-a', quantity: 2 }],
    existingPending: first.operation,
    randomUuid,
  })
  assert.equal(shared.idempotencyKey, first.idempotencyKey)
  assert.equal(shared.reused, true)
})

test('LQ-04.13: pending tracking is isolated by userId, shopId and purchaseId and stores no secrets', () => {
  const storage = createMemoryStorage()
  const op = seedPending({ idempotencyKey: 'user1-shop1-pur1' })
  writePendingReceive('user-1', 'shop-1', 'pur-1', op, storage)

  assert.equal(readPendingReceive('user-2', 'shop-1', 'pur-1', storage), null)
  assert.equal(readPendingReceive('user-1', 'shop-2', 'pur-1', storage), null)
  assert.equal(readPendingReceive('user-1', 'shop-1', 'pur-2', storage), null)
  assert.deepEqual(readPendingReceive('user-1', 'shop-1', 'pur-1', storage), op)

  const key = pendingReceiveStorageKey('user-1', 'shop-1', 'pur-1')
  assert.ok(key)
  const raw = storage.getItem(key) ?? ''
  assert.equal(raw.includes('token'), false)
  assert.equal(raw.includes('password'), false)
})

test('LQ-04.14: normalize drops non-positive quantities and sorts by purchaseItemId', () => {
  assert.deepEqual(
    normalizeReceiveItems([
      { purchaseItemId: 'line-c', quantity: 1 },
      { purchaseItemId: 'line-a', quantity: 0 },
      { purchaseItemId: 'line-b', quantity: 3 },
    ]),
    [
      { purchaseItemId: 'line-b', quantity: 3 },
      { purchaseItemId: 'line-c', quantity: 1 },
    ],
  )
})

test('LQ-04.15: classifies ambiguous network/5xx/409/401 errors separately from definite 4xx rejections', () => {
  assert.equal(isAmbiguousReceiveError(undefined), true)
  assert.equal(isAmbiguousReceiveError(0), true)
  assert.equal(isAmbiguousReceiveError(408), true)
  assert.equal(isAmbiguousReceiveError(409), true)
  assert.equal(isAmbiguousReceiveError(401), true)
  assert.equal(isAmbiguousReceiveError(500), true)
  assert.equal(isAmbiguousReceiveError(503), true)

  assert.equal(isAmbiguousReceiveError(400), false)
  assert.equal(isAmbiguousReceiveError(403), false)
  assert.equal(isAmbiguousReceiveError(404), false)
  assert.equal(isAmbiguousReceiveError(422), false)
})

test('LQ-04.16: exclusive lock is acquired once, reports busy, and can be reacquired after release', async () => {
  const locks = createFakeLockManager()
  const first = await acquireReceiveLock({ shopId: 'shop-1', purchaseId: 'pur-1', locks })
  assert.equal(first.status, 'acquired')
  if (first.status !== 'acquired') return

  const busy = await acquireReceiveLock({ shopId: 'shop-1', purchaseId: 'pur-1', locks })
  assert.equal(busy.status, 'busy')
  if (busy.status === 'acquired') busy.handle.release()

  first.handle.release()
  first.handle.release()
  await flush()

  const next = await acquireReceiveLock({ shopId: 'shop-1', purchaseId: 'pur-1', locks })
  assert.equal(next.status, 'acquired')
  if (next.status === 'acquired') {
    next.handle.release()
    await flush()
  }
})

test('LQ-04.17: lock scope is shop and purchase only, and unsupported lock managers fail closed', async () => {
  assert.equal(receiveLockName('shop-1', 'pur-1'), receiveLockName('shop-1', 'pur-1'))
  assert.notEqual(receiveLockName('shop-1', 'pur-1'), receiveLockName('shop-1', 'pur-2'))
  assert.notEqual(receiveLockName('shop-1', 'pur-1'), receiveLockName('shop-2', 'pur-1'))
  assert.equal(isReceiveLockSupported(null), false)
  const result = await acquireReceiveLock({ shopId: 'shop-1', purchaseId: 'pur-1', locks: null })
  assert.equal(result.status, 'unsupported')
})

test('LQ-04.18: lock acquisition failure is reported explicitly', async () => {
  const locks: LockManagerLike = {
    request() {
      throw new Error('lock manager failed')
    },
  }
  const result = await acquireReceiveLock({ shopId: 'shop-1', purchaseId: 'pur-1', locks })
  assert.equal(result.status, 'error')
})

test('LQ-04.19: release is deferred while a request is in flight and idempotent afterwards', async () => {
  const locks = createFakeLockManager()
  const first = await acquireReceiveLock({ shopId: 'shop-1', purchaseId: 'pur-1', locks })
  assert.equal(first.status, 'acquired')
  if (first.status !== 'acquired') return

  first.handle.beginRequest()
  first.handle.release()
  const busyWhileInFlight = await acquireReceiveLock({ shopId: 'shop-1', purchaseId: 'pur-1', locks })
  assert.equal(busyWhileInFlight.status, 'busy')
  if (busyWhileInFlight.status === 'acquired') busyWhileInFlight.handle.release()

  first.handle.endRequest()
  first.handle.endRequest()
  await flush()
  const afterSettle = await acquireReceiveLock({ shopId: 'shop-1', purchaseId: 'pur-1', locks })
  assert.equal(afterSettle.status, 'acquired')
  if (afterSettle.status === 'acquired') {
    afterSettle.handle.release()
    await flush()
  }
})

test('LQ-04.20: pending record states are distinguished without deleting corrupted data', () => {
  const { storage, map } = createInspectableStorage()
  const baseKey = pendingReceiveStorageKey('user-1', 'shop-1', 'pur-1')
  assert.ok(baseKey)

  assert.equal(readPendingReceiveState('user-1', 'shop-1', 'pur-1', storage).status, 'missing')

  const valid = seedPending({ idempotencyKey: 'valid-key' })
  writePendingReceive('user-1', 'shop-1', 'pur-1', valid, storage)
  const validState = readPendingReceiveState('user-1', 'shop-1', 'pur-1', storage)
  assert.equal(validState.status, 'valid')
  if (validState.status === 'valid') assert.equal(validState.operation.idempotencyKey, 'valid-key')

  const corruptRaw = '{not valid json'
  storage.setItem(baseKey, corruptRaw)
  const corruptState = readPendingReceiveState('user-1', 'shop-1', 'pur-1', storage)
  assert.equal(corruptState.status, 'corrupted')
  if (corruptState.status === 'corrupted') {
    assert.equal(corruptState.raw, corruptRaw)
    assert.equal(corruptState.recovered, null)
  }
  assert.equal(map.get(baseKey), corruptRaw)
  assert.equal(isPendingReceiveRecordSubmittable(corruptState), false)

  assert.equal(readPendingReceiveState('user-1', 'shop-1', 'pur-1', createFailingStorage()).status, 'inaccessible')
})

test('LQ-04.21: corrupted record with a validated context key is recoverable; mismatched context is not', () => {
  const { storage, map } = createInspectableStorage()
  const baseKey = pendingReceiveStorageKey('user-1', 'shop-1', 'pur-1')
  assert.ok(baseKey)
  const items = [{ purchaseItemId: 'line-a', quantity: 2 }]
  const raw = JSON.stringify({
    idempotencyKey: 'recovered-key',
    signature: canonicalReceiveSignature('pur-1', items),
    items: 'corrupted-items-field',
    createdAt: '2026-12-10T00:00:00.000Z',
  })
  storage.setItem(baseKey, raw)
  const state = readPendingReceiveState('user-1', 'shop-1', 'pur-1', storage)
  assert.equal(state.status, 'corrupted')
  if (state.status === 'corrupted') {
    assert.equal(state.recovered?.idempotencyKey, 'recovered-key')
    assert.deepEqual(state.recovered?.items, items)
  }
  assert.equal(isPendingReceiveRecordSubmittable(state), true)
  assert.equal(map.get(baseKey), raw)

  const mismatched = JSON.stringify({
    idempotencyKey: 'foreign-key',
    signature: canonicalReceiveSignature('other-purchase', items),
    items: 'corrupted-items-field',
    createdAt: '2026-12-10T00:00:00.000Z',
  })
  storage.setItem(baseKey, mismatched)
  const mismatchedState = readPendingReceiveState('user-1', 'shop-1', 'pur-1', storage)
  assert.equal(mismatchedState.status, 'corrupted')
  if (mismatchedState.status === 'corrupted') assert.equal(mismatchedState.recovered, null)
  assert.equal(isPendingReceiveRecordSubmittable(mismatchedState), false)
  assert.equal(map.get(baseKey), mismatched)

  const wellFormedButForeign = JSON.stringify({
    idempotencyKey: 'well-formed-foreign-key',
    signature: canonicalReceiveSignature('other-purchase', items),
    items,
    createdAt: '2026-12-10T00:00:00.000Z',
  })
  storage.setItem(baseKey, wellFormedButForeign)
  const foreignState = readPendingReceiveState('user-1', 'shop-1', 'pur-1', storage)
  assert.equal(foreignState.status, 'corrupted')
  if (foreignState.status === 'corrupted') assert.equal(foreignState.recovered, null)
  assert.equal(isPendingReceiveRecordSubmittable(foreignState), false)
  assert.equal(map.get(baseKey), wellFormedButForeign)
})

test('LQ-04.22: write failure preserves the original stored unresolved record and key', () => {
  const original = seedPending({ idempotencyKey: 'preserved-key', items: [{ purchaseItemId: 'line-a', quantity: 2 }] })
  const key = pendingReceiveStorageKey('user-1', 'shop-1', 'pur-1')
  assert.ok(key)
  const storage = createWriteFailingStorage({ [key]: JSON.stringify(original) })

  const edited = resolveReceiveAttempt({
    purchaseId: 'pur-1',
    items: [{ purchaseItemId: 'line-a', quantity: 7 }],
    existingPending: original,
  })
  assert.equal(writePendingReceive('user-1', 'shop-1', 'pur-1', edited.operation, storage), false)

  const state = readPendingReceiveState('user-1', 'shop-1', 'pur-1', storage)
  assert.equal(state.status, 'valid')
  if (state.status === 'valid') {
    assert.equal(state.operation.idempotencyKey, 'preserved-key')
    assert.deepEqual(state.operation.items, [{ purchaseItemId: 'line-a', quantity: 2 }])
  }
})

test('LQ-04.23: quarantining a corrupted record preserves the raw value for investigation', () => {
  const { storage, map } = createInspectableStorage()
  const key = pendingReceiveStorageKey('user-1', 'shop-1', 'pur-1')
  assert.ok(key)
  const raw = '{corrupted'
  storage.setItem(key, raw)

  assert.equal(quarantinePendingReceiveRecord('user-1', 'shop-1', 'pur-1', raw, storage), true)
  const quarantineKeys = Array.from(map.keys()).filter((entry) => entry.startsWith(`${key}:quarantine:`))
  assert.equal(quarantineKeys.length, 1)
  assert.equal(map.get(quarantineKeys[0]), raw)
  assert.equal(quarantinePendingReceiveRecord('user-1', 'shop-1', 'pur-1', raw, createFailingStorage()), false)
})

test('LQ-04.24: recovered corrupted record is quarantined before the reconciled key is cleared', () => {
  const { storage, map, events } = createLoggedStorage()
  const key = pendingReceiveStorageKey('user-1', 'shop-1', 'pur-1')
  assert.ok(key)
  const expected = seedPending({ idempotencyKey: 'recovered-key', items: [{ purchaseItemId: 'line-a', quantity: 2 }] })
  const raw = corruptedRawFor(expected)
  storage.setItem(key, raw)
  events.length = 0

  const result = reconcileAndClearPendingReceive({
    userId: 'user-1',
    shopId: 'shop-1',
    purchaseId: 'pur-1',
    expected,
    receipts: [{ idempotencyKey: expected.idempotencyKey, items: expected.items }],
    storage,
  })

  assert.equal(result.status, 'finalized')
  if (result.status === 'finalized') assert.equal(result.outcome, 'committed')
  assert.equal(map.has(key), false)
  const quarantineKeys = Array.from(map.keys()).filter((entry) => entry.startsWith(`${key}:quarantine:`))
  assert.equal(quarantineKeys.length, 1)
  assert.equal(map.get(quarantineKeys[0]), raw)
  const quarantineWrite = events.findIndex((event) => event.startsWith(`set:${key}:quarantine:`))
  const pendingClear = events.indexOf(`remove:${key}`)
  assert.ok(quarantineWrite >= 0)
  assert.ok(pendingClear >= 0)
  assert.ok(quarantineWrite < pendingClear)
})

test('LQ-04.25: quarantine write failure preserves the corrupted record and fails closed', () => {
  const key = pendingReceiveStorageKey('user-1', 'shop-1', 'pur-1')
  assert.ok(key)
  const expected = seedPending({ idempotencyKey: 'quarantine-fails-key' })
  const raw = corruptedRawFor(expected)
  const { storage, map } = createInspectableWriteFailingStorage({ [key]: raw })

  const result = reconcileAndClearPendingReceive({
    userId: 'user-1',
    shopId: 'shop-1',
    purchaseId: 'pur-1',
    expected,
    receipts: [{ idempotencyKey: expected.idempotencyKey, items: expected.items }],
    storage,
  })

  assert.equal(result.status, 'preserved')
  if (result.status === 'preserved') assert.equal(result.reason, 'storage_failure')
  assert.equal(map.get(key), raw)
  assert.equal(Array.from(map.keys()).some((entry) => entry.startsWith(`${key}:quarantine:`)), false)
})

test('LQ-04.26: a newer or mismatched pending operation is never cleared', () => {
  const { storage, map } = createInspectableStorage()
  const key = pendingReceiveStorageKey('user-1', 'shop-1', 'pur-1')
  assert.ok(key)
  const expected = seedPending({ idempotencyKey: 'original-key', items: [{ purchaseItemId: 'line-a', quantity: 2 }] })
  const receipts = [{ idempotencyKey: expected.idempotencyKey, items: expected.items }]

  const newer = seedPending({ idempotencyKey: 'newer-key', items: [{ purchaseItemId: 'line-a', quantity: 7 }] })
  writePendingReceive('user-1', 'shop-1', 'pur-1', newer, storage)
  const differentKeyResult = reconcileAndClearPendingReceive({
    userId: 'user-1', shopId: 'shop-1', purchaseId: 'pur-1', expected, receipts, storage,
  })
  assert.equal(differentKeyResult.status, 'preserved')
  if (differentKeyResult.status === 'preserved') assert.equal(differentKeyResult.reason, 'record_changed')
  assert.equal(map.get(key), JSON.stringify(newer))

  const editedWithSameKey = seedPending({ idempotencyKey: expected.idempotencyKey, items: [{ purchaseItemId: 'line-a', quantity: 9 }] })
  writePendingReceive('user-1', 'shop-1', 'pur-1', editedWithSameKey, storage)
  const editedResult = reconcileAndClearPendingReceive({
    userId: 'user-1', shopId: 'shop-1', purchaseId: 'pur-1', expected, receipts, storage,
  })
  assert.equal(editedResult.status, 'preserved')
  if (editedResult.status === 'preserved') assert.equal(editedResult.reason, 'record_changed')
  assert.equal(map.get(key), JSON.stringify(editedWithSameKey))
  assert.equal(Array.from(map.keys()).some((entry) => entry.startsWith(`${key}:quarantine:`)), false)
})

test('LQ-04.27: a matching valid pending record still reconciles and clears normally', () => {
  const { storage, map } = createInspectableStorage()
  const key = pendingReceiveStorageKey('user-1', 'shop-1', 'pur-1')
  assert.ok(key)
  const expected = seedPending({ idempotencyKey: 'valid-reconcile-key' })
  writePendingReceive('user-1', 'shop-1', 'pur-1', expected, storage)

  const result = reconcileAndClearPendingReceive({
    userId: 'user-1',
    shopId: 'shop-1',
    purchaseId: 'pur-1',
    expected,
    receipts: [{ idempotencyKey: expected.idempotencyKey, items: expected.items }],
    storage,
  })

  assert.equal(result.status, 'finalized')
  if (result.status === 'finalized') assert.equal(result.outcome, 'committed')
  assert.equal(map.has(key), false)
  assert.equal(Array.from(map.keys()).some((entry) => entry.startsWith(`${key}:quarantine:`)), false)
})

test('LQ-04.28: inaccessible storage during reconciliation preserves the record and fails closed', () => {
  const expected = seedPending({ idempotencyKey: 'inaccessible-key' })
  const result = reconcileAndClearPendingReceive({
    userId: 'user-1',
    shopId: 'shop-1',
    purchaseId: 'pur-1',
    expected,
    receipts: [{ idempotencyKey: expected.idempotencyKey, items: expected.items }],
    storage: createFailingStorage(),
  })

  assert.equal(result.status, 'preserved')
  if (result.status === 'preserved') assert.equal(result.reason, 'storage_failure')
})

test('LQ-04.29: clearing the exact current record removes it without quarantine', () => {
  const { storage, map } = createInspectableStorage()
  const key = pendingReceiveStorageKey('user-1', 'shop-1', 'pur-1')
  assert.ok(key)
  const expected = seedPending({ idempotencyKey: 'exact-clear-key' })
  writePendingReceive('user-1', 'shop-1', 'pur-1', expected, storage)

  const result = clearPendingReceiveIfCurrent({
    userId: 'user-1', shopId: 'shop-1', purchaseId: 'pur-1', expected, storage,
  })

  assert.equal(result.status, 'cleared')
  assert.equal(map.has(key), false)
  assert.equal(Array.from(map.keys()).some((entry) => entry.startsWith(`${key}:quarantine:`)), false)
})

test('LQ-04.30: clearing preserves a changed key or changed signature', () => {
  const { storage, map } = createInspectableStorage()
  const key = pendingReceiveStorageKey('user-1', 'shop-1', 'pur-1')
  assert.ok(key)
  const expected = seedPending({ idempotencyKey: 'expected-key', items: [{ purchaseItemId: 'line-a', quantity: 2 }] })

  const differentKey = seedPending({ idempotencyKey: 'different-key', items: [{ purchaseItemId: 'line-a', quantity: 4 }] })
  writePendingReceive('user-1', 'shop-1', 'pur-1', differentKey, storage)
  const keyResult = clearPendingReceiveIfCurrent({
    userId: 'user-1', shopId: 'shop-1', purchaseId: 'pur-1', expected, storage,
  })
  assert.equal(keyResult.status, 'preserved')
  if (keyResult.status === 'preserved') assert.equal(keyResult.reason, 'record_changed')
  assert.equal(map.get(key), JSON.stringify(differentKey))

  const sameKeyEdited = seedPending({ idempotencyKey: expected.idempotencyKey, items: [{ purchaseItemId: 'line-a', quantity: 9 }] })
  writePendingReceive('user-1', 'shop-1', 'pur-1', sameKeyEdited, storage)
  const signatureResult = clearPendingReceiveIfCurrent({
    userId: 'user-1', shopId: 'shop-1', purchaseId: 'pur-1', expected, storage,
  })
  assert.equal(signatureResult.status, 'preserved')
  if (signatureResult.status === 'preserved') assert.equal(signatureResult.reason, 'record_changed')
  assert.equal(map.get(key), JSON.stringify(sameKeyEdited))
})

test('LQ-04.31: clearing a missing record reports missing', () => {
  const result = clearPendingReceiveIfCurrent({
    userId: 'user-1', shopId: 'shop-1', purchaseId: 'pur-1', expected: seedPending(), storage: createMemoryStorage(),
  })
  assert.equal(result.status, 'missing')
})

test('LQ-04.32: clearing preserves an unrecoverable corrupted record', () => {
  const { storage, map } = createInspectableStorage()
  const key = pendingReceiveStorageKey('user-1', 'shop-1', 'pur-1')
  assert.ok(key)
  const raw = '{corrupted'
  storage.setItem(key, raw)

  const result = clearPendingReceiveIfCurrent({
    userId: 'user-1', shopId: 'shop-1', purchaseId: 'pur-1', expected: seedPending(), storage,
  })

  assert.equal(result.status, 'preserved')
  if (result.status === 'preserved') assert.equal(result.reason, 'record_unreadable')
  assert.equal(map.get(key), raw)
})

test('LQ-04.33: clearing a recovered corrupted record quarantines before removal', () => {
  const { storage, map, events } = createLoggedStorage()
  const key = pendingReceiveStorageKey('user-1', 'shop-1', 'pur-1')
  assert.ok(key)
  const expected = seedPending({ idempotencyKey: 'recover-clear-key' })
  const raw = corruptedRawFor(expected)
  storage.setItem(key, raw)
  events.length = 0

  const result = clearPendingReceiveIfCurrent({
    userId: 'user-1', shopId: 'shop-1', purchaseId: 'pur-1', expected, storage,
  })

  assert.equal(result.status, 'cleared')
  assert.equal(map.has(key), false)
  const quarantineKeys = Array.from(map.keys()).filter((entry) => entry.startsWith(`${key}:quarantine:`))
  assert.equal(quarantineKeys.length, 1)
  assert.equal(map.get(quarantineKeys[0]), raw)
  assert.ok(events.findIndex((event) => event.startsWith(`set:${key}:quarantine:`)) < events.indexOf(`remove:${key}`))
})

test('LQ-04.34: quarantine failure blocks clearing the recovered record', () => {
  const key = pendingReceiveStorageKey('user-1', 'shop-1', 'pur-1')
  assert.ok(key)
  const expected = seedPending({ idempotencyKey: 'quarantine-clear-key' })
  const raw = corruptedRawFor(expected)
  const { storage, map } = createInspectableWriteFailingStorage({ [key]: raw })

  const result = clearPendingReceiveIfCurrent({
    userId: 'user-1', shopId: 'shop-1', purchaseId: 'pur-1', expected, storage,
  })

  assert.equal(result.status, 'preserved')
  if (result.status === 'preserved') assert.equal(result.reason, 'storage_failure')
  assert.equal(map.get(key), raw)
  assert.equal(Array.from(map.keys()).some((entry) => entry.startsWith(`${key}:quarantine:`)), false)
})

test('LQ-04.35: remove failure preserves the current record and fails closed', () => {
  const key = pendingReceiveStorageKey('user-1', 'shop-1', 'pur-1')
  assert.ok(key)
  const expected = seedPending({ idempotencyKey: 'remove-fails-key' })
  const { storage, map } = createInspectableRemoveFailingStorage({ [key]: JSON.stringify(expected) })

  const result = clearPendingReceiveIfCurrent({
    userId: 'user-1', shopId: 'shop-1', purchaseId: 'pur-1', expected, storage,
  })

  assert.equal(result.status, 'preserved')
  if (result.status === 'preserved') assert.equal(result.reason, 'storage_failure')
  assert.equal(map.get(key), JSON.stringify(expected))
})

test('LQ-04.36: a fresh write succeeds only while the key is absent', () => {
  const { storage, map } = createInspectableStorage()
  const key = pendingReceiveStorageKey('user-1', 'shop-1', 'pur-1')
  assert.ok(key)
  const operation = seedPending({ idempotencyKey: 'fresh-write-key' })

  const freshResult = writePendingReceiveIfCurrent({
    userId: 'user-1', shopId: 'shop-1', purchaseId: 'pur-1', expected: null, operation, storage,
  })
  assert.equal(freshResult.status, 'written')
  assert.equal(map.get(key), JSON.stringify(operation))

  const occupiedResult = writePendingReceiveIfCurrent({
    userId: 'user-1', shopId: 'shop-1', purchaseId: 'pur-1', expected: null, operation: seedPending({ idempotencyKey: 'other' }), storage,
  })
  assert.equal(occupiedResult.status, 'preserved')
  if (occupiedResult.status === 'preserved') assert.equal(occupiedResult.reason, 'record_changed')
  assert.equal(map.get(key), JSON.stringify(operation))
})

test('LQ-04.37: guarded updates preserve changed keys and changed signatures', () => {
  const { storage, map } = createInspectableStorage()
  const key = pendingReceiveStorageKey('user-1', 'shop-1', 'pur-1')
  assert.ok(key)
  const expected = seedPending({ idempotencyKey: 'update-expected-key', items: [{ purchaseItemId: 'line-a', quantity: 2 }] })

  const differentKey = seedPending({ idempotencyKey: 'update-other-key', items: [{ purchaseItemId: 'line-a', quantity: 3 }] })
  writePendingReceive('user-1', 'shop-1', 'pur-1', differentKey, storage)
  const keyResult = writePendingReceiveIfCurrent({
    userId: 'user-1', shopId: 'shop-1', purchaseId: 'pur-1', expected, operation: seedPending({ idempotencyKey: 'replacement' }), storage,
  })
  assert.equal(keyResult.status, 'preserved')
  if (keyResult.status === 'preserved') assert.equal(keyResult.reason, 'record_changed')
  assert.equal(map.get(key), JSON.stringify(differentKey))

  const sameKeyEdited = seedPending({ idempotencyKey: expected.idempotencyKey, items: [{ purchaseItemId: 'line-a', quantity: 8 }] })
  writePendingReceive('user-1', 'shop-1', 'pur-1', sameKeyEdited, storage)
  const signatureResult = writePendingReceiveIfCurrent({
    userId: 'user-1', shopId: 'shop-1', purchaseId: 'pur-1', expected, operation: seedPending({ idempotencyKey: 'replacement' }), storage,
  })
  assert.equal(signatureResult.status, 'preserved')
  if (signatureResult.status === 'preserved') assert.equal(signatureResult.reason, 'record_changed')
  assert.equal(map.get(key), JSON.stringify(sameKeyEdited))
})

test('LQ-04.38: guarded update of a recovered record quarantines before replacing it', () => {
  const { storage, map, events } = createLoggedStorage()
  const key = pendingReceiveStorageKey('user-1', 'shop-1', 'pur-1')
  assert.ok(key)
  const expected = seedPending({ idempotencyKey: 'recover-write-key', items: [{ purchaseItemId: 'line-a', quantity: 2 }] })
  const raw = corruptedRawFor(expected)
  storage.setItem(key, raw)
  events.length = 0
  const updated = seedPending({ idempotencyKey: expected.idempotencyKey, items: [{ purchaseItemId: 'line-a', quantity: 4 }], createdAt: expected.createdAt })

  const result = writePendingReceiveIfCurrent({
    userId: 'user-1', shopId: 'shop-1', purchaseId: 'pur-1', expected, operation: updated, storage,
  })

  assert.equal(result.status, 'written')
  assert.equal(map.get(key), JSON.stringify(updated))
  const quarantineKeys = Array.from(map.keys()).filter((entry) => entry.startsWith(`${key}:quarantine:`))
  assert.equal(quarantineKeys.length, 1)
  assert.equal(map.get(quarantineKeys[0]), raw)
  assert.ok(events.findIndex((event) => event.startsWith(`set:${key}:quarantine:`)) < events.indexOf(`set:${key}`))
})

test('LQ-04.39: quarantine failure during guarded update leaves the record untouched', () => {
  const key = pendingReceiveStorageKey('user-1', 'shop-1', 'pur-1')
  assert.ok(key)
  const expected = seedPending({ idempotencyKey: 'recover-write-fails-key' })
  const raw = corruptedRawFor(expected)
  const { storage, map } = createInspectableWriteFailingStorage({ [key]: raw })

  const result = writePendingReceiveIfCurrent({
    userId: 'user-1', shopId: 'shop-1', purchaseId: 'pur-1', expected, operation: seedPending({ idempotencyKey: expected.idempotencyKey, items: [{ purchaseItemId: 'line-a', quantity: 4 }] }), storage,
  })

  assert.equal(result.status, 'preserved')
  if (result.status === 'preserved') assert.equal(result.reason, 'storage_failure')
  assert.equal(map.get(key), raw)
  assert.equal(Array.from(map.keys()).some((entry) => entry.startsWith(`${key}:quarantine:`)), false)
})

test('LQ-04.40: write failure preserves the previous current record', () => {
  const key = pendingReceiveStorageKey('user-1', 'shop-1', 'pur-1')
  assert.ok(key)
  const expected = seedPending({ idempotencyKey: 'write-fails-key', items: [{ purchaseItemId: 'line-a', quantity: 2 }] })
  const { storage, map } = createInspectableWriteFailingStorage({ [key]: JSON.stringify(expected) })

  const result = writePendingReceiveIfCurrent({
    userId: 'user-1', shopId: 'shop-1', purchaseId: 'pur-1', expected, operation: seedPending({ idempotencyKey: expected.idempotencyKey, items: [{ purchaseItemId: 'line-a', quantity: 4 }] }), storage,
  })

  assert.equal(result.status, 'preserved')
  if (result.status === 'preserved') assert.equal(result.reason, 'storage_failure')
  assert.equal(map.get(key), JSON.stringify(expected))
})

test('LQ-04.41: inaccessible storage blocks a guarded write', () => {
  const result = writePendingReceiveIfCurrent({
    userId: 'user-1', shopId: 'shop-1', purchaseId: 'pur-1', expected: null, operation: seedPending(), storage: createFailingStorage(),
  })
  assert.equal(result.status, 'preserved')
  if (result.status === 'preserved') assert.equal(result.reason, 'storage_failure')
})

test('LQ-04.42: a guarded update replaces a matching current record with edited quantities', () => {
  const { storage, map } = createInspectableStorage()
  const key = pendingReceiveStorageKey('user-1', 'shop-1', 'pur-1')
  assert.ok(key)
  const expected = seedPending({ idempotencyKey: 'guarded-update-key', items: [{ purchaseItemId: 'line-a', quantity: 2 }] })
  const updated = seedPending({ idempotencyKey: expected.idempotencyKey, items: [{ purchaseItemId: 'line-a', quantity: 4 }], createdAt: expected.createdAt })
  writePendingReceive('user-1', 'shop-1', 'pur-1', expected, storage)

  const result = writePendingReceiveIfCurrent({
    userId: 'user-1', shopId: 'shop-1', purchaseId: 'pur-1', expected, operation: updated, storage,
  })

  assert.equal(result.status, 'written')
  assert.equal(map.get(key), JSON.stringify(updated))
  assert.equal(Array.from(map.keys()).some((entry) => entry.startsWith(`${key}:quarantine:`)), false)
})

test('LQ-04.43: guarded update preserves when an expected baseline record is no longer present', () => {
  const { storage, map } = createInspectableStorage()
  const expected = seedPending({ idempotencyKey: 'missing-current-key', items: [{ purchaseItemId: 'line-a', quantity: 2 }] })
  const replacement = seedPending({ idempotencyKey: 'replacement-key', items: [{ purchaseItemId: 'line-a', quantity: 5 }] })

  const result = writePendingReceiveIfCurrent({
    userId: 'user-1', shopId: 'shop-1', purchaseId: 'pur-1', expected, operation: replacement, storage,
  })

  assert.equal(result.status, 'preserved')
  if (result.status === 'preserved') assert.equal(result.reason, 'record_changed')
  assert.equal(map.size, 0)
})

test('LQ-04.44: explicit review of a changed current record permits a synchronized guarded update', () => {
  const { storage, map } = createInspectableStorage()
  const key = pendingReceiveStorageKey('user-1', 'shop-1', 'pur-1')
  assert.ok(key)
  const original = seedPending({ idempotencyKey: 'original-key', items: [{ purchaseItemId: 'line-a', quantity: 2 }] })
  const changed = seedPending({ idempotencyKey: 'changed-key', items: [{ purchaseItemId: 'line-a', quantity: 7 }] })
  writePendingReceive('user-1', 'shop-1', 'pur-1', changed, storage)

  const beforeReview = writePendingReceiveIfCurrent({
    userId: 'user-1', shopId: 'shop-1', purchaseId: 'pur-1', expected: original, operation: original, storage,
  })
  assert.equal(beforeReview.status, 'preserved')
  if (beforeReview.status === 'preserved') assert.equal(beforeReview.reason, 'record_changed')
  assert.equal(map.get(key), JSON.stringify(changed))

  const state = readPendingReceiveState('user-1', 'shop-1', 'pur-1', storage)
  assert.equal(state.status, 'valid')
  if (state.status !== 'valid') return
  const reviewed = state.operation
  const editedAfterReview = seedPending({
    idempotencyKey: reviewed.idempotencyKey,
    items: [{ purchaseItemId: 'line-a', quantity: 8 }],
    createdAt: reviewed.createdAt,
  })
  const afterReview = writePendingReceiveIfCurrent({
    userId: 'user-1', shopId: 'shop-1', purchaseId: 'pur-1', expected: reviewed, operation: editedAfterReview, storage,
  })

  assert.equal(afterReview.status, 'written')
  assert.equal(map.get(key), JSON.stringify(editedAfterReview))
})
