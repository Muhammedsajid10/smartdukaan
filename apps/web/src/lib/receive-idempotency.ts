export type PendingReceiveItem = {
  purchaseItemId: string
  quantity: number
}

export type PendingReceiveOperation = {
  idempotencyKey: string
  signature: string
  items: PendingReceiveItem[]
  createdAt: string
}

export type StorageLike = {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
}

export type ReceiptReference = {
  idempotencyKey?: string
  items?: ReadonlyArray<PendingReceiveItem>
}

export type ReconcileOutcome =
  | 'committed'
  | 'committed_with_different_items'
  | 'committed_unverified_items'
  | 'unresolved'

export type PendingReceivePreservationReason =
  | 'record_changed'
  | 'record_unreadable'
  | 'storage_failure'

export type PendingReceiveCleanupResult =
  | { status: 'cleared' }
  | { status: 'missing' }
  | { status: 'preserved'; reason: PendingReceivePreservationReason }

export type PendingReceiveWriteResult =
  | { status: 'written' }
  | { status: 'preserved'; reason: PendingReceivePreservationReason }

export type ReconcileAndClearPendingResult =
  | { status: 'unresolved' }
  | { status: 'finalized'; outcome: Exclude<ReconcileOutcome, 'unresolved'> }
  | { status: 'preserved'; reason: PendingReceivePreservationReason }

export type PendingReceiveRecord =
  | { status: 'missing' }
  | { status: 'valid'; operation: PendingReceiveOperation }
  | { status: 'corrupted'; raw: string; recovered: PendingReceiveOperation | null }
  | { status: 'inaccessible' }

export type LockManagerLike = {
  request(
    name: string,
    options: { mode?: 'exclusive' | 'shared'; ifAvailable?: boolean; signal?: AbortSignal },
    callback: (lock: unknown) => Promise<unknown> | unknown,
  ): Promise<unknown> | unknown
}

export type ReceiveLockHandle = {
  readonly name: string
  beginRequest(): void
  endRequest(): void
  release(): void
  isReleased(): boolean
}

export type AcquireReceiveLockResult =
  | { status: 'acquired'; handle: ReceiveLockHandle }
  | { status: 'busy' }
  | { status: 'unsupported' }
  | { status: 'error'; error: unknown }

export type ResolveReceiveAttemptResult = {
  idempotencyKey: string
  signature: string
  operation: PendingReceiveOperation
  reused: boolean
  quantityChanged: boolean
}

function getDefaultStorage(): StorageLike | null {
  if (typeof globalThis === 'undefined' || !('localStorage' in globalThis)) {
    return null
  }
  try {
    return globalThis.localStorage
  } catch {
    return null
  }
}

function getDefaultLocks(): LockManagerLike | null {
  try {
    const navigatorLike = (globalThis as { navigator?: { locks?: LockManagerLike } }).navigator
    const locks = navigatorLike?.locks
    return locks && typeof locks.request === 'function' ? locks : null
  } catch {
    return null
  }
}

export function normalizeReceiveItems(items: ReadonlyArray<PendingReceiveItem>): PendingReceiveItem[] {
  return items
    .filter((item) => item.quantity > 0)
    .map((item) => ({ purchaseItemId: item.purchaseItemId, quantity: item.quantity }))
    .sort((a, b) => (a.purchaseItemId < b.purchaseItemId ? -1 : a.purchaseItemId > b.purchaseItemId ? 1 : 0))
}

/**
 * Computes a canonical payload signature for a stock receiving operation.
 * Receiving notes are intentionally excluded so retries with edited notes reuse
 * the same idempotencyKey without triggering PAYLOAD_MISMATCH.
 */
export function canonicalReceiveSignature(purchaseId: string, items: ReadonlyArray<PendingReceiveItem>): string {
  return JSON.stringify({
    purchaseId,
    items: normalizeReceiveItems(items),
  })
}

export function pendingReceiveStorageKey(userId: string, shopId: string, purchaseId: string): string | null {
  if (!userId || !shopId || !purchaseId) return null
  return `smartdukaan.purchase.receive.pending:${userId}:${shopId}:${purchaseId}`
}

export function receiveLockName(shopId: string, purchaseId: string): string | null {
  if (!shopId || !purchaseId) return null
  return `smartdukaan:receive:${shopId}:${purchaseId}`
}

export function isReceiveLockSupported(locks: LockManagerLike | null | undefined = getDefaultLocks()): boolean {
  return Boolean(locks && typeof locks.request === 'function')
}

