import { isEmail, isGstin, newId, parsePhone, demoNow, roundMoney } from '@/lib/format'
import { guessCategory, stockAfterAi } from '@/lib/inventory'
import {
  cashSummary,
  customerBalance,
  dayClosedMessage,
  findCustomerByPhone,
  productById,
  saleTotal,
} from '@/lib/metrics'
import type {
  CustomerPay,
  DemoData,
  Expense,
  JobStatus,
  MoneySource,
  PrintJob,
  Product,
  Purchase,
  Recharge,
  RechargeStatus,
  Sale,
  ServiceJob,
  ShopBooks,
  SimProvider,
  StockMeaning,
  StockStatus,
  TeamMember,
  TeamRole,
  Transfer,
  TransferStatus,
} from '@/types/domain'

export type ActionFailure = { ok: false; message: string }
export type ActionSuccess<T> = { ok: true; data: DemoData; result: T }
export type ActionOutcome<T> = ActionSuccess<T> | ActionFailure

type Draft = { data: DemoData; shop: ShopBooks }

function closed(shop: ShopBooks): ActionFailure | null {
  if (!shop.cash.closed) return null
  return { ok: false, message: dayClosedMessage() }
}

function commit(draft: Draft, shop: ShopBooks): DemoData {
  return {
    ...draft.data,
    shops: { ...draft.data.shops, [shop.profile.id]: shop },
  }
}

function success<T>(draft: Draft, shop: ShopBooks, result: T): ActionSuccess<T> {
  return { ok: true, data: commit(draft, shop), result }
}

export type ProductInput = {
  name: string
  sku: string
  category: string
  costPrice: number | null
  sellingPrice: number | null
  stockQty: number | null
  stockStatus: StockStatus
}

function productError(shop: ShopBooks, input: ProductInput, ignoreId?: string) {
  if (input.name.trim().length < 2) return 'Enter the product name.'
  if (input.sku.trim().length < 2) return 'Enter a SKU.'
  const sku = input.sku.trim().toUpperCase()
  if (shop.products.some((product) => product.sku.toUpperCase() === sku && product.id !== ignoreId)) {
    return 'That SKU is already used in this shop.'
  }
  if (!input.category) return 'Choose a category.'
  if (input.costPrice !== null && input.costPrice < 0) return 'Cost price cannot be negative.'
  if (input.sellingPrice !== null && input.sellingPrice < 0) return 'Selling price cannot be negative.'
  if (input.stockStatus === 'verified') {
    if (input.stockQty === null || input.stockQty < 0) return 'Verified stock needs a quantity of zero or more.'
    if (input.sellingPrice === null) return 'Verified stock needs a selling price.'
  }
  return null
}

function toProduct(id: string, input: ProductInput): Product {
  return {
    id,
    name: input.name.trim(),
    sku: input.sku.trim().toUpperCase(),
    category: input.category,
    costPrice: input.costPrice,
    sellingPrice: input.sellingPrice,
    stockQty: input.stockStatus === 'verified' ? input.stockQty : input.stockQty,
    stockStatus: input.stockStatus,
  }
}

export function addProduct(draft: Draft, input: ProductInput): ActionOutcome<Product> {
  const message = productError(draft.shop, input)
  if (message) return { ok: false, message }
  const product = toProduct(newId('p'), input)
  const shop = { ...draft.shop, products: [product, ...draft.shop.products] }
  return success(draft, shop, product)
}

export function updateProduct(draft: Draft, id: string, input: ProductInput): ActionOutcome<Product> {
  if (!productById(draft.shop, id)) return { ok: false, message: 'That product is not in this shop.' }
  const message = productError(draft.shop, input, id)
  if (message) return { ok: false, message }
  const product = toProduct(id, input)
  const shop = {
    ...draft.shop,
    products: draft.shop.products.map((row) => (row.id === id ? product : row)),
  }
  return success(draft, shop, product)
}

export type NewSaleInput = {
  items: { productId: string; qty: number; chargedPrice: number }[]
  payments: Sale['payments']
  customerId: string | null
  newCustomer: { name: string; phone: string } | null
  upiRef: string
}

