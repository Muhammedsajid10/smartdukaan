const supplierAccessRoles = new Set(['owner', 'admin', 'manager'])

export type SupplierScope = Readonly<{
  userId: string
  shopId: string
  role: string
}>

export type SupplierMembership = Readonly<{
  shopId: string
  role: string
}>

export type ResolveSupplierAccessInput = {
  authLoading: boolean
  shopLoading: boolean
  authUserId: string | null | undefined
  authSessionKey: number
  membershipAccountId: string | null | undefined
  membershipSessionKey: number | null | undefined
  membershipValid: boolean
  contextShops: ReadonlyArray<SupplierMembership>
  activeShopId: string | null | undefined
}

export type SupplierAccessResolution =
  | Readonly<{ status: 'loading' }>
  | Readonly<{ status: 'unverified' }>
  | Readonly<{ status: 'no-shop' }>
  | Readonly<{ status: 'denied' }>
  | Readonly<{ status: 'allowed'; scope: SupplierScope; canManage: boolean }>

export function canViewSuppliers(role: string | null | undefined): boolean {
  return typeof role === 'string' && supplierAccessRoles.has(role)
}

export function canManageSuppliers(role: string | null | undefined): boolean {
  return canViewSuppliers(role)
}

export function createSupplierScope(input: {
  userId?: string | null
  shopId?: string | null
  role?: string | null
}): SupplierScope | null {
  const userId = input.userId ?? ''
  const shopId = input.shopId ?? ''
  const role = input.role ?? ''
  if (!userId || !shopId || !role) return null
  return Object.freeze({ userId, shopId, role })
}

export function supplierScopeKey(scope: SupplierScope): string {
  return JSON.stringify([scope.userId, scope.shopId, scope.role])
}

export function resolveSupplierAccess(input: ResolveSupplierAccessInput): SupplierAccessResolution {
  if (input.authLoading || input.shopLoading) return { status: 'loading' }
  if (!input.authUserId) return { status: 'denied' }
  if (input.membershipAccountId !== input.authUserId || input.membershipSessionKey !== input.authSessionKey) {
    return { status: 'denied' }
  }
  if (!input.membershipValid) return { status: 'unverified' }
  if (!input.activeShopId) return { status: 'no-shop' }

  const activeShopId = input.activeShopId
  const contextMembership = input.contextShops.find((membership) => membership.shopId === activeShopId)
  if (!contextMembership || !canViewSuppliers(contextMembership.role)) return { status: 'denied' }

  const scope = createSupplierScope({
    userId: input.authUserId,
    shopId: activeShopId,
    role: contextMembership.role,
  })
  if (!scope) return { status: 'denied' }

  return {
    status: 'allowed',
    scope,
    canManage: canManageSuppliers(contextMembership.role),
  }
}

export type SupplierLifetimeToken = Readonly<{
  lifetimeId: number
  generation: number
}>

export type SupplierWorkspaceLifetime = {
  activate: () => void
  dispose: () => void
  isActive: () => boolean
  capture: () => SupplierLifetimeToken | null
  isCurrent: (token: SupplierLifetimeToken | null | undefined) => boolean
}

let nextLifetimeId = 1

export function createWorkspaceLifetime(): SupplierWorkspaceLifetime {
  const lifetimeId = nextLifetimeId
  nextLifetimeId += 1
  let generation = 0
  let active = false

  return {
    activate() {
      generation += 1
      active = true
    },
    dispose() {
      generation += 1
      active = false
    },
    isActive() {
      return active
    },
    capture() {
      return active ? Object.freeze({ lifetimeId, generation }) : null
    },
    isCurrent(token) {
      return active
        && token != null
        && token.lifetimeId === lifetimeId
        && token.generation === generation
    },
  }
}

export type SupplierRequestToken = Readonly<{
  lifetimeId: number
  generation: number
  requestId: number
}>

