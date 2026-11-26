import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Outlet } from 'react-router-dom'
import { useAuth } from '@/context/auth-context'
import { readStorage, storageKeys, writeStorage } from '@/lib/storage'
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
  shops: UserShop[]
  activeShop: AuthShop | null
  activeShopId: string | null
  members: ShopMember[]
  loading: boolean
  membersLoading: boolean
  error: string | null
  membersError: string | null
  setActiveShopId: (shopId: string) => void
  refresh: () => Promise<void>
  refreshMembers: () => Promise<void>
  createShop: (input: CreateShopRequest) => Promise<AuthShop>
  updateShop: (input: UpdateShopRequest) => Promise<AuthShop>
  addMember: (input: AddMemberRequest) => Promise<ShopMember>
  updateMember: (memberId: string, input: UpdateMemberRequest) => Promise<ShopMember>
  removeMember: (memberId: string) => Promise<void>
}

const ShopContext = createContext<ShopContextValue | null>(null)

export function ShopProvider({ children }: { children?: ReactNode }) {
  const { user } = useAuth()
  const [shops, setShops] = useState<UserShop[]>([])
  const [activeShopId, setActiveShopIdState] = useState<string | null>(null)
  const [activeShop, setActiveShop] = useState<AuthShop | null>(null)
  const [members, setMembers] = useState<ShopMember[]>([])
  const [loading, setLoading] = useState(true)
  const [membersLoading, setMembersLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [membersError, setMembersError] = useState<string | null>(null)
  const membersRequestId = useRef(0)
  const activeRole = shops.find(({ shop }) => shop._id === activeShopId)?.role
  const canViewMembers = activeRole === 'owner' || activeRole === 'admin' || activeRole === 'manager'
  const membersScope = useRef({ shopId: activeShopId, canView: canViewMembers })
  membersScope.current = { shopId: activeShopId, canView: canViewMembers }

  async function refresh() {
    setLoading(true)
    setError(null)
    try {
      const nextShops = await listShops()
      setShops(nextShops)
      const stored = readStorage(storageKeys.shop)
      const nextId = nextShops.some(({ shop }) => shop._id === stored) ? stored : nextShops[0]?.shop._id ?? null
      setActiveShopIdState(nextId)
      if (nextId) {
        writeStorage(storageKeys.shop, nextId)
        setActiveShop((await getShop(nextId)))
      } else {
        setActiveShop(null)
      }
    } catch (reason: unknown) {
      setError(shopErrorMessage(reason))
    } finally {
      setLoading(false)
    }
  }

  async function refreshMembers() {
    const requestedShopId = activeShopId
    const requestId = ++membersRequestId.current
    setMembers([])
    setMembersError(null)
    if (!requestedShopId || !canViewMembers) {
      setMembersLoading(false)
      return
    }
    setMembersLoading(true)
    setMembersError(null)
    try {
      const nextMembers = await listMembers(requestedShopId)
      if (requestId === membersRequestId.current && membersScope.current.shopId === requestedShopId && membersScope.current.canView) setMembers(nextMembers)
    } catch (reason: unknown) {
      if (requestId === membersRequestId.current && membersScope.current.shopId === requestedShopId && membersScope.current.canView) setMembersError(shopErrorMessage(reason))
    } finally {
      if (requestId === membersRequestId.current) setMembersLoading(false)
    }
  }

  useEffect(() => {
    if (!user) {
      setShops([])
      setActiveShop(null)
      setActiveShopIdState(null)
      membersRequestId.current += 1
      setMembers([])
      setMembersLoading(false)
      setMembersError(null)
      setLoading(false)
      return
    }
    void refresh()
  }, [user])

  useEffect(() => {
    void refreshMembers()
  }, [activeShopId, activeRole])

  const value = useMemo<ShopContextValue>(() => ({
    shops,
    activeShop,
    activeShopId,
    members,
    loading,
    membersLoading,
    error,
    membersError,
    setActiveShopId(shopId) {
      if (!shops.some(({ shop }) => shop._id === shopId)) return
      setActiveShopIdState(shopId)
      writeStorage(storageKeys.shop, shopId)
      const selected = shops.find(({ shop }) => shop._id === shopId)?.shop ?? null
      setActiveShop(selected)
    },
    refresh,
    refreshMembers,
    async createShop(input) {
      const created = await createShopRequest(input)
      await refresh()
      setActiveShopIdState(created._id)
      writeStorage(storageKeys.shop, created._id)
      setActiveShop(created)
      return created
    },
    async updateShop(input) {
      if (!activeShopId) throw new Error('No shop is selected.')
      const updated = await updateShopRequest(activeShopId, input)
      setActiveShop(updated)
      setShops((current) => current.map((item) => item.shop._id === updated._id ? { ...item, shop: updated } : item))
      return updated
    },
    async addMember(input) {
      if (!activeShopId) throw new Error('No shop is selected.')
      const member = await addMemberRequest(activeShopId, input)
      await refreshMembers()
      return member
    },
    async updateMember(memberId, input) {
      if (!activeShopId) throw new Error('No shop is selected.')
      const member = await updateMemberRequest(activeShopId, memberId, input)
      await refreshMembers()
      return member
    },
    async removeMember(memberId) {
      if (!activeShopId) throw new Error('No shop is selected.')
      await removeMemberRequest(activeShopId, memberId)
      await refreshMembers()
    },
  }), [activeShop, activeShopId, error, loading, members, membersError, membersLoading, shops])

  return <ShopContext.Provider value={value}>{children ?? <Outlet />}</ShopContext.Provider>
}

export function useShopManagement() {
  const value = useContext(ShopContext)
  if (!value) throw new Error('useShopManagement must be used inside ShopProvider')
  return value
}