export function completeSale(draft: Draft, input: NewSaleInput): ActionOutcome<Sale> {
  const blocked = closed(draft.shop)
  if (blocked) return blocked
  if (input.items.length === 0) return { ok: false, message: 'Add a product before completing the sale.' }

  let shop = draft.shop
  let customerId = input.customerId
  if (input.newCustomer) {
    const phone = parsePhone(input.newCustomer.phone)
    if (input.newCustomer.name.trim().length < 2) return { ok: false, message: 'Enter the customer name.' }
    if (!phone) return { ok: false, message: 'Enter a valid 10-digit mobile number.' }
    if (findCustomerByPhone(shop.customers, phone)) {
      return { ok: false, message: 'That mobile number already belongs to a customer. Select them instead.' }
    }
    const customer = { id: newId('c'), name: input.newCustomer.name.trim(), phone, notes: '' }
    shop = { ...shop, customers: [...shop.customers, customer] }
    customerId = customer.id
  }

  const items: Sale['items'] = []
  for (const line of input.items) {
    const product = productById(shop, line.productId)
    if (!product) return { ok: false, message: 'A cart item is no longer in the catalogue.' }
    if (!Number.isInteger(line.qty) || line.qty < 1) return { ok: false, message: 'Quantity must be a whole number.' }
    if (line.chargedPrice < 0) return { ok: false, message: 'Charged price cannot be negative.' }
    if (product.stockStatus === 'verified' && product.stockQty !== null && line.qty > product.stockQty) {
      return { ok: false, message: `${product.name} only has ${product.stockQty} verified in stock.` }
    }
    items.push({
      productId: product.id,
      name: product.name,
      qty: line.qty,
      listPrice: product.sellingPrice ?? line.chargedPrice,
      chargedPrice: roundMoney(line.chargedPrice),
    })
  }

  const payments = {
    cash: roundMoney(input.payments.cash),
    upi: roundMoney(input.payments.upi),
    credit: roundMoney(input.payments.credit),
  }
  if (payments.cash < 0 || payments.upi < 0 || payments.credit < 0) {
    return { ok: false, message: 'Payment amounts cannot be negative.' }
  }
  const preview: Sale = {
    id: 'preview',
    number: '0',
    at: demoNow(),
    items,
    payments,
    customerId,
    upiRef: input.upiRef.trim(),
    demo: true,
  }
  if (Math.abs(saleTotal(preview) - (payments.cash + payments.upi + payments.credit)) > 0.009) {
    return { ok: false, message: 'Cash, UPI, and credit must add up to the total.' }
  }
  if (payments.credit > 0 && !customerId) {
    return { ok: false, message: 'Choose a customer before putting any amount on credit.' }
  }

  const number = String(
    shop.sales.reduce((max, row) => Math.max(max, Number(row.number) || 0), 1000) + 1,
  )
  const record: Sale = { ...preview, id: newId('s'), number, at: demoNow() }
  const products = shop.products.map((product) => {
    const used = items.filter((item) => item.productId === product.id).reduce((sum, item) => sum + item.qty, 0)
    if (!used || product.stockQty === null || product.stockStatus !== 'verified') return product
    return { ...product, stockQty: product.stockQty - used }
  })
  const ledger =
    payments.credit > 0 && customerId
      ? [
          ...shop.ledger,
          {
            id: newId('l'),
            customerId,
            at: record.at,
            type: 'sale' as const,
            description: `Sale #${number}`,
            amount: payments.credit,
            mode: 'credit' as const,
            demo: true,
          },
        ]
      : shop.ledger

  return success(draft, { ...shop, products, sales: [record, ...shop.sales], ledger }, record)
}

export type NewPurchaseInput = {
  supplier: string
  supplierPhone: string
  billNo: string
  source: MoneySource
  at: string
  lines: { productId: string; qty: number; cost: number }[]
}