export type SupplierRequestGate = {
  begin: () => SupplierRequestToken | null
  invalidate: () => void
  isCurrent: (token: SupplierRequestToken | null | undefined) => boolean
}

export function createScopedRequestGate(lifetime: SupplierWorkspaceLifetime): SupplierRequestGate {
  let nextRequestId = 0
  let activeRequestId: number | null = null

  return {
    begin() {
      const lifetimeToken = lifetime.capture()
      if (!lifetimeToken) return null
      nextRequestId += 1
      activeRequestId = nextRequestId
      return Object.freeze({
        lifetimeId: lifetimeToken.lifetimeId,
        generation: lifetimeToken.generation,
        requestId: nextRequestId,
      })
    },
    invalidate() {
      nextRequestId += 1
      activeRequestId = null
    },
    isCurrent(token) {
      return token != null
        && activeRequestId !== null
        && token.requestId === activeRequestId
        && lifetime.isCurrent(token)
    },
  }
}

export type SupplierLockOwner = Readonly<{ id: number }>

export type SupplierOperationLock = {
  tryAcquire: () => SupplierLockOwner | null
  isLocked: () => boolean
  isOwner: (owner: SupplierLockOwner | null | undefined) => boolean
  release: (owner: SupplierLockOwner | null | undefined) => boolean
  releaseCurrent: () => boolean
}

let nextLockOwnerId = 1

export function createOwnerAwareLock(): SupplierOperationLock {
  let owner: SupplierLockOwner | null = null

  return {
    tryAcquire() {
      if (owner) return null
      const nextOwner = Object.freeze({ id: nextLockOwnerId })
      nextLockOwnerId += 1
      owner = nextOwner
      return nextOwner
    },
    isLocked() {
      return owner !== null
    },
    isOwner(candidate) {
      return candidate != null && owner === candidate
    },
    release(candidate) {
      if (candidate == null || owner !== candidate) return false
      owner = null
      return true
    },
    releaseCurrent() {
      if (!owner) return false
      owner = null
      return true
    },
  }
}

export type ShopSelectionToken = Readonly<{
  lifetimeId: number
  version: number
}>

export type ShopSelectionLifetime = {
  select: () => ShopSelectionToken
  capture: () => ShopSelectionToken
  isCurrent: (token: ShopSelectionToken | null | undefined) => boolean
}

export type ShopOperationToken = Readonly<{
  operationId: number
  selection: ShopSelectionToken
}>

export type ShopOperationGate = {
  begin: () => ShopOperationToken
  isCurrent: (token: ShopOperationToken | null | undefined) => boolean
  complete: (token: ShopOperationToken | null | undefined) => boolean
}

export type ShopMutationOutcome<T> =
  | Readonly<{ status: 'applied'; value: T }>
  | Readonly<{ status: 'stale' }>

export function createShopOperationGate(selection: ShopSelectionLifetime): ShopOperationGate {
  let nextOperationId = 0
  let activeOperationId: number | null = null

  function isCurrent(token: ShopOperationToken | null | undefined) {
    return token != null
      && activeOperationId !== null
      && token.operationId === activeOperationId
      && selection.isCurrent(token.selection)
  }

  return {
    begin() {
      nextOperationId += 1
      activeOperationId = nextOperationId
      return Object.freeze({
        operationId: nextOperationId,
        selection: selection.capture(),
      })
    },
    isCurrent,
    complete(token) {
      if (!isCurrent(token)) return false
      activeOperationId = null
      return true
    },
  }
}

let nextSelectionLifetimeId = 1

export function createShopSelectionLifetime(): ShopSelectionLifetime {
  const lifetimeId = nextSelectionLifetimeId
  nextSelectionLifetimeId += 1
  let version = 0

  return {
    select() {
      version += 1
      return Object.freeze({ lifetimeId, version })
    },
    capture() {
      return Object.freeze({ lifetimeId, version })
    },
    isCurrent(token) {
      return token != null && token.lifetimeId === lifetimeId && token.version === version
    },
  }
}