function createReceiveLockHandle(name: string, onFinalize: () => void): ReceiveLockHandle {
  let released = false
  let releaseRequested = false
  let inFlight = 0
  const finalize = () => {
    if (released) return
    released = true
    onFinalize()
  }
  return {
    name,
    beginRequest() {
      if (released) return
      inFlight += 1
    },
    endRequest() {
      inFlight = Math.max(0, inFlight - 1)
      if (inFlight === 0 && releaseRequested) finalize()
    },
    release() {
      if (released) return
      releaseRequested = true
      if (inFlight === 0) finalize()
    },
    isReleased() {
      return released
    },
  }
}

export async function acquireReceiveLock(params: {
  shopId: string
  purchaseId: string
  locks?: LockManagerLike | null
}): Promise<AcquireReceiveLockResult> {
  const name = receiveLockName(params.shopId, params.purchaseId)
  if (!name) return { status: 'error', error: new Error('Invalid receiving lock scope') }
  const locks = params.locks === undefined ? getDefaultLocks() : params.locks
  if (!locks || typeof locks.request !== 'function') return { status: 'unsupported' }

  return await new Promise<AcquireReceiveLockResult>((resolve) => {
    let settled = false
    const settle = (result: AcquireReceiveLockResult) => {
      if (settled) return
      settled = true
      resolve(result)
    }
    try {
      const requestPromise = locks.request(
        name,
        { mode: 'exclusive', ifAvailable: true },
        async (lock) => {
          if (!lock) {
            settle({ status: 'busy' })
            return
          }
          let releaseHold: () => void = () => {}
          const hold = new Promise<void>((resolveHold) => {
            releaseHold = resolveHold
          })
          const handle = createReceiveLockHandle(name, releaseHold)
          settle({ status: 'acquired', handle })
          await hold
        },
      )
      Promise.resolve(requestPromise).catch((error) => settle({ status: 'error', error }))
    } catch (error) {
      settle({ status: 'error', error })
    }
  })
}

function isValidItemList(items: unknown): items is PendingReceiveItem[] {
  if (!Array.isArray(items) || items.length === 0) return false
  return items.every((item) => {
    if (!item || typeof item !== 'object') return false
    const line = item as Record<string, unknown>
    return (
      typeof line.purchaseItemId === 'string' &&
      line.purchaseItemId.length > 0 &&
      typeof line.quantity === 'number' &&
      Number.isInteger(line.quantity) &&
      line.quantity > 0
    )
  })
}

function isValidPendingOperation(value: unknown): value is PendingReceiveOperation {
  if (!value || typeof value !== 'object') return false
  const candidate = value as Record<string, unknown>
  if (typeof candidate.idempotencyKey !== 'string' || !candidate.idempotencyKey) return false
  if (typeof candidate.signature !== 'string' || !candidate.signature) return false
  if (typeof candidate.createdAt !== 'string' || !candidate.createdAt) return false
  return isValidItemList(candidate.items)
}

function recoverPendingOperation(raw: string, purchaseId: string): PendingReceiveOperation | null {
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return null
  }
  if (!parsed || typeof parsed !== 'object') return null
  const candidate = parsed as Record<string, unknown>
  const idempotencyKey = candidate.idempotencyKey
  const signature = candidate.signature
  if (typeof idempotencyKey !== 'string' || !idempotencyKey) return null
  if (typeof signature !== 'string' || !signature) return null
  let parsedSignature: unknown
  try {
    parsedSignature = JSON.parse(signature)
  } catch {
    return null
  }
  if (!parsedSignature || typeof parsedSignature !== 'object') return null
  const signatureObject = parsedSignature as Record<string, unknown>
  if (signatureObject.purchaseId !== purchaseId) return null
  if (!isValidItemList(signatureObject.items)) return null
  const canonical = canonicalReceiveSignature(purchaseId, signatureObject.items)
  if (canonical !== signature) return null
  const createdAt =
    typeof candidate.createdAt === 'string' && candidate.createdAt ? candidate.createdAt : new Date().toISOString()
  return {
    idempotencyKey,
    signature: canonical,
    items: normalizeReceiveItems(signatureObject.items),
    createdAt,
  }
}

export function readPendingReceiveState(
  userId: string,
  shopId: string,
  purchaseId: string,
  storage: StorageLike | null = getDefaultStorage(),
): PendingReceiveRecord {
  const key = pendingReceiveStorageKey(userId, shopId, purchaseId)
  if (!key) return { status: 'missing' }
  if (!storage) return { status: 'inaccessible' }
  let raw: string | null
  try {
    raw = storage.getItem(key)
  } catch {
    return { status: 'inaccessible' }
  }
  if (!raw) return { status: 'missing' }
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return { status: 'corrupted', raw, recovered: null }
  }
  if (isValidPendingOperation(parsed) && parsed.signature === canonicalReceiveSignature(purchaseId, parsed.items)) {
    return { status: 'valid', operation: parsed }
  }
  return { status: 'corrupted', raw, recovered: recoverPendingOperation(raw, purchaseId) }
}