export function recordPurchase(draft: Draft, input: NewPurchaseInput): ActionOutcome<Purchase> {
  if (input.source === 'cash') {
    const blocked = closed(draft.shop)
    if (blocked) return blocked
  }
  if (input.supplier.trim().length < 2) return { ok: false, message: 'Enter the supplier name.' }
  if (input.billNo.trim().length < 2) return { ok: false, message: 'Enter the supplier bill number.' }
  if (input.lines.length === 0) return { ok: false, message: 'Add at least one product line.' }
  const seen = new Set<string>()
  for (const line of input.lines) {
    if (seen.has(line.productId)) return { ok: false, message: 'Each product can appear once on the bill.' }
    seen.add(line.productId)
    const product = productById(draft.shop, line.productId)
    if (!product) return { ok: false, message: 'Choose a product from this shop.' }
    if (!Number.isInteger(line.qty) || line.qty < 1) return { ok: false, message: 'Received quantity must be at least 1.' }
    if (line.cost < 0) return { ok: false, message: 'Cost cannot be negative.' }
  }
  const purchase: Purchase = {
    id: newId('pur'),
    at: input.at || demoNow(),
    supplier: input.supplier.trim(),
    supplierPhone: input.supplierPhone.trim(),
    billNo: input.billNo.trim(),
    source: input.source,
    lines: input.lines.map((line) => ({ ...line, cost: roundMoney(line.cost) })),
    demo: true,
  }
  const products = draft.shop.products.map((product) => {
    const line = purchase.lines.find((row) => row.productId === product.id)
    if (!line || product.stockStatus !== 'verified' || product.stockQty === null) return product
    return { ...product, stockQty: product.stockQty + line.qty, costPrice: line.cost }
  })
  return success(draft, { ...draft.shop, products, purchases: [purchase, ...draft.shop.purchases] }, purchase)
}

export function recordCount(
  draft: Draft,
  input: { productId: string; countedQty: number; reason: string },
): ActionOutcome<{ variance: number | null }> {
  const product = productById(draft.shop, input.productId)
  if (!product) return { ok: false, message: 'Choose a product to count.' }
  if (!Number.isInteger(input.countedQty) || input.countedQty < 0) {
    return { ok: false, message: 'Counted quantity must be a whole number.' }
  }
  const expected = product.stockStatus === 'verified' ? product.stockQty : null
  const variance = expected === null ? null : input.countedQty - expected
  if ((variance === null || variance !== 0) && input.reason.trim().length < 3) {
    return { ok: false, message: 'Add a short reason when the count sets or changes stock.' }
  }
  const record = {
    id: newId('cnt'),
    at: demoNow(),
    productId: product.id,
    expectedQty: expected,
    countedQty: input.countedQty,
    variance,
    reason: input.reason.trim(),
    demo: true,
  }
  const products = draft.shop.products.map((row) =>
    row.id === product.id ? { ...row, stockQty: input.countedQty, stockStatus: 'verified' as const } : row,
  )
  const shop = { ...draft.shop, products, counts: [record, ...draft.shop.counts] }
  return success(draft, shop, { variance })
}

export type AiConfirmRow = {
  name: string
  qty: number
  price: number
  meaning: StockMeaning
  matchId: string
}

export function applyAiDraft(draft: Draft, rows: AiConfirmRow[]): ActionOutcome<string[]> {
  if (rows.length === 0) return { ok: false, message: 'Extract at least one row before confirming.' }
  let shop = draft.shop
  const notes: string[] = []
  for (const row of rows) {
    if (row.name.trim().length < 2) return { ok: false, message: 'Every row needs a product name.' }
    if (!Number.isInteger(row.qty) || row.qty < 1) return { ok: false, message: 'Every row needs a quantity of at least 1.' }
    if (row.price <= 0) return { ok: false, message: 'Every row needs a selling price above zero.' }
    const match = row.matchId === 'new' ? null : productById(shop, row.matchId)
    if (row.matchId !== 'new' && !match) return { ok: false, message: 'A selected match is no longer in the catalogue.' }
    const next = stockAfterAi(match, row.qty, row.meaning)
    if (!match) {
      const created: Product = {
        id: newId('p'),
        sku: `AI-${newId('sku').slice(-4).toUpperCase()}`,
        name: row.name.trim(),
        category: guessCategory(row.name),
        costPrice: null,
        sellingPrice: roundMoney(row.price),
        stockQty: next.stockQty,
        stockStatus: next.stockStatus,
      }
      shop = { ...shop, products: [created, ...shop.products] }
      notes.push(`${created.name}: ${next.summary}`)
    } else {
      const priceNote =
        match.sellingPrice !== roundMoney(row.price) ? ` Selling price set to ₹${roundMoney(row.price)}.` : ''
      shop = {
        ...shop,
        products: shop.products.map((product) =>
          product.id === match.id
            ? {
                ...product,
                sellingPrice: roundMoney(row.price),
                stockQty: next.stockQty,
                stockStatus: next.stockStatus,
              }
            : product,
        ),
      }
      notes.push(`${match.name}: ${next.summary}${priceNote}`)
    }
  }
  return success(draft, shop, notes)
}

