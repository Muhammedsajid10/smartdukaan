import { LOW_STOCK_DEFAULT } from '@/lib/constants'
import { cashSummary, customerBalance, isLowStock, needsCount, purchaseTotal, salePaid, saleTotal, totalDues, todaySalesTotal } from '@/lib/metrics'
import { profileFor } from '@/data/shops'
import type { DemoData, Product, Sale, SaleItem, ShopBooks, ShopId } from '@/types/domain'

function sale(
  number: string,
  time: string,
  items: SaleItem[],
  payments: Sale['payments'],
  customerId: string | null = null,
): Sale {
  return {
    id: `s-${number}`,
    number,
    at: `2026-10-19T${time}`,
    items,
    payments,
    customerId,
    upiRef: payments.upi > 0 ? `UPI${number}` : '',
  }
}

function mainBooks(): ShopBooks {
  const products: Product[] = [
    { id: 'p-eldino', sku: 'ELD-TC-01', name: 'Eldino Type-C Charger', category: 'Chargers', costPrice: 320, sellingPrice: 500, stockQty: 50, stockStatus: 'verified' },
    { id: 'p-sam-tc', sku: 'SAM-TC-25', name: 'Samsung Type-C 25W', category: 'Chargers', costPrice: 380, sellingPrice: 650, stockQty: 90, stockStatus: 'verified' },
    { id: 'p-v8', sku: 'SAM-V8-01', name: 'Samsung V8 Charger', category: 'Chargers', costPrice: 180, sellingPrice: 400, stockQty: 10, stockStatus: 'verified' },
    { id: 'p-pouch', sku: 'PCH-UNI-01', name: 'Mobile Pouch Universal', category: 'Pouches', costPrice: 70, sellingPrice: 150, stockQty: 50, stockStatus: 'verified' },
    { id: 'p-power', sku: 'PB-10K-01', name: '10000mAh Power Bank', category: 'Power', costPrice: 900, sellingPrice: 1499, stockQty: 14, stockStatus: 'verified' },
    { id: 'p-cover-a54', sku: 'BC-A54', name: 'Samsung Back Cover A54', category: 'Protection', costPrice: 80, sellingPrice: 250, stockQty: 22, stockStatus: 'verified' },
    { id: 'p-cable', sku: 'CBL-TC-1M', name: 'Data Cable 1m Type-C', category: 'Cables', costPrice: 40, sellingPrice: 150, stockQty: 40, stockStatus: 'verified' },
    { id: 'p-jbl', sku: 'AUD-JBL-510', name: 'JBL Tune 510BT', category: 'Audio', costPrice: 1100, sellingPrice: 1799, stockQty: 8, stockStatus: 'verified' },
    { id: 'p-glass-ip13', sku: 'TG-IP13', name: 'Tempered Glass iPhone 13', category: 'Protection', costPrice: 40, sellingPrice: 150, stockQty: 4, stockStatus: 'verified' },
    { id: 'p-glass-a15', sku: 'TG-A15', name: 'Tempered Glass Samsung A15', category: 'Protection', costPrice: 35, sellingPrice: 150, stockQty: 3, stockStatus: 'verified' },
    { id: 'p-otg', sku: 'OTG-TC-01', name: 'OTG Adapter', category: 'Cables', costPrice: 25, sellingPrice: 99, stockQty: 2, stockStatus: 'verified' },
    { id: 'p-sim', sku: 'SIM-EJ-01', name: 'SIM Ejector Pack', category: 'Other', costPrice: 10, sellingPrice: 30, stockQty: 5, stockStatus: 'verified' },
    { id: 'p-micro', sku: 'CBL-MU-1M', name: 'Micro USB Cable', category: 'Cables', costPrice: 30, sellingPrice: 120, stockQty: 1, stockStatus: 'verified' },
    { id: 'p-wired', sku: 'AUD-WR-01', name: 'Wired Earphones Basic', category: 'Audio', costPrice: 50, sellingPrice: 199, stockQty: 4, stockStatus: 'verified' },
    { id: 'p-mem32', sku: 'MEM-32', name: 'Memory Card 32GB', category: 'Memory', costPrice: 180, sellingPrice: 399, stockQty: 2, stockStatus: 'verified' },
    { id: 'p-cover-oppo', sku: 'BC-OP58', name: 'Back Cover Oppo A58', category: 'Protection', costPrice: 70, sellingPrice: 220, stockQty: 3, stockStatus: 'verified' },
    { id: 'p-cable-local', sku: 'CBL-TC-LOC', name: 'Type-C Cable 1m Local', category: 'Cables', costPrice: 25, sellingPrice: 99, stockQty: 5, stockStatus: 'verified' },
    { id: 'p-car', sku: 'CAR-2P-01', name: 'Dual Car Charger', category: 'Chargers', costPrice: 90, sellingPrice: 299, stockQty: 2, stockStatus: 'verified' },
    { id: 'p-selfie', sku: 'SLF-01', name: 'Selfie Stick', category: 'Other', costPrice: 80, sellingPrice: 249, stockQty: 1, stockStatus: 'verified' },
    { id: 'p-aux', sku: 'AUX-1M', name: 'Aux Cable 1m', category: 'Cables', costPrice: 20, sellingPrice: 80, stockQty: 4, stockStatus: 'verified' },
    { id: 'p-boat', sku: 'AUD-BT-255', name: 'boAt Rockerz 255', category: 'Audio', costPrice: 799, sellingPrice: 1299, stockQty: null, stockStatus: 'count_needed' },
    { id: 'p-new-cable', sku: 'CBL-NEW-01', name: 'New Cable Model', category: 'Cables', costPrice: null, sellingPrice: null, stockQty: null, stockStatus: 'unknown' },
  ]

  return {
    profile: profileFor('main'),
    products,
    customers: [
      { id: 'c-amina', name: 'Amina', phone: '9876543210', notes: 'Usually clears dues on Saturday.' },
      { id: 'c-fathima', name: 'Fathima', phone: '9895123456', notes: 'Repair customer. Prefers a call before delivery.' },
      { id: 'c-shafeeq', name: 'Mohammed Shafeeq', phone: '9037123456', notes: '' },
      { id: 'c-nizar', name: 'Nizar', phone: '9847011122', notes: '' },
      { id: 'c-sreeja', name: 'Sreeja M', phone: '8086123987', notes: '' },
      { id: 'c-ravi', name: 'Ravi Kumar', phone: '9847012345', notes: 'Pays the same day.' },
      { id: 'c-anjali', name: 'Anjali', phone: '9745123000', notes: 'Walk-in. No open due.' },
    ],
    ledger: [
      { id: 'l-am-1', customerId: 'c-amina', at: '2026-10-02T10:00:00', type: 'opening', description: 'Opening balance', amount: 200, mode: null },
      { id: 'l-am-2', customerId: 'c-amina', at: '2026-10-08T16:10:00', type: 'sale', description: 'Screen guard sale', amount: 150, mode: 'credit' },
      { id: 'l-am-3', customerId: 'c-amina', at: '2026-10-10T13:20:00', type: 'sale', description: 'Charger sale', amount: 800, mode: 'credit' },
      { id: 'l-am-4', customerId: 'c-amina', at: '2026-10-11T11:05:00', type: 'recharge', description: 'Recharge on credit', amount: 450, mode: 'credit' },
      { id: 'l-am-5', customerId: 'c-amina', at: '2026-10-12T18:40:00', type: 'collection', description: 'Part collection', amount: -350, mode: 'cash' },
      { id: 'l-fa-1', customerId: 'c-fathima', at: '2026-09-20T10:00:00', type: 'opening', description: 'Opening balance', amount: 1000, mode: null },
      { id: 'l-fa-2', customerId: 'c-fathima', at: '2026-10-04T15:00:00', type: 'sale', description: 'Power bank on credit', amount: 601, mode: 'credit' },
      { id: 'l-fa-3', customerId: 'c-fathima', at: '2026-10-19T14:10:00', type: 'sale', description: 'Sale #1050 JBL Tune 510BT', amount: 1799, mode: 'credit' },
      { id: 'l-sh-1', customerId: 'c-shafeeq', at: '2026-10-16T12:30:00', type: 'sale', description: 'Back cover sale', amount: 800, mode: 'credit' },
      { id: 'l-ni-1', customerId: 'c-nizar', at: '2026-10-09T09:00:00', type: 'opening', description: 'Opening balance', amount: 251, mode: null },
      { id: 'l-ni-2', customerId: 'c-nizar', at: '2026-10-19T10:30:00', type: 'sale', description: 'Sale #1045 boAt Rockerz 255', amount: 1299, mode: 'credit' },
      { id: 'l-sr-1', customerId: 'c-sreeja', at: '2026-10-07T17:15:00', type: 'sale', description: 'Memory cards', amount: 1200, mode: 'credit' },
      { id: 'l-ra-1', customerId: 'c-ravi', at: '2026-10-01T11:00:00', type: 'sale', description: 'Cable sale', amount: 450, mode: 'credit' },
      { id: 'l-ra-2', customerId: 'c-ravi', at: '2026-10-01T11:20:00', type: 'collection', description: 'Cleared the same day', amount: -450, mode: 'cash' },
    ],
    sales: [
      sale('1042', '09:15:00', [{ productId: 'p-eldino', name: 'Eldino Type-C Charger', qty: 1, listPrice: 500, chargedPrice: 480 }], { cash: 480, upi: 0, credit: 0 }),
      sale('1043', '09:40:00', [{ productId: 'p-sam-tc', name: 'Samsung Type-C 25W', qty: 1, listPrice: 650, chargedPrice: 650 }], { cash: 0, upi: 650, credit: 0 }),
      sale('1044', '10:05:00', [{ productId: 'p-pouch', name: 'Mobile Pouch Universal', qty: 1, listPrice: 150, chargedPrice: 150 }], { cash: 150, upi: 0, credit: 0 }),
      sale('1045', '10:30:00', [{ productId: 'p-boat', name: 'boAt Rockerz 255', qty: 1, listPrice: 1299, chargedPrice: 1299 }], { cash: 0, upi: 0, credit: 1299 }, 'c-nizar'),
      sale('1046', '11:10:00', [{ productId: 'p-power', name: '10000mAh Power Bank', qty: 1, listPrice: 1499, chargedPrice: 1499 }], { cash: 0, upi: 1499, credit: 0 }),
      sale('1047', '11:45:00', [{ productId: 'p-glass-ip13', name: 'Tempered Glass iPhone 13', qty: 2, listPrice: 150, chargedPrice: 150 }], { cash: 300, upi: 0, credit: 0 }),
      sale('1048', '12:20:00', [{ productId: 'p-cover-a54', name: 'Samsung Back Cover A54', qty: 10, listPrice: 250, chargedPrice: 240 }], { cash: 2400, upi: 0, credit: 0 }),
      sale('1049', '13:05:00', [{ productId: null, name: 'Wired earphones combo', qty: 1, listPrice: 899, chargedPrice: 899 }], { cash: 0, upi: 899, credit: 0 }),
      sale('1050', '14:10:00', [{ productId: 'p-jbl', name: 'JBL Tune 510BT', qty: 1, listPrice: 1799, chargedPrice: 1799 }], { cash: 0, upi: 0, credit: 1799 }, 'c-fathima'),
      sale('1051', '15:00:00', [{ productId: null, name: 'Cables and OTG', qty: 1, listPrice: 974, chargedPrice: 974 }], { cash: 974, upi: 0, credit: 0 }),
      sale('1052', '16:20:00', [{ productId: null, name: 'Assorted accessories', qty: 1, listPrice: 2000, chargedPrice: 2000 }], { cash: 2000, upi: 0, credit: 0 }),
    ],
    recharges: [
      { id: 'r-1', at: '2026-10-19T09:50:00', phone: '9876543210', customerName: 'Amina', customerId: 'c-amina', provider: 'Jio', amount: 299, status: 'successful', paidBy: 'cash', externalRef: 'JIO-1950' },
      { id: 'r-2', at: '2026-10-19T11:20:00', phone: '9847012345', customerName: 'Ravi Kumar', customerId: 'c-ravi', provider: 'Airtel', amount: 199, status: 'successful', paidBy: 'upi', externalRef: 'AIR-1120' },
      { id: 'r-3', at: '2026-10-19T15:40:00', phone: '9037123456', customerName: 'Mohammed Shafeeq', customerId: 'c-shafeeq', provider: 'Vi', amount: 666, status: 'pending', paidBy: 'cash', externalRef: '' },
      { id: 'r-4', at: '2026-10-19T16:05:00', phone: '9000012345', customerName: 'Walk-in', customerId: null, provider: 'BSNL', amount: 49, status: 'failed', paidBy: 'cash', externalRef: '' },
    ],
    transfers: [
      { id: 't-1', at: '2026-10-18T17:10:00', customerName: 'Sreeja M', phone: '8086123987', amount: 2000, serviceCharge: 20, cashReceived: 2020, reference: 'UPI-REF-88121', status: 'verified' },
    ],
    expenses: [
      { id: 'ex-tea', at: '2026-10-19', category: 'Staff refreshments', description: 'Tea and snacks', amount: 180, source: 'cash' },
      { id: 'ex-auto', at: '2026-10-19', category: 'Delivery', description: 'Auto to supplier', amount: 120, source: 'cash' },
      { id: 'ex-pack', at: '2026-10-19', category: 'Packaging', description: 'Cover pouches', amount: 204, source: 'cash' },
      { id: 'ex-power', at: '2026-10-19', category: 'Electricity', description: 'KSEB bill', amount: 1200, source: 'upi' },
      { id: 'ex-net', at: '2026-10-19', category: 'Internet', description: 'Shop broadband', amount: 699, source: 'bank' },
      { id: 'ex-rent', at: '2026-10-01', category: 'Rent', description: 'October shop rent', amount: 15000, source: 'bank' },
    ],
    purchases: [
      {
        id: 'pur-2041',
        at: '2026-10-19T08:40:00',
        supplier: 'Calicut Mobile Traders',
        supplierPhone: '9847001122',
        billNo: 'CMT-2041',
        source: 'cash',
        lines: [
          { productId: 'p-eldino', qty: 2, cost: 320 },
          { productId: 'p-v8', qty: 3, cost: 180 },
          { productId: 'p-pouch', qty: 5, cost: 70 },
          { productId: 'p-glass-a15', qty: 7, cost: 35 },
          { productId: 'p-sim', qty: 2, cost: 12 },
        ],
      },
    ],
    counts: [],
    jobs: [
      { id: 'job-1', at: '2026-10-18T12:00:00', customerName: 'Rahim', phone: '9895111222', device: 'Redmi Note 12', problem: 'Display not responding after a fall', status: 'in_progress', estimate: 1500, amountPaid: 0, paymentMode: null, paidAt: null },
      { id: 'job-2', at: '2026-10-17T15:00:00', customerName: 'Anjali P', phone: '9745123000', device: 'Samsung M14', problem: 'Battery drains by noon', status: 'ready', estimate: 800, amountPaid: 0, paymentMode: null, paidAt: null },
      { id: 'job-3', at: '2026-10-15T11:00:00', customerName: 'Fathima', phone: '9895123456', device: 'iPhone 11', problem: 'Charging port loose', status: 'delivered', estimate: 1200, amountPaid: 1200, paymentMode: 'cash', paidAt: '2026-10-15T18:00:00' },
    ],
    prints: [
      { id: 'pr-1', at: '2026-10-19T10:40:00', description: 'Visiting cards', pages: 50, copies: 1, rate: 2, amount: 100, paymentMode: 'upi', customerId: null },
    ],
    reminders: [],
    history: [
      { date: '2026-10-13', total: 8200 },
      { date: '2026-10-14', total: 9100 },
      { date: '2026-10-15', total: 7600 },
      { date: '2026-10-16', total: 11200 },
      { date: '2026-10-17', total: 6400 },
      { date: '2026-10-18', total: 10150 },
    ],
    cash: { opening: 2000, closed: null },
  }
}

