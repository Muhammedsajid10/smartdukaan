import { DEMO_TODAY } from '@/lib/constants'
import { isDemoToday, roundMoney } from '@/lib/format'
import type { Customer, LedgerEntry, Product, Purchase, Sale, ShopBooks } from '@/types/domain'

export function saleTotal(sale: Sale) {
  return roundMoney(sale.items.reduce((sum, item) => sum + item.chargedPrice * item.qty, 0))
}

export function salePaid(sale: Sale) {
  return roundMoney(sale.payments.cash + sale.payments.upi + sale.payments.credit)
}

export function purchaseTotal(purchase: Purchase) {
  return roundMoney(purchase.lines.reduce((sum, line) => sum + line.qty * line.cost, 0))
}

export function customerBalance(ledger: LedgerEntry[], customerId: string) {
  return roundMoney(
    ledger.filter((entry) => entry.customerId === customerId).reduce((sum, entry) => sum + entry.amount, 0),
  )
}

export function customerBalances(shop: ShopBooks) {
  return shop.customers.map((customer) => ({
    customer,
    due: customerBalance(shop.ledger, customer.id),
  }))
}

export function totalDues(shop: ShopBooks) {
  return roundMoney(customerBalances(shop).reduce((sum, row) => sum + row.due, 0))
}

export function isLowStock(product: Product, threshold: number) {
  return product.stockStatus === 'verified' && product.stockQty !== null && product.stockQty <= threshold
}

export function needsCount(product: Product) {
  return product.stockStatus === 'count_needed' || product.stockStatus === 'unknown'
}

export function todaySales(shop: ShopBooks) {
  return shop.sales.filter((sale) => isDemoToday(sale.at))
}

export function todaySalesTotal(shop: ShopBooks) {
  return roundMoney(todaySales(shop).reduce((sum, sale) => sum + saleTotal(sale), 0))
}

export type CashLine = { label: string; amount: number }

export function cashSummary(shop: ShopBooks) {
  const received: CashLine[] = []
  const paid: CashLine[] = []

  const salesCash = roundMoney(
    todaySales(shop).reduce((sum, sale) => sum + sale.payments.cash, 0),
  )
  const rechargeCash = roundMoney(
    shop.recharges
      .filter((row) => isDemoToday(row.at) && row.status === 'successful' && row.paidBy === 'cash')
      .reduce((sum, row) => sum + row.amount, 0),
  )
  const transferCash = roundMoney(
    shop.transfers
      .filter((row) => isDemoToday(row.at) && row.status === 'verified')
      .reduce((sum, row) => sum + row.cashReceived, 0),
  )
  const collectionCash = roundMoney(
    shop.ledger
      .filter((row) => isDemoToday(row.at) && row.type === 'collection' && row.mode === 'cash')
      .reduce((sum, row) => sum + Math.abs(row.amount), 0),
  )
  const serviceCash = roundMoney(
    shop.jobs
      .filter((row) => row.paidAt && isDemoToday(row.paidAt) && row.paymentMode === 'cash')
      .reduce((sum, row) => sum + row.amountPaid, 0),
  )
  const printCash = roundMoney(
    shop.prints
      .filter((row) => isDemoToday(row.at) && row.paymentMode === 'cash')
      .reduce((sum, row) => sum + row.amount, 0),
  )
  const expenseCash = roundMoney(
    shop.expenses
      .filter((row) => isDemoToday(row.at) && row.source === 'cash')
      .reduce((sum, row) => sum + row.amount, 0),
  )
  const purchaseCash = roundMoney(
    shop.purchases
      .filter((row) => isDemoToday(row.at) && row.source === 'cash')
      .reduce((sum, row) => sum + purchaseTotal(row), 0),
  )

  if (salesCash) received.push({ label: 'Cash sales', amount: salesCash })
  if (rechargeCash) received.push({ label: 'Cash recharges', amount: rechargeCash })
  if (transferCash) received.push({ label: 'Transfer cash received', amount: transferCash })
  if (collectionCash) received.push({ label: 'Cash collections', amount: collectionCash })
  if (serviceCash || printCash) {
    received.push({ label: 'Service and print cash', amount: roundMoney(serviceCash + printCash) })
  }
  if (expenseCash) paid.push({ label: 'Cash expenses', amount: expenseCash })
  if (purchaseCash) paid.push({ label: 'Cash purchases', amount: purchaseCash })

  const receivedTotal = roundMoney(received.reduce((sum, line) => sum + line.amount, 0))
  const paidTotal = roundMoney(paid.reduce((sum, line) => sum + line.amount, 0))
  const expected = roundMoney(shop.cash.opening + receivedTotal - paidTotal)

  return { opening: shop.cash.opening, received, paid, receivedTotal, paidTotal, expected }
}