export type NewRechargeInput = {
  phone: string
  customerName: string
  provider: SimProvider
  amount: number
  status: RechargeStatus
  paidBy: CustomerPay
  customerId: string | null
  externalRef: string
}

export function recordRecharge(draft: Draft, input: NewRechargeInput): ActionOutcome<Recharge> {
  const blocked = closed(draft.shop)
  if (blocked) return blocked
  const phone = parsePhone(input.phone)
  if (!phone) return { ok: false, message: 'Enter a valid 10-digit mobile number.' }
  if (input.amount <= 0) return { ok: false, message: 'Enter a recharge amount above zero.' }
  if (input.customerName.trim().length < 2) return { ok: false, message: 'Enter the customer name.' }
  if (input.status === 'successful' && input.externalRef.trim().length < 3) {
    return { ok: false, message: 'A successful recharge needs the reference from the operator app.' }
  }
  if (input.paidBy === 'credit' && input.status !== 'successful') {
    return { ok: false, message: 'Credit can be recorded only after the recharge is verified.' }
  }
  if (input.paidBy === 'credit' && !input.customerId && !findCustomerByPhone(draft.shop.customers, phone)) {
    return { ok: false, message: 'Link a customer before putting a recharge on credit.' }
  }
  const customer =
    (input.customerId ? draft.shop.customers.find((row) => row.id === input.customerId) : null) ??
    findCustomerByPhone(draft.shop.customers, phone)
  const recharge: Recharge = {
    id: newId('r'),
    at: demoNow(),
    phone,
    customerName: input.customerName.trim(),
    customerId: customer?.id ?? null,
    provider: input.provider,
    amount: roundMoney(input.amount),
    status: input.status,
    paidBy: input.paidBy,
    externalRef: input.externalRef.trim(),
    demo: true,
  }
  let ledger = draft.shop.ledger
  if (recharge.status === 'successful' && recharge.paidBy === 'credit' && recharge.customerId) {
    ledger = [
      ...ledger,
      {
        id: newId('l'),
        customerId: recharge.customerId,
        at: recharge.at,
        type: 'recharge' as const,
        description: `${recharge.provider} recharge`,
        amount: recharge.amount,
        mode: 'credit' as const,
        demo: true,
      },
    ]
  }
  return success(draft, { ...draft.shop, recharges: [recharge, ...draft.shop.recharges], ledger }, recharge)
}

export type NewTransferInput = {
  customerName: string
  phone: string
  amount: number
  serviceCharge: number
  cashReceived: number
  reference: string
  status: TransferStatus
}