function beachBooks(): ShopBooks {
  return {
    profile: profileFor('beach'),
    products: [
      { id: 'b-eldino', sku: 'ELD-TC-01', name: 'Eldino Type-C Charger', category: 'Chargers', costPrice: 320, sellingPrice: 500, stockQty: 18, stockStatus: 'verified' },
      { id: 'b-pouch', sku: 'PCH-UNI-01', name: 'Mobile Pouch Universal', category: 'Pouches', costPrice: 70, sellingPrice: 150, stockQty: 20, stockStatus: 'verified' },
      { id: 'b-glass', sku: 'TG-A15', name: 'Tempered Glass Samsung A15', category: 'Protection', costPrice: 35, sellingPrice: 150, stockQty: 3, stockStatus: 'verified' },
      { id: 'b-cable', sku: 'CBL-TC-1M', name: 'Data Cable 1m Type-C', category: 'Cables', costPrice: 40, sellingPrice: 150, stockQty: 2, stockStatus: 'verified' },
      { id: 'b-boat', sku: 'AUD-BT-255', name: 'boAt Rockerz 255', category: 'Audio', costPrice: 799, sellingPrice: 1299, stockQty: null, stockStatus: 'count_needed' },
    ],
    customers: [
      { id: 'b-haseeb', name: 'Haseeb', phone: '9746112233', notes: '' },
      { id: 'b-divya', name: 'Divya', phone: '8089556677', notes: '' },
    ],
    ledger: [
      { id: 'bl-1', customerId: 'b-haseeb', at: '2026-10-11T12:00:00', type: 'sale', description: 'Charger on credit', amount: 1500, mode: 'credit' },
      { id: 'bl-2', customerId: 'b-divya', at: '2026-10-14T16:00:00', type: 'sale', description: 'Glass and pouch', amount: 600, mode: 'credit' },
    ],
    sales: [
      sale('2101', '11:00:00', [{ productId: 'b-pouch', name: 'Mobile Pouch Universal', qty: 3, listPrice: 150, chargedPrice: 150 }], { cash: 450, upi: 0, credit: 0 }),
      sale('2102', '15:30:00', [{ productId: 'b-eldino', name: 'Eldino Type-C Charger', qty: 1, listPrice: 500, chargedPrice: 650 }], { cash: 0, upi: 650, credit: 0 }),
    ],
    recharges: [
      { id: 'br-1', at: '2026-10-19T13:10:00', phone: '9746112233', customerName: 'Haseeb', customerId: 'b-haseeb', provider: 'Jio', amount: 149, status: 'pending', paidBy: 'cash', externalRef: '' },
    ],
    transfers: [],
    expenses: [
      { id: 'be-1', at: '2026-10-19', category: 'Staff refreshments', description: 'Tea', amount: 100, source: 'cash' },
    ],
    purchases: [],
    counts: [],
    jobs: [],
    prints: [],
    reminders: [],
    history: [
      { date: '2026-10-13', total: 2400 },
      { date: '2026-10-14', total: 3100 },
      { date: '2026-10-15', total: 1800 },
      { date: '2026-10-16', total: 4200 },
      { date: '2026-10-17', total: 2600 },
      { date: '2026-10-18', total: 3900 },
    ],
    cash: { opening: 1500, closed: null },
  }
}

