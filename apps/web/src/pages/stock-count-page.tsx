import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { ConfirmDialog, DemoNote, PageHeader, StatusBadge, TextField } from '@/components/shared/common'
import { useDemoStore } from '@/context/demo-store'
import { useDemoAction } from '@/hooks/use-demo-action'
import { parseQty } from '@/lib/format'
import { needsCount } from '@/lib/metrics'
import { demoError, demoSuccess } from '@/lib/toast'
import { cn } from '@/lib/utils'

export function StockCountPage() {
  const { shop, actions } = useDemoStore()
  const { pending, run } = useDemoAction()
  const [params] = useSearchParams()
  const preset = params.get('product')
  const [query, setQuery] = useState('')
  const [productId, setProductId] = useState(preset && shop.products.some((product) => product.id === preset) ? preset : shop.products.find(needsCount)?.id ?? shop.products[0]?.id ?? '')
  const [counted, setCounted] = useState('')
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')
  const [open, setOpen] = useState(false)

  const products = useMemo(() => {
    const needle = query.trim().toLowerCase()
    return [...shop.products].sort((a, b) => Number(needsCount(b)) - Number(needsCount(a))).filter((product) =>
      `${product.name} ${product.sku}`.toLowerCase().includes(needle),
    )
  }, [query, shop.products])

  const product = shop.products.find((item) => item.id === productId) ?? null
  const countedQty = parseQty(counted)
  const expected = product && product.stockStatus === 'verified' ? product.stockQty : null
  const variance = expected === null || countedQty === null ? null : countedQty - expected

  async function save() {
    if (!product || countedQty === null) {
      setError('Enter the counted quantity.')
      setOpen(false)
      return
    }
    const outcome = await run(() => actions.recordCount({ productId: product.id, countedQty, reason }))
    if (!outcome) return
    if (!outcome.ok) {
      setError(outcome.message)
      demoError(outcome.message)
      setOpen(false)
      return
    }
    setCounted('')
    setReason('')
    setOpen(false)
    setError('')
    demoSuccess('Demo count saved in this session')
  }

  return (
    <>
      <PageHeader title="Stock count" description="Compare what you count with the quantity the sample books expect." />
      <DemoNote>A count marks the product verified in this session. It does not update a database.</DemoNote>
      {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
      <div className="grid gap-4 lg:grid-cols-[0.9fr_1.1fr]">
        <Card>
          <CardHeader>
            <CardTitle>Products</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-3">
            <label className="sr-only" htmlFor="count-search">Search products</label>
            <Input id="count-search" placeholder="Search products" value={query} onChange={(event) => setQuery(event.target.value)} />
            <ul className="grid max-h-[28rem] gap-2 overflow-y-auto">
              {products.map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    onClick={() => setProductId(item.id)}
                    className={cn(
                      'flex w-full items-center justify-between gap-2 rounded-md border px-3 py-2 text-left text-sm transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
                      item.id === productId ? 'border-primary bg-primary/10 font-medium' : 'border-border hover:bg-accent',
                    )}
                  >
                    <span>{item.name}</span>
                    <StatusBadge status={item.stockStatus} />
                  </button>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>{product?.name ?? 'Count'}</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-3">
            <p className="text-sm">
              Expected:{' '}
              {expected === null ? 'No verified quantity. This count will be the first verified stock.' : expected}
            </p>
            <TextField id="counted" label="Counted quantity" inputMode="numeric" value={counted} onChange={(event) => setCounted(event.target.value)} />
            <p className="text-sm">
              Variance:{' '}
              {variance === null ? '—' : variance === 0 ? 'No difference' : variance > 0 ? `Excess ${variance}` : `Shortage ${Math.abs(variance)}`}
            </p>
            <TextField
              id="count-reason"
              label="Reason"
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              hint="Required when the count changes stock or sets the first quantity."
            />
            <Button type="button" className="w-fit" onClick={() => setOpen(true)} disabled={!product || pending}>
              Review count
            </Button>
            {shop.counts.length > 0 ? (
              <ul className="grid gap-2 text-sm">
                {shop.counts.slice(0, 5).map((count) => (
                  <li key={count.id}>
                    {shop.products.find((item) => item.id === count.productId)?.name}: counted {count.countedQty}
                    {count.demo ? ' · Demo' : ''}
                  </li>
                ))}
              </ul>
            ) : null}
          </CardContent>
        </Card>
      </div>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title="Save this count?"
        description="The counted quantity becomes the verified on-hand figure in this demo session."
        confirmLabel="Save demo count"
        pending={pending}
        onConfirm={() => void save()}
      />
    </>
  )
}