export function recordTransfer(draft: Draft, input: NewTransferInput): ActionOutcome<Transfer> {
  if (input.status === 'verified') {
    const blocked = closed(draft.shop)
    if (blocked) return blocked
  }
  const phone = parsePhone(input.phone)
  if (input.customerName.trim().length < 2) return { ok: false, message: 'Enter the customer name.' }
  if (!phone) return { ok: false, message: 'Enter a valid 10-digit mobile number.' }
  if (input.amount <= 0) return { ok: false, message: 'Enter the transfer amount.' }
  if (input.serviceCharge < 0 || input.cashReceived < 0) return { ok: false, message: 'Amounts cannot be negative.' }
  if (input.status === 'verified' && input.reference.trim().length < 4) {
    return { ok: false, message: 'Verified transfers need the external reference.' }
  }
  const transfer: Transfer = {
    id: newId('t'),
    at: demoNow(),
    customerName: input.customerName.trim(),
    phone,
    amount: roundMoney(input.amount),
    serviceCharge: roundMoney(input.serviceCharge),
    cashReceived: roundMoney(input.cashReceived),
    reference: input.reference.trim(),
    status: input.status,
    demo: true,
  }
  return success(draft, { ...draft.shop, transfers: [transfer, ...draft.shop.transfers] }, transfer)
}

export function verifyTransfer(draft: Draft, id: string, reference: string): ActionOutcome<Transfer> {
  const blocked = closed(draft.shop)
  if (blocked) return blocked
  const current = draft.shop.transfers.find((row) => row.id === id)
  if (!current) return { ok: false, message: 'That transfer is not in this shop.' }
  if (current.status === 'verified') return { ok: false, message: 'This transfer is already marked verified.' }
  if (reference.trim().length < 4) return { ok: false, message: 'Enter the external reference before verifying.' }
  const transfer = { ...current, status: 'verified' as const, reference: reference.trim() }
  const shop = {
    ...draft.shop,
    transfers: draft.shop.transfers.map((row) => (row.id === id ? transfer : row)),
  }
  return success(draft, shop, transfer)
}

export function addCustomer(draft: Draft, input: { name: string; phone: string; notes: string }): ActionOutcome<{ id: string }> {
  const phone = parsePhone(input.phone)
  if (input.name.trim().length < 2) return { ok: false, message: 'Enter the customer name.' }
  if (!phone) return { ok: false, message: 'Enter a valid 10-digit mobile number.' }
  if (findCustomerByPhone(draft.shop.customers, phone)) {
    return { ok: false, message: 'A customer with that mobile number already exists.' }
  }
  const customer = { id: newId('c'), name: input.name.trim(), phone, notes: input.notes.trim() }
  const shop = { ...draft.shop, customers: [customer, ...draft.shop.customers] }
  return success(draft, shop, { id: customer.id })
}

export function recordCollection(
  draft: Draft,
  input: { customerId: string; amount: number; mode: 'cash' | 'upi'; note: string },
): ActionOutcome<{ dueAfter: number }> {
  const blocked = closed(draft.shop)
  if (blocked) return blocked
  const customer = draft.shop.customers.find((row) => row.id === input.customerId)
  if (!customer) return { ok: false, message: 'Choose a customer.' }
  const due = customerBalance(draft.shop.ledger, customer.id)
  if (due <= 0) return { ok: false, message: 'This customer has nothing due.' }
  if (input.amount <= 0) return { ok: false, message: 'Enter the amount received.' }
  if (input.amount - due > 0.001) return { ok: false, message: 'Collection cannot be more than the amount due.' }
  const dueAfter = roundMoney(due - input.amount)
  const shop = {
    ...draft.shop,
    ledger: [
      ...draft.shop.ledger,
      {
        id: newId('l'),
        customerId: customer.id,
        at: demoNow(),
        type: 'collection' as const,
        description: input.note.trim() || 'Collection',
        amount: roundMoney(-input.amount),
        mode: input.mode,
        demo: true,
      },
    ],
  }
  return success(draft, shop, { dueAfter })
}

export function prepareReminder(draft: Draft, customerId: string, message: string): ActionOutcome<null> {
  if (!draft.shop.customers.some((customer) => customer.id === customerId)) {
    return { ok: false, message: 'That customer is not in this shop.' }
  }
  const shop = {
    ...draft.shop,
    reminders: [{ id: newId('rem'), at: demoNow(), customerId, message }, ...draft.shop.reminders],
  }
  return success(draft, shop, null)
}

export type NewJobInput = {
  customerName: string
  phone: string
  device: string
  problem: string
  status: JobStatus
  estimate: number
  amountPaid: number
  paymentMode: CustomerPay | null
}