export function productById(shop: ShopBooks, id: string) {
  return shop.products.find((product) => product.id === id) ?? null
}

export function customerById(shop: ShopBooks, id: string) {
  return shop.customers.find((customer) => customer.id === id) ?? null
}

export function findCustomerByPhone(customers: Customer[], phone: string) {
  return customers.find((customer) => customer.phone === phone) ?? null
}

export type AttentionItem = { id: string; text: string; to: string }

export function attentionItems(shop: ShopBooks, threshold: number): AttentionItem[] {
  const items: AttentionItem[] = []
  const dueCount = customerBalances(shop).filter((row) => row.due > 0).length
  const countNeeded = shop.products.filter(needsCount).length
  const low = shop.products.filter((product) => isLowStock(product, threshold)).length
  const pendingRecharges = shop.recharges.filter((row) => row.status === 'pending').length
  const pendingTransfers = shop.transfers.filter((row) => row.status === 'pending').length
  const readyJobs = shop.jobs.filter((row) => row.status === 'ready').length

  if (dueCount) items.push({ id: 'dues', text: `${dueCount} customers have credit due`, to: '/customers' })
  if (countNeeded) {
    items.push({
      id: 'count',
      text: `${countNeeded} products need a stock count`,
      to: '/products?status=count',
    })
  }
  if (low) {
    items.push({ id: 'low', text: `${low} verified products are low on stock`, to: '/products?status=low' })
  }
  if (pendingRecharges) {
    items.push({
      id: 'recharge',
      text: `${pendingRecharges} recharge waiting for operator confirmation`,
      to: '/recharge',
    })
  }
  if (pendingTransfers) {
    items.push({
      id: 'transfer',
      text: `${pendingTransfers} online transfer still pending`,
      to: '/online-transfer',
    })
  }
  if (readyJobs) {
    items.push({ id: 'jobs', text: `${readyJobs} repair is ready for delivery`, to: '/services' })
  }
  return items
}

export type ActivityRow = {
  id: string
  at: string
  title: string
  detail: string
  amount: number
  to: string
}

export function recentActivity(shop: ShopBooks): ActivityRow[] {
  const rows: ActivityRow[] = []
  for (const sale of shop.sales) {
    rows.push({
      id: sale.id,
      at: sale.at,
      title: `Sale #${sale.number}`,
      detail: sale.items.map((item) => item.name).join(', '),
      amount: saleTotal(sale),
      to: '/pos',
    })
  }
  for (const recharge of shop.recharges) {
    rows.push({
      id: recharge.id,
      at: recharge.at,
      title: `${recharge.provider} recharge`,
      detail: `${recharge.status} · ${recharge.customerName}`,
      amount: recharge.amount,
      to: '/recharge',
    })
  }
  for (const transfer of shop.transfers) {
    rows.push({
      id: transfer.id,
      at: transfer.at,
      title: 'Online transfer',
      detail: `${transfer.status} · fee ${transfer.serviceCharge}`,
      amount: transfer.amount,
      to: '/online-transfer',
    })
  }
  for (const entry of shop.ledger.filter((row) => row.type === 'collection')) {
    rows.push({
      id: entry.id,
      at: entry.at,
      title: 'Collection',
      detail: entry.description,
      amount: Math.abs(entry.amount),
      to: '/customers',
    })
  }
  return rows.sort((a, b) => (a.at < b.at ? 1 : -1)).slice(0, 6)
}

export function creditStatus(shop: ShopBooks, customerId: string) {
  const due = customerBalance(shop.ledger, customerId)
  const collected = shop.ledger.some((entry) => entry.customerId === customerId && entry.type === 'collection')
  if (due <= 0) return 'paid' as const
  if (collected) return 'partial' as const
  return 'due' as const
}

export function chartDays(shop: ShopBooks) {
  const today = todaySalesTotal(shop)
  return [...shop.history, { date: DEMO_TODAY, total: today }]
}

export function dayClosedMessage() {
  return 'This demo day is closed. Reopen it from Daily Closing before recording more money movement.'
}