function assertBooks(shop: ShopBooks, shopId: ShopId) {
  for (const entry of shop.sales) {
    if (Math.abs(saleTotal(entry) - salePaid(entry)) > 0.001) {
      throw new Error(`${shopId} sale ${entry.number} payments do not match the total`)
    }
  }
  for (const purchase of shop.purchases) {
    if (purchaseTotal(purchase) <= 0) throw new Error(`${shopId} purchase ${purchase.billNo} has no total`)
  }
  for (const print of shop.prints) {
    const amount = print.pages * print.copies * print.rate
    if (amount !== print.amount) throw new Error(`${shopId} print ${print.id} amount mismatch`)
  }
  if (shopId === 'main') {
    if (todaySalesTotal(shop) !== 12450) throw new Error(`Main sales total is ${todaySalesTotal(shop)}`)
    if (totalDues(shop) !== 8200) throw new Error(`Main dues are ${totalDues(shop)}`)
    if (customerBalance(shop.ledger, 'c-amina') !== 1250) throw new Error('Amina due drifted')
    if (shop.products.filter((product) => isLowStock(product, LOW_STOCK_DEFAULT)).length !== 12) {
      throw new Error('Low stock count drifted')
    }
    if (shop.products.filter(needsCount).length !== 2) throw new Error('Count-needed products drifted')
    if (cashSummary(shop).expected !== 6300) throw new Error(`Expected cash is ${cashSummary(shop).expected}`)
  }
}

export function createDemoData(): DemoData {
  const shops = { main: mainBooks(), beach: beachBooks() }
  assertBooks(shops.main, 'main')
  assertBooks(shops.beach, 'beach')
  return {
    shops,
    team: [
      { id: 'u-owner', name: 'Rahim Koya', email: 'owner@smartdukaan.in', role: 'owner' },
      { id: 'u-staff', name: 'Anjali P', email: 'staff@smartdukaan.in', role: 'employee' },
    ],
    preferences: { lowStockThreshold: LOW_STOCK_DEFAULT, showDemoHints: true },
  }
}