export function saveJob(draft: Draft, input: NewJobInput): ActionOutcome<ServiceJob> {
  if (input.amountPaid > 0) {
    const blocked = closed(draft.shop)
    if (blocked) return blocked
  }
  if (input.customerName.trim().length < 2) return { ok: false, message: 'Enter the customer name.' }
  if (input.phone.trim() && !parsePhone(input.phone)) return { ok: false, message: 'Enter a valid mobile number or leave it blank.' }
  if (input.device.trim().length < 2) return { ok: false, message: 'Enter the device.' }
  if (input.problem.trim().length < 3) return { ok: false, message: 'Describe the problem.' }
  if (input.estimate < 0 || input.amountPaid < 0) return { ok: false, message: 'Amounts cannot be negative.' }
  if (input.amountPaid - input.estimate > 0.001) return { ok: false, message: 'Payment cannot exceed the estimate.' }
  if (input.amountPaid > 0 && !input.paymentMode) return { ok: false, message: 'Choose how the advance was paid.' }
  const job: ServiceJob = {
    id: newId('job'),
    at: demoNow(),
    customerName: input.customerName.trim(),
    phone: input.phone.trim() ? parsePhone(input.phone) ?? '' : '',
    device: input.device.trim(),
    problem: input.problem.trim(),
    status: input.status,
    estimate: roundMoney(input.estimate),
    amountPaid: roundMoney(input.amountPaid),
    paymentMode: input.amountPaid > 0 ? input.paymentMode : null,
    paidAt: input.amountPaid > 0 ? demoNow() : null,
    demo: true,
  }
  return success(draft, { ...draft.shop, jobs: [job, ...draft.shop.jobs] }, job)
}

export function updateJobStatus(draft: Draft, id: string, status: JobStatus): ActionOutcome<ServiceJob> {
  const current = draft.shop.jobs.find((job) => job.id === id)
  if (!current) return { ok: false, message: 'That job was not found.' }
  const job = { ...current, status }
  const shop = { ...draft.shop, jobs: draft.shop.jobs.map((row) => (row.id === id ? job : row)) }
  return success(draft, shop, job)
}

export type NewPrintInput = {
  description: string
  pages: number
  copies: number
  rate: number
  paymentMode: CustomerPay
  customerId: string | null
}

export function recordPrint(draft: Draft, input: NewPrintInput): ActionOutcome<PrintJob> {
  const blocked = closed(draft.shop)
  if (blocked) return blocked
  if (input.description.trim().length < 2) return { ok: false, message: 'Describe the print job.' }
  if (!Number.isInteger(input.pages) || input.pages < 1) return { ok: false, message: 'Pages must be at least 1.' }
  if (!Number.isInteger(input.copies) || input.copies < 1) return { ok: false, message: 'Copies must be at least 1.' }
  if (input.rate <= 0) return { ok: false, message: 'Enter the rate per page.' }
  if (input.paymentMode === 'credit' && !input.customerId) {
    return { ok: false, message: 'Choose a customer for a credit print job.' }
  }
  const amount = roundMoney(input.pages * input.copies * input.rate)
  const print: PrintJob = {
    id: newId('pr'),
    at: demoNow(),
    description: input.description.trim(),
    pages: input.pages,
    copies: input.copies,
    rate: roundMoney(input.rate),
    amount,
    paymentMode: input.paymentMode,
    customerId: input.paymentMode === 'credit' ? input.customerId : null,
    demo: true,
  }
  const ledger =
    print.paymentMode === 'credit' && print.customerId
      ? [
          ...draft.shop.ledger,
          {
            id: newId('l'),
            customerId: print.customerId,
            at: print.at,
            type: 'print' as const,
            description: print.description,
            amount,
            mode: 'credit' as const,
            demo: true,
          },
        ]
      : draft.shop.ledger
  return success(draft, { ...draft.shop, prints: [print, ...draft.shop.prints], ledger }, print)
}