/**
 * Compatibility accessor. Corrupted records are never deleted here; callers that
 * must fail closed should use readPendingReceiveState instead.
 */
export function readPendingReceive(
  userId: string,
  shopId: string,
  purchaseId: string,
  storage: StorageLike | null = getDefaultStorage(),
): PendingReceiveOperation | null {
  const record = readPendingReceiveState(userId, shopId, purchaseId, storage)
  if (record.status === 'valid') return record.operation
  if (record.status === 'corrupted') return record.recovered
  return null
}

export function isPendingReceiveRecordSubmittable(record: PendingReceiveRecord): boolean {
  if (record.status === 'missing' || record.status === 'valid') return true
  if (record.status === 'corrupted') return record.recovered !== null
  return false
}

/**
 * Persists the pending operation and reports whether the browser accepted it.
 * Callers must block submission when this returns false, because the key could
 * not be recovered after a reload.
 */
export function writePendingReceive(
  userId: string,
  shopId: string,
  purchaseId: string,
  operation: PendingReceiveOperation,
  storage: StorageLike | null = getDefaultStorage(),
): boolean {
  const key = pendingReceiveStorageKey(userId, shopId, purchaseId)
  if (!key || !storage) return false
  try {
    storage.setItem(key, JSON.stringify(operation))
    return true
  } catch {
    return false
  }
}

export function quarantinePendingReceiveRecord(
  userId: string,
  shopId: string,
  purchaseId: string,
  raw: string,
  storage: StorageLike | null = getDefaultStorage(),
): boolean {
  const key = pendingReceiveStorageKey(userId, shopId, purchaseId)
  if (!key || !storage) return false
  try {
    storage.setItem(`${key}:quarantine:${Date.now()}`, raw)
    return true
  } catch {
    return false
  }
}

export function clearPendingReceive(
  userId: string,
  shopId: string,
  purchaseId: string,
  storage: StorageLike | null = getDefaultStorage(),
): boolean {
  const key = pendingReceiveStorageKey(userId, shopId, purchaseId)
  if (!key || !storage) return false
  try {
    storage.removeItem(key)
    return true
  } catch {
    return false
  }
}

export function clearPendingReceiveIfCurrent(params: {
  userId: string
  shopId: string
  purchaseId: string
  expected: PendingReceiveOperation
  storage?: StorageLike | null
}): PendingReceiveCleanupResult {
  const record = readPendingReceiveState(params.userId, params.shopId, params.purchaseId, params.storage)
  if (record.status === 'missing') return { status: 'missing' }
  if (record.status === 'inaccessible') return { status: 'preserved', reason: 'storage_failure' }
  if (record.status === 'corrupted' && !record.recovered) {
    return { status: 'preserved', reason: 'record_unreadable' }
  }

  const current = record.status === 'valid' ? record.operation : record.status === 'corrupted' ? record.recovered : null
  if (
    !current ||
    current.idempotencyKey !== params.expected.idempotencyKey ||
    current.signature !== params.expected.signature
  ) {
    return { status: 'preserved', reason: 'record_changed' }
  }

  if (
    record.status === 'corrupted' &&
    !quarantinePendingReceiveRecord(params.userId, params.shopId, params.purchaseId, record.raw, params.storage)
  ) {
    return { status: 'preserved', reason: 'storage_failure' }
  }

  if (!clearPendingReceive(params.userId, params.shopId, params.purchaseId, params.storage)) {
    return { status: 'preserved', reason: 'storage_failure' }
  }

  return { status: 'cleared' }
}

export function writePendingReceiveIfCurrent(params: {
  userId: string
  shopId: string
  purchaseId: string
  expected: PendingReceiveOperation | null
  operation: PendingReceiveOperation
  storage?: StorageLike | null
}): PendingReceiveWriteResult {
  const record = readPendingReceiveState(params.userId, params.shopId, params.purchaseId, params.storage)
  if (record.status === 'inaccessible') return { status: 'preserved', reason: 'storage_failure' }
  if (record.status === 'corrupted' && !record.recovered) {
    return { status: 'preserved', reason: 'record_unreadable' }
  }

  if (params.expected === null) {
    if (record.status !== 'missing') return { status: 'preserved', reason: 'record_changed' }
  } else {
    const current = record.status === 'valid' ? record.operation : record.status === 'corrupted' ? record.recovered : null
    if (
      !current ||
      current.idempotencyKey !== params.expected.idempotencyKey ||
      current.signature !== params.expected.signature
    ) {
      return { status: 'preserved', reason: 'record_changed' }
    }
    if (
      record.status === 'corrupted' &&
      !quarantinePendingReceiveRecord(params.userId, params.shopId, params.purchaseId, record.raw, params.storage)
    ) {
      return { status: 'preserved', reason: 'storage_failure' }
    }
  }

  if (!writePendingReceive(params.userId, params.shopId, params.purchaseId, params.operation, params.storage)) {
    return { status: 'preserved', reason: 'storage_failure' }
  }
  return { status: 'written' }
}

