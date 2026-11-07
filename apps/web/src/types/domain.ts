export type ShopId = string
export type Role = 'owner' | 'admin' | 'manager' | 'cashier' | 'staff'
export type TeamRole = 'owner' | 'manager' | 'employee'
export type StockStatus = 'verified' | 'count_needed' | 'unknown'
export type CustomerPay = 'cash' | 'upi' | 'credit'
export type MoneySource = 'cash' | 'upi' | 'bank'
export type RechargeStatus = 'successful' | 'pending' | 'failed'
export type TransferStatus = 'pending' | 'verified'
export type JobStatus = 'received' | 'in_progress' | 'ready' | 'delivered'
export type LedgerType = 'opening' | 'sale' | 'recharge' | 'collection' | 'service' | 'print'
export type SimProvider = 'Jio' | 'Airtel' | 'Vi' | 'BSNL'
export type StockMeaning = 'opening_count' | 'purchase' | 'unknown'

export type ShopProfile = {
  id: ShopId
  name: string
  address: string
  phone: string
  gstin: string
  receiptFooter: string
}

export type Product = {
  id: string
  sku: string
  name: string
  category: string
  costPrice: number | null
  sellingPrice: number | null
  stockQty: number | null
  stockStatus: StockStatus
}

export type Customer = {
  id: string
  name: string
  phone: string
  notes: string
}

export type LedgerEntry = {
  id: string
  customerId: string
  at: string
  type: LedgerType
  description: string
  amount: number
  mode: CustomerPay | null
  demo?: boolean
}

export type SaleItem = {
  productId: string | null
  name: string
  qty: number
  listPrice: number
  chargedPrice: number
}

export type Sale = {
  id: string
  number: string
  at: string
  items: SaleItem[]
  payments: { cash: number; upi: number; credit: number }
  customerId: string | null
  upiRef: string
  demo?: boolean
}

export type Recharge = {
  id: string
  at: string
  phone: string
  customerName: string
  customerId: string | null
  provider: SimProvider
  amount: number
  status: RechargeStatus
  paidBy: CustomerPay
  externalRef: string
  demo?: boolean
}

export type Transfer = {
  id: string
  at: string
  customerName: string
  phone: string
  amount: number
  serviceCharge: number
  cashReceived: number
  reference: string
  status: TransferStatus
  demo?: boolean
}

export type Expense = {
  id: string
  at: string
  category: string
  description: string
  amount: number
  source: MoneySource
  demo?: boolean
}

export type PurchaseLine = {
  productId: string
  qty: number
  cost: number
}

export type Purchase = {
  id: string
  at: string
  supplier: string
  supplierPhone: string
  billNo: string
  source: MoneySource
  lines: PurchaseLine[]
  demo?: boolean
}

export type StockCountRecord = {
  id: string
  at: string
  productId: string
  expectedQty: number | null
  countedQty: number
  variance: number | null
  reason: string
  demo?: boolean
}

export type ServiceJob = {
  id: string
  at: string
  customerName: string
  phone: string
  device: string
  problem: string
  status: JobStatus
  estimate: number
  amountPaid: number
  paymentMode: CustomerPay | null
  paidAt: string | null
  demo?: boolean
}

export type PrintJob = {
  id: string
  at: string
  description: string
  pages: number
  copies: number
  rate: number
  amount: number
  paymentMode: CustomerPay
  customerId: string | null
  demo?: boolean
}

export type Reminder = {
  id: string
  at: string
  customerId: string
  message: string
}

export type DayClose = {
  at: string
  counted: number
  expected: number
  difference: number
  reason: string
}

export type ShopBooks = {
  profile: ShopProfile
  products: Product[]
  customers: Customer[]
  ledger: LedgerEntry[]
  sales: Sale[]
  recharges: Recharge[]
  transfers: Transfer[]
  expenses: Expense[]
  purchases: Purchase[]
  counts: StockCountRecord[]
  jobs: ServiceJob[]
  prints: PrintJob[]
  reminders: Reminder[]
  history: { date: string; total: number }[]
  cash: { opening: number; closed: DayClose | null }
}

export type TeamMember = {
  id: string
  name: string
  email: string
  role: TeamRole
  demo?: boolean
}

export type Preferences = {
  lowStockThreshold: number
  showDemoHints: boolean
}

export type DemoData = {
  shops: Record<ShopId, ShopBooks>
  team: TeamMember[]
  preferences: Preferences
}

export type SessionUser = {
  id: string
  name: string
  email: string
  role: Role
  shopIds: ShopId[]
  shops: UserShop[]
}

export type AuthUser = {
  _id: string
  fullName: string
  email: string
  phone?: string
  status: 'active' | 'suspended'
  createdAt?: string
  updatedAt?: string
}

export type AuthShop = {
  _id: string
  name: string
  slug: string
  phone?: string
  email?: string
  address?: string
  currency?: string
  timezone?: string
  status: 'active' | 'suspended' | 'closed'
  createdAt?: string
  updatedAt?: string
}

export type ShopStatus = AuthShop['status']

export type ShopMember = {
  _id: string
  shopId: string
  role: Role
  status: 'active' | 'suspended' | 'removed'
  userId: {
    _id: string
    fullName: string
    email: string
    phone?: string
    status: 'active' | 'suspended'
  }
  createdAt?: string
  updatedAt?: string
}

export type UserShop = {
  shop: AuthShop
  role: Role
  membershipId?: string
}
