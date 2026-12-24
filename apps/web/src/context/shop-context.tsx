import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Outlet } from 'react-router-dom'
import { useAuth } from '@/context/auth-context'
import { readStorage, removeStorage, storageKeys, writeStorage } from '@/lib/storage'
import { createShopOperationGate, createShopSelectionLifetime, type ShopMutationOutcome, type ShopOperationGate, type ShopOperationToken, type ShopSelectionLifetime, type ShopSelectionToken } from '@/lib/supplier-safety'
import {
  addMember as addMemberRequest,
  createShop as createShopRequest,
  getShop,
  listMembers,
  listShops,
  removeMember as removeMemberRequest,
  shopErrorMessage,
  updateMember as updateMemberRequest,
  updateShop as updateShopRequest,
  type AddMemberRequest,
  type CreateShopRequest,
  type UpdateMemberRequest,
  type UpdateShopRequest,
} from '@/services/shop-service'
import type { AuthShop, ShopMember, UserShop } from '@/types/domain'

type ShopContextValue = {
  accountId: string | null
  sessionKey: number
  membershipValid: boolean
  isMembershipCurrent: () => boolean
  shops: UserShop[]
  activeShop: AuthShop | null
  activeShopId: string | null
  selectionVersion: number
  captureSelection: () => ShopSelectionToken
  isSelectionCurrent: (token: ShopSelectionToken | null | undefined) => boolean
  members: ShopMember[]
  loading: boolean
  membersLoading: boolean
  error: string | null
  membersError: string | null
  setActiveShopId: (shopId: string) => void
  refresh: () => Promise<void>
  refreshMembers: () => Promise<void>
  createShop: (input: CreateShopRequest) => Promise<AuthShop>
  updateShop: (input: UpdateShopRequest) => Promise<ShopMutationOutcome<AuthShop>>
  addMember: (input: AddMemberRequest) => Promise<ShopMutationOutcome<ShopMember>>
  updateMember: (memberId: string, input: UpdateMemberRequest) => Promise<ShopMutationOutcome<ShopMember>>
  removeMember: (memberId: string) => Promise<ShopMutationOutcome<void>>
}

const ShopContext = createContext<ShopContextValue | null>(null)

export function ShopProvider({ children }: { children?: ReactNode }) {
  const { user, sessionKey, isSessionKeyCurrent } = useAuth()
  const accountId = user?.id ?? null
  return (
    <ShopProviderForAccount
      key={`${accountId ?? 'signed-out'}:${sessionKey}`}
      accountId={accountId}
      sessionKey={sessionKey}
      isSessionKeyCurrent={isSessionKeyCurrent}
    >
      {children}
    </ShopProviderForAccount>
  )
}

