import { Minus, Plus, Trash2 } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import { controlClass } from '@/components/ui/input'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import {
  ChoiceGroup,
  ClosedDayBanner,
  ConfirmDialog,
  DemoNote,
  EmptyState,
  Money,
  PageHeader,
  StatusBadge,
  TextField,
} from '@/components/shared/common'
import { useDemoStore } from '@/context/demo-store'
import { useDemoAction } from '@/hooks/use-demo-action'
import { formatINR, formatWhen, moneyEquals, parseAmount, parsePhone } from '@/lib/format'
import { demoError, demoSuccess } from '@/lib/toast'
import type { CustomerPay, Sale } from '@/types/domain'

type CartLine = {
  productId: string
  name: string
  sku: string
  listPrice: number
  charged: string
  qty: number
  stockQty: number | null
  verified: boolean
}

type PayMode = CustomerPay | 'split'

export function PosPage() {
  const { shop, actions } = useDemoStore()
  const { pending, run } = useDemoAction()
  const [query, setQuery] = useState('')
  const [cart, setCart] = useState<CartLine[]>([])
  const [mode, setMode] = useState<PayMode>('cash')
  const [cashPart, setCashPart] = useState('')
  const [upiPart, setUpiPart] = useState('')
  const [creditPart, setCreditPart] = useState('')
  const [cashTendered, setCashTendered] = useState('')
  const [upiRef, setUpiRef] = useState('')
  const [customerId, setCustomerId] = useState('none')
  const [newName, setNewName] = useState('')
  const [newPhone, setNewPhone] = useState('')
  const [error, setError] = useState('')
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [receipt, setReceipt] = useState<Sale | null>(null)

  const results = useMemo(() => {
    const needle = query.trim().toLowerCase()
    if (!needle) return shop.products.slice(0, 6)
    return shop.products
      .filter((product) => `${product.name} ${product.sku}`.toLowerCase().includes(needle))
      .slice(0, 8)
  }, [query, shop.products])

  const lines = cart.map((line) => {
    const charged = parseAmount(line.charged)
    return { ...line, chargedValue: charged, lineTotal: charged === null ? null : charged * line.qty }
  })
  const invalidPrice = lines.some((line) => line.chargedValue === null)
  const total = invalidPrice ? 0 : lines.reduce((sum, line) => sum + (line.lineTotal ?? 0), 0)
  const discount = lines.reduce((sum, line) => {
    if (line.chargedValue === null) return sum
    return sum + Math.max(0, line.listPrice - line.chargedValue) * line.qty
  }, 0)

  function addProduct(productId: string) {
    const product = shop.products.find((item) => item.id === productId)
    if (!product || product.sellingPrice === null) {
      setError('Set a selling price before selling this product.')
      return
    }
    const existing = cart.find((line) => line.productId === product.id)
    const nextQty = (existing?.qty ?? 0) + 1
    if (product.stockStatus === 'verified' && product.stockQty !== null && nextQty > product.stockQty) {
      setError(`${product.name} only has ${product.stockQty} verified in stock.`)
      return
    }
    setError('')
    if (existing) {
      setCart((current) => current.map((line) => (line.productId === product.id ? { ...line, qty: line.qty + 1 } : line)))
      return
    }
    setCart((current) => [
      ...current,
      {
        productId: product.id,
        name: product.name,
        sku: product.sku,
        listPrice: product.sellingPrice ?? 0,
        charged: String(product.sellingPrice),
        qty: 1,
        stockQty: product.stockQty,
        verified: product.stockStatus === 'verified',
      },
    ])
  }

  function payments() {
    if (mode === 'cash') return { cash: total, upi: 0, credit: 0 }
    if (mode === 'upi') return { cash: 0, upi: total, credit: 0 }
    if (mode === 'credit') return { cash: 0, upi: 0, credit: total }
    return {
      cash: parseAmount(cashPart) ?? -1,
      upi: parseAmount(upiPart) ?? -1,
      credit: parseAmount(creditPart) ?? -1,
    }
  }

  function validate() {
    if (shop.cash.closed) return 'This demo day is closed.'
    if (cart.length === 0) return 'Add a product to the cart.'
    if (invalidPrice) return 'Enter a valid charged price on every line.'
    const pay = payments()
    if (pay.cash < 0 || pay.upi < 0 || pay.credit < 0) return 'Enter the split amounts.'
    if (!moneyEquals(pay.cash + pay.upi + pay.credit, total)) return 'Cash, UPI, and credit must equal the total.'
    if (pay.credit > 0 && customerId === 'none' && !newName.trim()) return 'Choose a customer for the credit amount.'
    if (customerId === 'new') {
      if (newName.trim().length < 2) return 'Enter the new customer name.'
      if (!parsePhone(newPhone)) return 'Enter a valid mobile number for the new customer.'
    }
    if (mode === 'cash' && cashTendered.trim()) {
      const tendered = parseAmount(cashTendered)
      if (tendered === null || tendered < total) return 'Cash received must cover the total.'
    }
    return ''
  }

  async function finish() {
    const message = validate()
    if (message) {
      setError(message)
      demoError(message)
      setConfirmOpen(false)
      return
    }
    const pay = payments()
    const outcome = await run(() =>
      actions.completeSale({
        items: cart.map((line) => ({
          productId: line.productId,
          qty: line.qty,
          chargedPrice: parseAmount(line.charged) ?? 0,
        })),
        payments: pay,
        customerId: customerId === 'none' || customerId === 'new' ? null : customerId,
        newCustomer: customerId === 'new' ? { name: newName, phone: newPhone } : null,
        upiRef,
      }),
    )
    if (!outcome) return
    if (!outcome.ok) {
      setError(outcome.message)
      demoError(outcome.message)
      return
    }
    setReceipt(outcome.result)
    setCart([])
    setConfirmOpen(false)
    setError('')
    demoSuccess('Demo sale completed')
  }

  const tendered = parseAmount(cashTendered)
  const change = mode === 'cash' && tendered !== null ? tendered - total : null

  return (
    <>
      <PageHeader title="POS / Sales" description="Search, set the charged price, then choose how the customer pays." />
      <ClosedDayBanner />
      <DemoNote>Completing a sale updates this demo session only. The receipt is not a tax invoice.</DemoNote>
      {error ? (
        <p role="alert" className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm">
          {error}
        </p>
      ) : null}
      <div className="grid gap-4 lg:grid-cols-[1.15fr_0.85fr]">
        <Card>
          <CardHeader>
            <CardTitle>Search and add</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-3">
            <label className="sr-only" htmlFor="pos-search">
              Search by product name or SKU
            </label>
            <Input
              id="pos-search"
              placeholder="Search by product name or SKU"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
            {results.length === 0 ? <EmptyState title="No matching products" body="Try another name or SKU." /> : null}
            <ul className="grid gap-2">
              {results.map((product) => (
                <li key={product.id}>
                  <button
                    type="button"
                    onClick={() => addProduct(product.id)}
                    className="flex w-full items-center justify-between gap-3 rounded-md border border-border bg-background px-3 py-3 text-left transition-colors duration-150 hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                  >
                    <span>
                      <span className="block text-sm font-medium">{product.name}</span>
                      <span className="text-xs text-muted-foreground">
                        {product.stockStatus === 'verified' && product.stockQty !== null
                          ? `${product.stockQty} verified`
                          : 'Stock not verified'}
                        {product.sellingPrice !== null ? ` · list ${formatINR(product.sellingPrice)}` : ' · no list price'}
                      </span>
                    </span>
                    <StatusBadge status={product.stockStatus} />
                  </button>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Cart</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-4">
            {cart.length === 0 ? <EmptyState title="Cart is empty" body="Add a product to start a demo sale." /> : null}
            {lines.map((line) => (
              <div key={line.productId} className="grid gap-2 border-b border-border pb-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-sm font-medium">{line.name}</p>
                    <p className="text-xs text-muted-foreground">
                      List {formatINR(line.listPrice)}
                      {line.chargedValue !== null && line.chargedValue < line.listPrice
                        ? ` · discount ${formatINR((line.listPrice - line.chargedValue) * line.qty)}`
                        : ''}
                      {!line.verified ? ' · stock will not be reduced' : ''}
                    </p>
                  </div>
                  <button
                    type="button"
                    aria-label={`Remove ${line.name}`}
                    className="rounded-md p-1.5 text-muted-foreground transition-colors duration-150 hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                    onClick={() => setCart((current) => current.filter((item) => item.productId !== line.productId))}
                  >
                    <Trash2 className="size-4" />
                  </button>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    aria-label={`Decrease ${line.name}`}
                    onClick={() =>
                      setCart((current) =>
                        current.flatMap((item) => {
                          if (item.productId !== line.productId) return [item]
                          if (item.qty <= 1) return []
                          return [{ ...item, qty: item.qty - 1 }]
                        }),
                      )
                    }
                  >
                    <Minus />
                  </Button>
                  <span className="w-8 text-center tabular-nums">{line.qty}</span>
                  <Button type="button" variant="outline" size="icon" aria-label={`Increase ${line.name}`} onClick={() => addProduct(line.productId)}>
                    <Plus />
                  </Button>
                  <Input
                    aria-label={`Charged price for ${line.name}`}
                    className="w-28"
                    inputMode="decimal"
                    value={line.charged}
                    onChange={(event) =>
                      setCart((current) =>
                        current.map((item) => (item.productId === line.productId ? { ...item, charged: event.target.value } : item)),
                      )
                    }
                  />
                  <span className="ml-auto text-sm font-medium tabular-nums">
                    {line.lineTotal === null ? '—' : formatINR(line.lineTotal)}
                  </span>
                </div>
              </div>
            ))}
            <div className="flex items-center justify-between text-sm">
              <span>Discount</span>
              <Money value={discount} />
            </div>
            <div className="flex items-center justify-between text-lg font-semibold">
              <span>Total</span>
              <Money value={total} />
            </div>
            <p className="sr-only" aria-live="polite">
              Cart total {formatINR(total)}
            </p>
            <ChoiceGroup
              label="Payment"
              value={mode}
              onChange={setMode}
              options={[
                { value: 'cash', label: 'Cash' },
                { value: 'upi', label: 'UPI' },
                { value: 'credit', label: 'Credit' },
                { value: 'split', label: 'Split payment' },
              ]}
            />
            {mode === 'cash' ? (
              <TextField
                id="tendered"
                label="Cash received"
                hint="Leave blank if the customer paid the exact amount."
                inputMode="decimal"
                value={cashTendered}
                onChange={(event) => setCashTendered(event.target.value)}
              />
            ) : null}
            {change !== null && change >= 0 ? <p className="text-sm">Change <Money value={change} /></p> : null}
            {mode === 'upi' ? (
              <TextField id="upi-ref" label="UPI reference" value={upiRef} onChange={(event) => setUpiRef(event.target.value)} />
            ) : null}
            {mode === 'split' ? (
              <div className="grid gap-3 sm:grid-cols-3">
                <TextField id="split-cash" label="Cash" inputMode="decimal" value={cashPart} onChange={(event) => setCashPart(event.target.value)} />
                <TextField id="split-upi" label="UPI" inputMode="decimal" value={upiPart} onChange={(event) => setUpiPart(event.target.value)} />
                <TextField id="split-credit" label="Credit" inputMode="decimal" value={creditPart} onChange={(event) => setCreditPart(event.target.value)} />
              </div>
            ) : null}
            {mode === 'credit' || (mode === 'split' && (parseAmount(creditPart) ?? 0) > 0) ? (
              <div className="grid gap-3">
                <label className="text-sm font-medium" htmlFor="pos-customer">
                  Customer
                </label>
                <select
                  id="pos-customer"
                  className={controlClass}
                  value={customerId}
                  onChange={(event) => setCustomerId(event.target.value)}
                >
                  <option value="none">Select a customer</option>
                  <option value="new">Add a new customer</option>
                  {shop.customers.map((customer) => (
                    <option key={customer.id} value={customer.id}>
                      {customer.name}
                    </option>
                  ))}
                </select>
                {customerId === 'new' ? (
                  <div className="grid gap-3 sm:grid-cols-2">
                    <TextField id="new-name" label="Name" value={newName} onChange={(event) => setNewName(event.target.value)} />
                    <TextField id="new-phone" label="Mobile" inputMode="numeric" value={newPhone} onChange={(event) => setNewPhone(event.target.value)} />
                  </div>
                ) : null}
              </div>
            ) : null}
            <Button type="button" disabled={pending || cart.length === 0 || Boolean(shop.cash.closed)} onClick={() => setConfirmOpen(true)}>
              Complete sale
            </Button>
          </CardContent>
        </Card>
      </div>
      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title="Complete this demo sale?"
        description={`Total ${formatINR(total)}. Stock and credit change only inside this browser session.`}
        confirmLabel="Complete demo sale"
        pending={pending}
        onConfirm={() => void finish()}
      />
      <Dialog open={receipt !== null} onOpenChange={(open) => !open && setReceipt(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Demo receipt</DialogTitle>
            <DialogDescription>Not a tax invoice. This sale was not saved to a database.</DialogDescription>
          </DialogHeader>
          {receipt ? (
            <div id="demo-receipt" className="grid gap-2 text-sm">
              <p className="font-semibold">{shop.profile.name}</p>
              <p>{shop.profile.address}</p>
              <p>
                Sale #{receipt.number} · {formatWhen(receipt.at)}
              </p>
              <ul>
                {receipt.items.map((item) => (
                  <li key={`${item.name}-${item.qty}`} className="flex justify-between gap-3">
                    <span>
                      {item.name} × {item.qty}
                    </span>
                    <span>{formatINR(item.chargedPrice * item.qty)}</span>
                  </li>
                ))}
              </ul>
              <p className="font-semibold">Total {formatINR(receipt.payments.cash + receipt.payments.upi + receipt.payments.credit)}</p>
              <p>
                Cash {formatINR(receipt.payments.cash)} · UPI {formatINR(receipt.payments.upi)} · Credit{' '}
                {formatINR(receipt.payments.credit)}
              </p>
              <p>{shop.profile.receiptFooter}</p>
              <p className="text-xs">DEMO RECEIPT — sample only.</p>
            </div>
          ) : null}
          <Button type="button" variant="outline" onClick={() => window.print()}>
            Print preview
          </Button>
        </DialogContent>
      </Dialog>
    </>
  )
}
