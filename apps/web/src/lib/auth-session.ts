export type AuthPromiseKind = 'restore' | 'refresh'

export type AuthFailureKind = 'definitive' | 'transient' | 'cancelled' | 'stale' | 'other'

export type AuthSessionGate = {
  begin: () => number
  current: () => number
  isCurrent: (generation: number) => boolean
  signal: () => AbortSignal
  abort: () => void
  track: <T>(kind: AuthPromiseKind, generation: number, promise: Promise<T>) => Promise<T>
  get: <T>(kind: AuthPromiseKind, generation: number) => Promise<T> | null
  clear: (kind: AuthPromiseKind, generation: number, promise: Promise<unknown>) => void
  commit: (generation: number, write: () => void) => boolean
}

type TrackedPromise = {
  generation: number
  promise: Promise<unknown>
}

export function createAuthSessionGate(): AuthSessionGate {
  let generation = 0
  let controller = new AbortController()
  const promises = new Map<AuthPromiseKind, TrackedPromise>()

  function isCurrent(candidate: number) {
    return candidate === generation
  }

  return {
    begin() {
      generation += 1
      controller.abort()
      controller = new AbortController()
      promises.clear()
      return generation
    },
    current() {
      return generation
    },
    isCurrent,
    signal() {
      return controller.signal
    },
    abort() {
      controller.abort()
    },
    track(kind, candidate, promise) {
      if (isCurrent(candidate)) promises.set(kind, { generation: candidate, promise })
      return promise
    },
    get(kind, candidate) {
      const tracked = promises.get(kind)
      return tracked && tracked.generation === candidate && isCurrent(candidate)
        ? tracked.promise as Promise<never>
        : null
    },
    clear(kind, candidate, promise) {
      const tracked = promises.get(kind)
      if (tracked && tracked.generation === candidate && tracked.promise === promise) promises.delete(kind)
    },
    commit(candidate, write) {
      if (!isCurrent(candidate)) return false
      write()
      return true
    },
  }
}

export function isAbortError(error: unknown): boolean {
  return typeof error === 'object'
    && error !== null
    && 'name' in error
    && (error as { name?: unknown }).name === 'AbortError'
}

export function classifyAuthFailure(
  status: number | null | undefined,
  generation: number,
  currentGeneration: number,
  cancelled = false,
): AuthFailureKind {
  if (generation !== currentGeneration) return 'stale'
  if (cancelled) return 'cancelled'
  if (status === 401) return 'definitive'
  if (status === 0 || status == null || status >= 500) return 'transient'
  return 'other'
}

export type LinkedAbortSignal = {
  signal: AbortSignal
  dispose: () => void
}

/**
 * Merge several abort signals into one that aborts when any source aborts.
 * Preserves an already-aborted source's reason. Callers must invoke
 * `dispose()` when the underlying operation settles so fallback listeners
 * are removed; the native `AbortSignal.any` path needs no cleanup.
 */
export function linkAbortSignals(
  ...signals: Array<AbortSignal | undefined | null>
): LinkedAbortSignal {
  const active = signals.filter((signal): signal is AbortSignal => Boolean(signal))
  if (active.length === 0) {
    return { signal: new AbortController().signal, dispose: () => undefined }
  }
  if (active.length === 1) {
    return { signal: active[0], dispose: () => undefined }
  }

  const anyFn = (AbortSignal as { any?: (signals: AbortSignal[]) => AbortSignal }).any
  if (typeof anyFn === 'function') {
    try {
      return { signal: anyFn.call(AbortSignal, active), dispose: () => undefined }
    } catch {
      // Fall through to the manual forwarding implementation.
    }
  }

  const controller = new AbortController()
  const alreadyAborted = active.find((signal) => signal.aborted)
  if (alreadyAborted) {
    controller.abort((alreadyAborted as { reason?: unknown }).reason)
    return { signal: controller.signal, dispose: () => undefined }
  }

  let disposed = false
  const registrations: Array<{ signal: AbortSignal; handler: () => void }> = []
  const dispose = () => {
    if (disposed) return
    disposed = true
    for (const { signal, handler } of registrations) signal.removeEventListener('abort', handler)
    registrations.length = 0
  }
  for (const signal of active) {
    const handler = () => {
      dispose()
      controller.abort((signal as { reason?: unknown }).reason)
    }
    registrations.push({ signal, handler })
    signal.addEventListener('abort', handler, { once: true })
  }
  return { signal: controller.signal, dispose }
}
