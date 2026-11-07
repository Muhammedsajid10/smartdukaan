import { createContext, useContext, useMemo, useState, type ReactNode } from 'react'
import { Outlet } from 'react-router-dom'
import { createDemoData } from '@/data/seed'
import { useAuth } from '@/context/auth-context'
import {
  addCustomer,
  addProduct,
  addTeamMember,
  applyAiDraft,
  closeDay,
  completeSale,
  prepareReminder,
  recordCollection,
  recordCount,
  recordExpense,
  recordPrint,
  recordPurchase,
  recordRecharge,
  recordTransfer,
  reopenDay,
  saveJob,
  updateJobStatus,
  updatePreferences,
  updateProduct,
  updateProfile,
  verifyTransfer,
  type AiConfirmRow,
  type NewJobInput,
  type NewPrintInput,
  type NewPurchaseInput,
  type NewRechargeInput,
  type NewSaleInput,
  type NewTransferInput,
  type ProductInput,
} from '@/lib/shop-actions'
import { readStorage, storageKeys, writeStorage } from '@/lib/storage'
import type { DemoData, JobStatus, ShopBooks, ShopId, TeamRole } from '@/types/domain'

type DemoContextValue = {
  shopId: ShopId
  shop: ShopBooks
  data: DemoData
  setShopId: (shopId: ShopId) => void
  actions: {
    addProduct: (input: ProductInput) => ReturnType<typeof addProduct>
    updateProduct: (id: string, input: ProductInput) => ReturnType<typeof updateProduct>
    completeSale: (input: NewSaleInput) => ReturnType<typeof completeSale>
    recordPurchase: (input: NewPurchaseInput) => ReturnType<typeof recordPurchase>
    recordCount: (input: { productId: string; countedQty: number; reason: string }) => ReturnType<typeof recordCount>
    applyAiDraft: (rows: AiConfirmRow[]) => ReturnType<typeof applyAiDraft>
    recordRecharge: (input: NewRechargeInput) => ReturnType<typeof recordRecharge>
    recordTransfer: (input: NewTransferInput) => ReturnType<typeof recordTransfer>
    verifyTransfer: (id: string, reference: string) => ReturnType<typeof verifyTransfer>
    addCustomer: (input: { name: string; phone: string; notes: string }) => ReturnType<typeof addCustomer>
    recordCollection: (input: { customerId: string; amount: number; mode: 'cash' | 'upi'; note: string }) => ReturnType<typeof recordCollection>
    prepareReminder: (customerId: string, message: string) => ReturnType<typeof prepareReminder>
    saveJob: (input: NewJobInput) => ReturnType<typeof saveJob>
    updateJobStatus: (id: string, status: JobStatus) => ReturnType<typeof updateJobStatus>
    recordPrint: (input: NewPrintInput) => ReturnType<typeof recordPrint>
    recordExpense: (input: { category: string; description: string; amount: number; source: 'cash' | 'upi' | 'bank'; at: string }) => ReturnType<typeof recordExpense>
    closeDay: (counted: number, reason: string) => ReturnType<typeof closeDay>
    reopenDay: () => ReturnType<typeof reopenDay>
    updateProfile: (input: { name: string; address: string; phone: string; gstin: string; receiptFooter: string }) => ReturnType<typeof updateProfile>
    updatePreferences: (patch: Partial<DemoData['preferences']>) => ReturnType<typeof updatePreferences>
    addTeamMember: (input: { name: string; email: string; role: TeamRole }) => ReturnType<typeof addTeamMember>
  }
}

const DemoContext = createContext<DemoContextValue | null>(null)

function initialShop(allowed: ShopId[]): ShopId {
  const stored = readStorage(storageKeys.shop)
  if ((stored === 'main' || stored === 'beach') && allowed.includes(stored)) return stored
  return allowed[0] ?? 'main'
}

export function DemoStoreProvider({ children }: { children?: ReactNode }) {
  const { user } = useAuth()
  // Operational modules still use their existing local fixtures until those APIs exist.
  // Real shop metadata and membership management are provided by ShopProvider.
  const allowed = useMemo(() => ['main'] as ShopId[], [user])
  const [data, setData] = useState(createDemoData)
  const [shopId, setShopIdState] = useState<ShopId>(() => initialShop(allowed))

  const value = useMemo<DemoContextValue>(() => {
    const draft = () => ({ data, shop: data.shops[shopId] })
    const apply = <T,>(outcome: { ok: true; data: DemoData; result: T } | { ok: false; message: string }) => {
      if (outcome.ok) setData(outcome.data)
      return outcome
    }
    return {
      shopId,
      shop: data.shops[shopId],
      data,
      setShopId(next) {
        if (!allowed.includes(next)) return
        setShopIdState(next)
        writeStorage(storageKeys.shop, next)
      },
      actions: {
        addProduct: (input) => apply(addProduct(draft(), input)),
        updateProduct: (id, input) => apply(updateProduct(draft(), id, input)),
        completeSale: (input) => apply(completeSale(draft(), input)),
        recordPurchase: (input) => apply(recordPurchase(draft(), input)),
        recordCount: (input) => apply(recordCount(draft(), input)),
        applyAiDraft: (rows) => apply(applyAiDraft(draft(), rows)),
        recordRecharge: (input) => apply(recordRecharge(draft(), input)),
        recordTransfer: (input) => apply(recordTransfer(draft(), input)),
        verifyTransfer: (id, reference) => apply(verifyTransfer(draft(), id, reference)),
        addCustomer: (input) => apply(addCustomer(draft(), input)),
        recordCollection: (input) => apply(recordCollection(draft(), input)),
        prepareReminder: (customerId, message) => apply(prepareReminder(draft(), customerId, message)),
        saveJob: (input) => apply(saveJob(draft(), input)),
        updateJobStatus: (id, status) => apply(updateJobStatus(draft(), id, status)),
        recordPrint: (input) => apply(recordPrint(draft(), input)),
        recordExpense: (input) => apply(recordExpense(draft(), input)),
        closeDay: (counted, reason) => apply(closeDay(draft(), counted, reason)),
        reopenDay: () => apply(reopenDay(draft())),
        updateProfile: (input) => apply(updateProfile(draft(), input)),
        updatePreferences: (patch) => apply(updatePreferences(data, patch)),
        addTeamMember: (input) => apply(addTeamMember(data, input)),
      },
    }
  }, [allowed, data, shopId])

  return <DemoContext.Provider value={value}>{children ?? <Outlet />}</DemoContext.Provider>
}

export function useDemoStore() {
  const value = useContext(DemoContext)
  if (!value) throw new Error('useDemoStore must be used inside DemoStoreProvider')
  return value
}