function sameNormalizedItems(
  left: ReadonlyArray<PendingReceiveItem>,
  right: ReadonlyArray<PendingReceiveItem>,
): boolean {
  const a = normalizeReceiveItems(left)
  const b = normalizeReceiveItems(right)
  if (a.length !== b.length) return false
  return a.every((item, index) => item.purchaseItemId === b[index].purchaseItemId && item.quantity === b[index].quantity)
}

/**
 * Authoritatively reconciles an unresolved pending operation against persisted server receipts
 * by matching the exact idempotencyKey. A key match proves commitment; receipt line items are
 * required before claiming which quantities were committed.
 */
export function reconcilePendingReceive(
  pending: PendingReceiveOperation | null,
  receipts: ReadonlyArray<ReceiptReference>,
): ReconcileOutcome {
  if (!pending) return 'unresolved'
  const receipt = receipts.find((entry) => entry.idempotencyKey === pending.idempotencyKey)
  if (!receipt) return 'unresolved'
  if (!receipt.items || receipt.items.length === 0) return 'committed_unverified_items'
  return sameNormalizedItems(receipt.items, pending.items) ? 'committed' : 'committed_with_different_items'
}

/**
 * Reconciles an expected pending operation against exact-key server receipts, then
 * re-reads the stored record before clearing it. A corrupted record is quarantined
 * first. A changed/newer record, unreadable record, or storage failure is preserved
 * and reported so callers can fail closed.
 */
export function reconcileAndClearPendingReceive(params: {
  userId: string
  shopId: string
  purchaseId: string
  expected: PendingReceiveOperation
  receipts: ReadonlyArray<ReceiptReference>
  storage?: StorageLike | null
}): ReconcileAndClearPendingResult {
  const outcome = reconcilePendingReceive(params.expected, params.receipts)
  if (outcome === 'unresolved') return { status: 'unresolved' }

  const cleanup = clearPendingReceiveIfCurrent({
    userId: params.userId,
    shopId: params.shopId,
    purchaseId: params.purchaseId,
    expected: params.expected,
    storage: params.storage,
  })
  if (cleanup.status === 'preserved') return { status: 'preserved', reason: cleanup.reason }
  return { status: 'finalized', outcome }
}

/**
 * Resolves a receiving attempt. While an unresolved operation exists, its exact
 * idempotencyKey is ALWAYS retained, even when the quantities change. The backend
 * enforces at most one committed payload per (shopId, idempotencyKey), so reusing the
 * key prevents a second payload from committing and therefore prevents duplicate stock.
 */
export function resolveReceiveAttempt(params: {
  purchaseId: string
  items: ReadonlyArray<PendingReceiveItem>
  existingPending: PendingReceiveOperation | null
  randomUuid?: () => string
  now?: () => string
}): ResolveReceiveAttemptResult {
  const normalizedItems = normalizeReceiveItems(params.items)
  const signature = canonicalReceiveSignature(params.purchaseId, normalizedItems)

  if (params.existingPending) {
    return {
      idempotencyKey: params.existingPending.idempotencyKey,
      signature,
      operation: {
        ...params.existingPending,
        signature,
        items: normalizedItems,
      },
      reused: true,
      quantityChanged: params.existingPending.signature !== signature,
    }
  }

  const idempotencyKey = params.randomUuid ? params.randomUuid() : globalThis.crypto.randomUUID()
  const createdAt = params.now ? params.now() : new Date().toISOString()
  return {
    idempotencyKey,
    signature,
    operation: {
      idempotencyKey,
      signature,
      items: normalizedItems,
      createdAt,
    },
    reused: false,
    quantityChanged: false,
  }
}

/**
 * Returns true when an HTTP/network failure may have left the receiving outcome ambiguous
 * on the server (offline/timeout, transient server error, conflict, or auth expiry).
 */
export function isAmbiguousReceiveError(status: number | undefined): boolean {
  if (status === undefined || status === 0) return true
  if (status === 401 || status === 408 || status === 409 || status === 429) return true
  return status >= 500
}

/**
 * Decides whether the retained key must be kept after a failed submit.
 * A definitive rejection of a brand-new operation (no prior unresolved attempt) proves
 * nothing was committed and may be cleared. A definitive-looking rejection of a RETRY can
 * still race an earlier in-flight request, so the key is retained and reconciled instead.
 */
export function shouldRetainPendingAfterError(status: number | undefined, reused: boolean): boolean {
  return isAmbiguousReceiveError(status) || reused
}
