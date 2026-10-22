import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import {
  ClosedDayBanner,
  ConfirmDialog,
  DemoNote,
  Money,
  PageHeader,
  SelectField,
  TextField,
} from '@/components/shared/common'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useDemoStore } from '@/context/demo-store'
import { useDemoAction } from '@/hooks/use-demo-action'
import { DEMO_TODAY } from '@/lib/constants'
import { formatWhen, parseAmount, parseQty } from '@/lib/format'
import { productById, purchaseTotal } from '@/lib/metrics'
import { demoError, demoSuccess } from '@/lib/toast'
import type { MoneySource } from '@/types/domain'

type Line = { productId: string; qty: string; cost: string }

export function PurchasesPage() {
  const { shop, actions } = useDemoStore()
  const { pending, run } = useDemoAction()
  const [params] = useSearchParams()
  const preset = params.get('product')
  const [supplier, setSupplier] = useState('')
  const [phone, setPhone] = useState('')
  const [billNo, setBillNo] = useState('')
  const [date, setDate] = useState(DEMO_TODAY)
  const [source, setSource] = useState<MoneySource>('cash')
  const [lines, setLines] = useState<Line[]>([{ productId: preset && shop.products.some((p) => p.id === preset) ? preset : shop.products[0]?.id ?? '', qty: '1', cost: '' }])
  const [error, setError] = useState('')
  const [open, setOpen] = useState(false)

  const preview = useMemo(
    () =>
      lines.reduce((sum, line) => {
        const qty = parseQty(line.qty) ?? 0
        const cost = parseAmount(line.cost) ?? 0
        return sum + qty * cost
      }, 0),
    [lines],
  )

  async function save() {
    const payload = lines.map((line) => ({
      productId: line.productId,
      qty: parseQty(line.qty) ?? 0,
      cost: parseAmount(line.cost) ?? -1,
    }))
    const outcome = await run(() =>
      actions.recordPurchase({
        supplier,
        supplierPhone: phone,
        billNo,
        source,
        at: `${date}T12:00:00`,
        lines: payload,
      }),
    )
    if (!outcome) return
    if (!outcome.ok) {
      setError(outcome.message)
      demoError(outcome.message)
      setOpen(false)
      return
    }
    setSupplier('')
    setPhone('')
    setBillNo('')
    setLines([{ productId: shop.products[0]?.id ?? '', qty: '1', cost: '' }])
    setOpen(false)
    setError('')
    demoSuccess('Demo purchase recorded')
  }

  return (
    <>
      <PageHeader title="Purchases" description="Record a supplier bill. Verified stock increases. Unknown stock is not guessed." />
      <ClosedDayBanner />
      <DemoNote>A cash purchase reduces the sample drawer. It does not pay a real supplier.</DemoNote>
      {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
      <Card>
        <CardHeader>
          <CardTitle>Supplier bill</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3">
          <div className="grid gap-3 md:grid-cols-2">
            <TextField id="supplier" label="Supplier" value={supplier} onChange={(event) => setSupplier(event.target.value)} />
            <TextField id="supplier-phone" label="Supplier phone" value={phone} onChange={(event) => setPhone(event.target.value)} />
            <TextField id="bill-no" label="Bill number" value={billNo} onChange={(event) => setBillNo(event.target.value)} />
            <TextField id="bill-date" label="Date" type="date" value={date} onChange={(event) => setDate(event.target.value)} />
          </div>
          <SelectField
            id="pay-source"
            label="Paid from"
            value={source}
            onValueChange={(value) => setSource(value as MoneySource)}
            options={[
              { value: 'cash', label: 'Cash drawer' },
              { value: 'upi', label: 'UPI' },
              { value: 'bank', label: 'Bank' },
            ]}
          />
          {lines.map((line, index) => (
            <div key={`${line.productId}-${index}`} className="grid gap-3 md:grid-cols-[1.4fr_0.6fr_0.6fr_auto]">
              <SelectField
                id={`line-product-${index}`}
                label={index === 0 ? 'Product' : 'Product'}
                value={line.productId}
                onValueChange={(value) => setLines((current) => current.map((item, i) => (i === index ? { ...item, productId: value } : item)))}
                options={shop.products.map((product) => ({ value: product.id, label: product.name }))}
              />
              <TextField id={`line-qty-${index}`} label="Qty" inputMode="numeric" value={line.qty} onChange={(event) => setLines((current) => current.map((item, i) => (i === index ? { ...item, qty: event.target.value } : item)))} />
              <TextField id={`line-cost-${index}`} label="Cost" inputMode="decimal" value={line.cost} onChange={(event) => setLines((current) => current.map((item, i) => (i === index ? { ...item, cost: event.target.value } : item)))} />
              <Button type="button" className="self-end" variant="outline" onClick={() => setLines((current) => current.filter((_, i) => i !== index))} disabled={lines.length === 1}>
                Remove
              </Button>
            </div>
          ))}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Button type="button" variant="outline" onClick={() => setLines((current) => [...current, { productId: shop.products[0]?.id ?? '', qty: '1', cost: '' }])}>
              Add line
            </Button>
            <p className="text-sm font-medium">Bill total <Money value={preview} /></p>
          </div>
          <Button type="button" className="w-fit" onClick={() => setOpen(true)} disabled={pending}>
            Review purchase
          </Button>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Recent bills</CardTitle>
        </CardHeader>
        <CardContent>
          <Table className="stack-rows">
            <TableHeader>
              <TableRow>
                <TableHead>Bill</TableHead>
                <TableHead>Supplier</TableHead>
                <TableHead>When</TableHead>
                <TableHead>Source</TableHead>
                <TableHead className="text-right">Total</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {shop.purchases.map((purchase) => (
                <TableRow key={purchase.id}>
                  <TableCell label="Bill">
                    {purchase.billNo}
                    {purchase.demo ? ' · Demo' : ''}
                  </TableCell>
                  <TableCell label="Supplier">{purchase.supplier}</TableCell>
                  <TableCell label="When">{formatWhen(purchase.at)}</TableCell>
                  <TableCell label="Source">{purchase.source}</TableCell>
                  <TableCell label="Total" className="text-right">
                    <Money value={purchaseTotal(purchase)} />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          {shop.purchases.length === 0 ? <p className="text-sm text-muted-foreground">No purchases in this sample shop.</p> : null}
        </CardContent>
      </Card>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title="Record this purchase?"
        description={`${supplier || 'Supplier'} · ${billNo || 'bill'} · ${formatWhen(`${date}T12:00:00`)}. Verified products gain the received quantity.`}
        confirmLabel="Record demo purchase"
        pending={pending}
        onConfirm={() => void save()}
      >
        <ul className="text-sm">
          {lines.map((line) => (
            <li key={line.productId + line.qty}>{productById(shop, line.productId)?.name ?? 'Product'} · {line.qty} × {line.cost || '0'}</li>
          ))}
        </ul>
      </ConfirmDialog>
    </>
  )
}