function ShopProviderForAccount({
  accountId,
  sessionKey,
  isSessionKeyCurrent,
  children,
}: {
  accountId: string | null
  sessionKey: number
  isSessionKeyCurrent: (sessionKey: number) => boolean
  children?: ReactNode
}) {
  const [shops, setShops] = useState<UserShop[]>([])
  const [activeShopId, setActiveShopIdState] = useState<string | null>(null)
  const [selectionVersion, setSelectionVersion] = useState(0)
  const [activeShop, setActiveShop] = useState<AuthShop | null>(null)
  const [members, setMembers] = useState<ShopMember[]>([])
  const [membershipValid, setMembershipValid] = useState(false)
  const [loading, setLoading] = useState(Boolean(accountId))
  const [membersLoading, setMembersLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [membersError, setMembersError] = useState<string | null>(null)
  const [selectionLifetime] = useState<ShopSelectionLifetime>(createShopSelectionLifetime)
  const [shopOperations] = useState<ShopOperationGate>(() => createShopOperationGate(selectionLifetime))
  const [memberOperations] = useState<ShopOperationGate>(() => createShopOperationGate(selectionLifetime))
  const mountedRef = useRef(true)
  const shopsRequestId = useRef(0)
  const membersRequestId = useRef(0)
  const activeShopIdRef = useRef<string | null>(null)
  const membershipValidRef = useRef(false)
  const membershipGenerationRef = useRef(0)
  const pendingCreateShopIdRef = useRef<string | null>(null)
  const activeRole = shops.find(({ shop }) => shop._id === activeShopId)?.role
  const canViewMembers = activeRole === 'owner' || activeRole === 'admin' || activeRole === 'manager'
  const membersScope = useRef({ shopId: activeShopId, canView: canViewMembers })
  const isOwned = useCallback(
    () => mountedRef.current && isSessionKeyCurrent(sessionKey),
    [isSessionKeyCurrent, sessionKey],
  )
  const isMembershipCurrent = useCallback(
    () => isOwned() && membershipValidRef.current,
    [isOwned],
  )
  const isMutationCurrent = useCallback(
    (gate: ShopOperationGate, operation: ShopOperationToken, shopId: string, membershipGeneration: number) => (
      isOwned()
      && membershipValidRef.current
      && membershipGeneration === membershipGenerationRef.current
      && activeShopIdRef.current === shopId
      && gate.isCurrent(operation)
    ),
    [isOwned],
  )
  const clearVerifiedSnapshot = useCallback(() => {
    selectionLifetime.select()
    setSelectionVersion((current) => current + 1)
    activeShopIdRef.current = null
    setActiveShopIdState(null)
    setShops([])
    setActiveShop(null)
    setMembers([])
    setMembersError(null)
    setMembersLoading(false)
    membersScope.current = { shopId: null, canView: false }
    membersRequestId.current += 1
  }, [selectionLifetime])

  useLayoutEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      shopsRequestId.current += 1
      membersRequestId.current += 1
    }
  }, [])

  useLayoutEffect(() => {
    activeShopIdRef.current = activeShopId
    membersScope.current = { shopId: activeShopId, canView: canViewMembers }
  }, [activeShopId, canViewMembers])

  const refreshShops = useCallback(async (preferredShopId?: string): Promise<UserShop[] | null> => {
    if (!accountId || !isOwned()) return null
    const requestId = ++shopsRequestId.current
    const membershipGeneration = membershipGenerationRef.current + 1
    membershipGenerationRef.current = membershipGeneration
    membershipValidRef.current = false
    setMembershipValid(false)
    clearVerifiedSnapshot()
    const selectionAtStart = selectionLifetime.capture()
    setLoading(true)
    setError(null)
    const isCurrentRequest = () => isOwned()
      && requestId === shopsRequestId.current
      && membershipGeneration === membershipGenerationRef.current
    try {
      const nextShops = await listShops()
      if (!isCurrentRequest()) return null
      const pendingCreatedShopId = pendingCreateShopIdRef.current
      if (pendingCreatedShopId && !nextShops.some(({ shop }) => shop._id === pendingCreatedShopId)) {
        clearVerifiedSnapshot()
        setError('Shop created, but it could not be confirmed in the shop list yet. Retry to access it.')
        return null
      }
      const stored = readStorage(storageKeys.shop)
      const recoveryPreferredId = preferredShopId ?? pendingCreatedShopId ?? undefined
      const canUsePreferred = recoveryPreferredId != null && selectionLifetime.isCurrent(selectionAtStart)
      const preferredId = canUsePreferred && nextShops.some(({ shop }) => shop._id === recoveryPreferredId)
        ? recoveryPreferredId
        : stored
      const nextId = nextShops.some(({ shop }) => shop._id === preferredId) ? preferredId : nextShops[0]?.shop._id ?? null
      const selectionBeforeGet = selectionLifetime.capture()
      if (!isCurrentRequest()) return null
      const nextActiveShop = nextId ? await getShop(nextId) : null
      if (!isCurrentRequest()) return null

      if (!selectionLifetime.isCurrent(selectionBeforeGet)) {
        pendingCreateShopIdRef.current = null
        const manualId = activeShopIdRef.current ?? readStorage(storageKeys.shop)
        const manual = nextShops.find(({ shop }) => shop._id === manualId)
        const finalId = manual ? manual.shop._id : nextShops[0]?.shop._id ?? null
        const finalShop = manual ? manual.shop : nextShops[0]?.shop ?? null
        if (finalId !== activeShopIdRef.current) {
          selectionLifetime.select()
          setSelectionVersion((current) => current + 1)
        }
        setShops(nextShops)
        activeShopIdRef.current = finalId
        setActiveShopIdState(finalId)
        setActiveShop(finalShop)
        if (finalId) writeStorage(storageKeys.shop, finalId)
        else removeStorage(storageKeys.shop)
        membershipValidRef.current = true
        setMembershipValid(true)
        return nextShops
      }

      if (nextId !== activeShopIdRef.current) {
        selectionLifetime.select()
        setSelectionVersion((current) => current + 1)
      }
      if (pendingCreateShopIdRef.current && nextId === pendingCreateShopIdRef.current) {
        pendingCreateShopIdRef.current = null
      }
      setShops(nextShops)
      activeShopIdRef.current = nextId
      setActiveShopIdState(nextId)
      setActiveShop(nextId ? nextActiveShop : null)
      if (nextId) writeStorage(storageKeys.shop, nextId)
      else removeStorage(storageKeys.shop)
      membershipValidRef.current = true
      setMembershipValid(true)
      return nextShops
    } catch (reason: unknown) {
      if (isCurrentRequest()) {
        membershipValidRef.current = false
        setMembershipValid(false)
        clearVerifiedSnapshot()
        setError(shopErrorMessage(reason))
      }
      return null
    } finally {
      if (isCurrentRequest()) setLoading(false)
    }
  }, [accountId, clearVerifiedSnapshot, isOwned, selectionLifetime])

  const refresh = useCallback(async () => {
    if (!accountId) {
      membershipGenerationRef.current += 1
      membershipValidRef.current = false
      setMembershipValid(false)
      shopsRequestId.current += 1
      pendingCreateShopIdRef.current = null
      clearVerifiedSnapshot()
      setError(null)
      setLoading(false)
      return
    }
    if (!isOwned()) return
    await refreshShops()
  }, [accountId, clearVerifiedSnapshot, isOwned, refreshShops])

  const refreshMembers = useCallback(async () => {
    if (!isOwned() || !membershipValidRef.current) return
    const membershipGeneration = membershipGenerationRef.current
    const requestedShopId = activeShopId
    const selectionAtStart = selectionLifetime.capture()
    const requestId = ++membersRequestId.current
    setMembers([])
    setMembersError(null)
    if (!requestedShopId || !canViewMembers) {
      setMembersLoading(false)
      return
    }
    setMembersLoading(true)
    const isScopeCurrent = () => isOwned()
      && membershipValidRef.current
      && membershipGeneration === membershipGenerationRef.current
      && requestId === membersRequestId.current
      && selectionLifetime.isCurrent(selectionAtStart)
      && membersScope.current.shopId === requestedShopId
      && membersScope.current.canView
    try {
      const nextMembers = await listMembers(requestedShopId)
      if (!isScopeCurrent()) return
      setMembers(nextMembers)
    } catch (reason: unknown) {
      if (!isScopeCurrent()) return
      setMembersError(shopErrorMessage(reason))
    } finally {
      if (isScopeCurrent()) setMembersLoading(false)
    }
  }, [activeShopId, canViewMembers, isOwned, selectionLifetime])

  useEffect(() => {
    if (!accountId || !isOwned()) return
    void refreshShops()
    return () => {
      shopsRequestId.current += 1
    }
  }, [accountId, isOwned, refreshShops])

  useEffect(() => {
    if (!membershipValid || !isOwned()) return
    void refreshMembers()
    return () => {
      membersRequestId.current += 1
    }
  }, [isOwned, membershipValid, refreshMembers])

  const value = useMemo<ShopContextValue>(() => ({
    accountId,
    sessionKey,
    membershipValid,
    isMembershipCurrent,
    shops,
    activeShop,
    activeShopId,
    selectionVersion,
    captureSelection: () => selectionLifetime.capture(),
    isSelectionCurrent: (token) => selectionLifetime.isCurrent(token),
    members,
    loading,
    membersLoading,
    error,
    membersError,
    setActiveShopId(shopId) {
      if (!isOwned() || !membershipValidRef.current || !shops.some(({ shop }) => shop._id === shopId)) return
      pendingCreateShopIdRef.current = null
      selectionLifetime.select()
      setSelectionVersion((current) => current + 1)
      activeShopIdRef.current = shopId
      setActiveShopIdState(shopId)
      writeStorage(storageKeys.shop, shopId)
      const selected = shops.find(({ shop }) => shop._id === shopId)?.shop ?? null
      setActiveShop(selected)
    },
    refresh,
    refreshMembers,
    async createShop(input) {
      if (!accountId || !isOwned()) throw new Error('The session changed. Please try again.')
      if (!membershipValidRef.current) throw new Error('Shop access is not verified. Retry before creating a shop.')
      const membershipGeneration = membershipGenerationRef.current
      const created = await createShopRequest(input)
      if (!isOwned()) return created

      pendingCreateShopIdRef.current = created._id
      if (!membershipValidRef.current || membershipGenerationRef.current !== membershipGeneration) return created

      const firstVerificationGeneration = membershipGenerationRef.current + 1
      let confirmed = await refreshShops(created._id)
      if (!isOwned() || membershipGenerationRef.current !== firstVerificationGeneration) return created
      if (!confirmed?.some(({ shop }) => shop._id === created._id)) {
        const secondVerificationGeneration = membershipGenerationRef.current + 1
        confirmed = await refreshShops(created._id)
        if (!isOwned() || membershipGenerationRef.current !== secondVerificationGeneration) return created
      }
      if (!confirmed?.some(({ shop }) => shop._id === created._id)) {
        setError('Shop created, but the shop list could not be refreshed. Reload or retry to access it.')
      }
      return created
    },
    async updateShop(input) {
      if (!activeShopId || !isOwned()) throw new Error('No shop is selected.')
      if (!membershipValidRef.current) return { status: 'stale' }
      const membershipGeneration = membershipGenerationRef.current
      const requestedShopId = activeShopId
      const operation = shopOperations.begin()
      const isCurrent = () => isMutationCurrent(shopOperations, operation, requestedShopId, membershipGeneration)
      try {
        const updated = await updateShopRequest(requestedShopId, input)
        if (!isCurrent()) return { status: 'stale' }
        setActiveShop(updated)
        setShops((current) => current.map((item) => item.shop._id === updated._id ? { ...item, shop: updated } : item))
        shopOperations.complete(operation)
        return { status: 'applied', value: updated }
      } catch (reason: unknown) {
        if (!isCurrent()) return { status: 'stale' }
        shopOperations.complete(operation)
        throw reason
      }
    },
    async addMember(input) {
      if (!activeShopId || !isOwned()) throw new Error('No shop is selected.')
      if (!membershipValidRef.current) return { status: 'stale' }
      const membershipGeneration = membershipGenerationRef.current
      const requestedShopId = activeShopId
      const operation = memberOperations.begin()
      const isCurrent = () => isMutationCurrent(memberOperations, operation, requestedShopId, membershipGeneration)
      try {
        const member = await addMemberRequest(requestedShopId, input)
        if (!isCurrent()) return { status: 'stale' }
        await refreshMembers()
        if (!isCurrent()) return { status: 'stale' }
        memberOperations.complete(operation)
        return { status: 'applied', value: member }
      } catch (reason: unknown) {
        if (!isCurrent()) return { status: 'stale' }
        memberOperations.complete(operation)
        throw reason
      }
    },
    async updateMember(memberId, input) {
      if (!activeShopId || !isOwned()) throw new Error('No shop is selected.')
      if (!membershipValidRef.current) return { status: 'stale' }
      const membershipGeneration = membershipGenerationRef.current
      const requestedShopId = activeShopId
      const operation = memberOperations.begin()
      const isCurrent = () => isMutationCurrent(memberOperations, operation, requestedShopId, membershipGeneration)
      try {
        const member = await updateMemberRequest(requestedShopId, memberId, input)
        if (!isCurrent()) return { status: 'stale' }
        await refreshMembers()
        if (!isCurrent()) return { status: 'stale' }
        memberOperations.complete(operation)
        return { status: 'applied', value: member }
      } catch (reason: unknown) {
        if (!isCurrent()) return { status: 'stale' }
        memberOperations.complete(operation)
        throw reason
      }
    },
    async removeMember(memberId) {
      if (!activeShopId || !isOwned()) throw new Error('No shop is selected.')
      if (!membershipValidRef.current) return { status: 'stale' }
      const membershipGeneration = membershipGenerationRef.current
      const requestedShopId = activeShopId
      const operation = memberOperations.begin()
      const isCurrent = () => isMutationCurrent(memberOperations, operation, requestedShopId, membershipGeneration)
      try {
        await removeMemberRequest(requestedShopId, memberId)
        if (!isCurrent()) return { status: 'stale' }
        await refreshMembers()
        if (!isCurrent()) return { status: 'stale' }
        memberOperations.complete(operation)
        return { status: 'applied', value: undefined }
      } catch (reason: unknown) {
        if (!isCurrent()) return { status: 'stale' }
        memberOperations.complete(operation)
        throw reason
      }
    },
  }), [accountId, activeShop, activeShopId, error, isMembershipCurrent, isMutationCurrent, isOwned, loading, memberOperations, membershipValid, members, membersError, membersLoading, refresh, refreshMembers, refreshShops, selectionLifetime, selectionVersion, sessionKey, shopOperations, shops])

  return <ShopContext.Provider value={value}>{children ?? <Outlet />}</ShopContext.Provider>
}

export function useShopManagement() {
  const value = useContext(ShopContext)
  if (!value) throw new Error('useShopManagement must be used inside ShopProvider')
  return value
}