export function recordExpense(
  draft: Draft,
  input: { category: string; description: string; amount: number; source: MoneySource; at: string },
): ActionOutcome<Expense> {
  if (input.source === 'cash') {
    const blocked = closed(draft.shop)
    if (blocked) return blocked
  }
  if (!input.category) return { ok: false, message: 'Choose a category.' }
  if (input.description.trim().length < 3) return { ok: false, message: 'Add a short description.' }
  if (input.amount <= 0) return { ok: false, message: 'Enter an amount above zero.' }
  if (!input.at) return { ok: false, message: 'Choose a date.' }
  const expense: Expense = {
    id: newId('ex'),
    at: input.at,
    category: input.category,
    description: input.description.trim(),
    amount: roundMoney(input.amount),
    source: input.source,
    demo: true,
  }
  return success(draft, { ...draft.shop, expenses: [expense, ...draft.shop.expenses] }, expense)
}

export function closeDay(draft: Draft, counted: number, reason: string): ActionOutcome<{ difference: number }> {
  if (draft.shop.cash.closed) return { ok: false, message: 'This demo day is already closed.' }
  if (counted < 0) return { ok: false, message: 'Counted cash cannot be negative.' }
  const expected = cashSummary(draft.shop).expected
  const difference = roundMoney(counted - expected)
  if (difference !== 0 && reason.trim().length < 3) {
    return { ok: false, message: 'Add a reason when the counted cash does not match.' }
  }
  const shop = {
    ...draft.shop,
    cash: {
      ...draft.shop.cash,
      closed: {
        at: demoNow(),
        counted: roundMoney(counted),
        expected,
        difference,
        reason: reason.trim(),
      },
    },
  }
  return success(draft, shop, { difference })
}

export function reopenDay(draft: Draft): ActionOutcome<null> {
  if (!draft.shop.cash.closed) return { ok: false, message: 'The demo day is already open.' }
  const shop = { ...draft.shop, cash: { ...draft.shop.cash, closed: null } }
  return success(draft, shop, null)
}

export function updateProfile(
  draft: Draft,
  input: { name: string; address: string; phone: string; gstin: string; receiptFooter: string },
): ActionOutcome<null> {
  if (input.name.trim().length < 2) return { ok: false, message: 'Enter the shop name.' }
  if (input.address.trim().length < 4) return { ok: false, message: 'Enter the shop address.' }
  if (input.phone.trim().length < 6) return { ok: false, message: 'Enter a shop phone number.' }
  if (input.gstin.trim() && !isGstin(input.gstin)) return { ok: false, message: 'GSTIN should look like 32ABCDE1234F1Z5, or be left blank.' }
  const shop = {
    ...draft.shop,
    profile: {
      ...draft.shop.profile,
      name: input.name.trim(),
      address: input.address.trim(),
      phone: input.phone.trim(),
      gstin: input.gstin.trim().toUpperCase(),
      receiptFooter: input.receiptFooter.trim(),
    },
  }
  return success(draft, shop, null)
}

export function updatePreferences(data: DemoData, patch: Partial<DemoData['preferences']>): ActionOutcome<null> {
  const preferences = { ...data.preferences, ...patch }
  if (!Number.isInteger(preferences.lowStockThreshold) || preferences.lowStockThreshold < 0 || preferences.lowStockThreshold > 100) {
    return { ok: false, message: 'Low-stock threshold must be a whole number from 0 to 100.' }
  }
  return { ok: true, data: { ...data, preferences }, result: null }
}

export function addTeamMember(data: DemoData, input: { name: string; email: string; role: TeamRole }): ActionOutcome<TeamMember> {
  if (input.name.trim().length < 2) return { ok: false, message: 'Enter the person\'s name.' }
  if (!isEmail(input.email)) return { ok: false, message: 'Enter a valid email address.' }
  const email = input.email.trim().toLowerCase()
  if (data.team.some((member) => member.email === email)) return { ok: false, message: 'That email is already on the demo list.' }
  const member: TeamMember = { id: newId('u'), name: input.name.trim(), email, role: input.role, demo: true }
  return { ok: true, data: { ...data, team: [...data.team, member] }, result: member }
}

