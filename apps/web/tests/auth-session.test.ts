import assert from 'node:assert/strict'
import test from 'node:test'
import {
  classifyAuthFailure,
  createAuthSessionGate,
  isAbortError,
} from '../src/lib/auth-session.ts'

test('AUTH-SESSION.1: beginning a new session aborts the previous signal and isolates generations', () => {
  const gate = createAuthSessionGate()
  const first = gate.begin()
  const firstSignal = gate.signal()
  const second = gate.begin()

  assert.notEqual(first, second)
  assert.equal(firstSignal.aborted, true)
  assert.equal(gate.signal().aborted, false)
  assert.equal(gate.isCurrent(first), false)
  assert.equal(gate.isCurrent(second), true)
})

test('AUTH-SESSION.2: stale generations cannot commit token or marker writes', () => {
  const gate = createAuthSessionGate()
  const first = gate.begin()
  const writes: string[] = []

  assert.equal(gate.commit(first, () => writes.push('first')), true)
  const second = gate.begin()
  assert.equal(gate.commit(first, () => writes.push('stale')), false)
  assert.equal(gate.commit(second, () => writes.push('second')), true)
  assert.deepEqual(writes, ['first', 'second'])
})

test('AUTH-SESSION.3: stale logout cleanup cannot clear a newer session', () => {
  const gate = createAuthSessionGate()
  const oldSession = gate.begin()
  const state = { marker: 'old', token: 'old-token' }

  const newSession = gate.begin()
  gate.commit(newSession, () => {
    state.marker = 'new'
    state.token = 'new-token'
  })
  gate.commit(oldSession, () => {
    state.marker = ''
    state.token = ''
  })

  assert.deepEqual(state, { marker: 'new', token: 'new-token' })
})

test('AUTH-SESSION.4: new sessions cannot reuse old restore or refresh promises', async () => {
  const gate = createAuthSessionGate()
  const oldGeneration = gate.begin()
  const oldPromise = Promise.resolve('old')
  gate.track('restore', oldGeneration, oldPromise)
  gate.track('refresh', oldGeneration, oldPromise)

  assert.equal(gate.get('restore', oldGeneration), oldPromise)
  assert.equal(gate.get('refresh', oldGeneration), oldPromise)

  const newGeneration = gate.begin()
  assert.equal(gate.get('restore', oldGeneration), null)
  assert.equal(gate.get('refresh', oldGeneration), null)
  assert.equal(gate.get('restore', newGeneration), null)
  assert.equal(gate.get('refresh', newGeneration), null)
})

test('AUTH-SESSION.5: promise clearing is identity and generation scoped', async () => {
  const gate = createAuthSessionGate()
  const generation = gate.begin()
  const first = Promise.resolve('first')
  const second = Promise.resolve('second')

  gate.track('refresh', generation, first)
  gate.clear('refresh', generation, second)
  assert.equal(gate.get('refresh', generation), first)

  gate.clear('refresh', generation, first)
  assert.equal(gate.get('refresh', generation), null)

  gate.track('refresh', generation, second)
  const nextGeneration = gate.begin()
  gate.clear('refresh', nextGeneration, second)
  assert.equal(gate.get('refresh', generation), null)
  assert.equal(gate.get('refresh', nextGeneration), null)
})

test('AUTH-SESSION.6: late completion from an old operation cannot commit after a newer session starts', async () => {
  const gate = createAuthSessionGate()
  const oldGeneration = gate.begin()
  let resolveOld: ((value: string) => void) | undefined
  const oldPromise = new Promise<string>((resolve) => {
    resolveOld = resolve
  })
  gate.track('restore', oldGeneration, oldPromise)

  const newGeneration = gate.begin()
  const writes: string[] = []
  resolveOld?.('old-session')
  await oldPromise

  assert.equal(gate.commit(oldGeneration, () => writes.push('old')), false)
  assert.equal(gate.commit(newGeneration, () => writes.push('new')), true)
  assert.deepEqual(writes, ['new'])
})

test('AUTH-SESSION.7: cancellation is detected and classified without becoming definitive expiry', () => {
  const gate = createAuthSessionGate()
  const generation = gate.begin()
  const abortError = Object.assign(new Error('aborted'), { name: 'AbortError' })

  assert.equal(isAbortError(abortError), true)
  assert.equal(isAbortError(new Error('network')), false)
  assert.equal(classifyAuthFailure(0, generation, generation, true), 'cancelled')
  assert.equal(classifyAuthFailure(0, generation, generation, false), 'transient')
})

test('AUTH-SESSION.8: expiry classification distinguishes definitive, transient, other, and stale failures', () => {
  const gate = createAuthSessionGate()
  const generation = gate.begin()

  assert.equal(classifyAuthFailure(401, generation, gate.current()), 'definitive')
  assert.equal(classifyAuthFailure(0, generation, gate.current()), 'transient')
  assert.equal(classifyAuthFailure(503, generation, gate.current()), 'transient')
  assert.equal(classifyAuthFailure(null, generation, gate.current()), 'transient')
  assert.equal(classifyAuthFailure(403, generation, gate.current()), 'other')
  assert.equal(classifyAuthFailure(401, generation, generation + 1), 'stale')
})

test('AUTH-SESSION.9: aborting the active signal is idempotent and does not advance generation', () => {
  const gate = createAuthSessionGate()
  const generation = gate.begin()
  const signal = gate.signal()

  gate.abort()
  gate.abort()

  assert.equal(signal.aborted, true)
  assert.equal(gate.current(), generation)
  assert.equal(gate.isCurrent(generation), true)
})

test('AUTH-SESSION.10: beginning a session clears tracked promises and ignores stale tracking', () => {
  const gate = createAuthSessionGate()
  const oldGeneration = gate.begin()
  const oldPromise = Promise.resolve('old')
  gate.track('restore', oldGeneration, oldPromise)

  const newGeneration = gate.begin()
  const latePromise = Promise.resolve('late')
  gate.track('restore', oldGeneration, latePromise)

  assert.equal(gate.get('restore', newGeneration), null)
  assert.equal(gate.get('restore', oldGeneration), null)

  gate.track('restore', newGeneration, latePromise)
  assert.equal(gate.get('restore', newGeneration), latePromise)
})

test('AUTH-SESSION.11: stale generations outrank cancellation and aborting alone never advances the generation', () => {
  const gate = createAuthSessionGate()
  const generation = gate.begin()

  gate.abort()
  assert.equal(gate.current(), generation)
  assert.equal(gate.isCurrent(generation), true)
  assert.equal(classifyAuthFailure(0, generation, gate.current(), true), 'cancelled')

  const nextGeneration = gate.begin()
  assert.equal(gate.isCurrent(generation), false)
  assert.equal(classifyAuthFailure(0, generation, gate.current(), true), 'stale')
  assert.equal(classifyAuthFailure(401, generation, gate.current(), false), 'stale')
  assert.equal(classifyAuthFailure(0, nextGeneration, gate.current(), false), 'transient')
})
