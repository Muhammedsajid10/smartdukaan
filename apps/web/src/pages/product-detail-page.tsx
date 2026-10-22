import { Link, useParams } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { ErrorState, Money, PageHeader, StatusBadge } from '@/components/shared/common'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useDemoStore } from '@/context/demo-store'
import { formatWhen } from '@/lib/format'
import { productById } from '@/lib/metrics'

export function ProductDetailPage() {
  const { productId = '' } = useParams()
  const { shop } = useDemoStore()
  const product = productById(shop, productId)

  if (!product) {
    return (
      <>
        <PageHeader title="Product" breadcrumbs={[{ label: 'Products', to: '/products' }, { label: 'Missing' }]} />
        <ErrorState title="Product not found" body="It is not in this sample shop." />
      </>
    )
  }

  const rows: { id: string; at: string; label: string; change: string; note: string }[] = []
  for (const sale of shop.sales) {
    for (const item of sale.items) {
      if (item.productId === product.id) {
        rows.push({
          id: `${sale.id}-${item.name}`,
          at: sale.at,
          label: `Sale #${sale.number}`,
          change: `-${item.qty}`,
          note: item.chargedPrice === item.listPrice ? 'Sold at list price' : 'Charged price differed from list',
        })
      }
    }
  }
  for (const purchase of shop.purchases) {
    for (const line of purchase.lines) {
      if (line.productId === product.id) {
        rows.push({
          id: `${purchase.id}-${line.productId}`,
          at: purchase.at,
          label: `Purchase ${purchase.billNo}`,
          change: `+${line.qty}`,
          note: purchase.supplier,
        })
      }
    }
  }
  for (const count of shop.counts) {
    if (count.productId === product.id) {
      rows.push({
        id: count.id,
        at: count.at,
        label: 'Stock count',
        change: String(count.countedQty),
        note: count.reason || 'Counted quantity became the verified stock',
      })
    }
  }
  rows.sort((a, b) => (a.at < b.at ? 1 : -1))

  return (
    <>
      <PageHeader
        title={product.name}
        description={product.sku}
        breadcrumbs={[{ label: 'Products', to: '/products' }, { label: product.name }]}
        actions={
          <>
            <Button asChild variant="outline">
              <Link to={`/stock-count?product=${product.id}`}>Count stock</Link>
            </Button>
            <Button asChild>
              <Link to={`/purchases?product=${product.id}`}>Receive purchase</Link>
            </Button>
          </>
        }
      />
      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Card>
          <CardHeader>
            <CardTitle className="font-medium text-muted-foreground">Status</CardTitle>
          </CardHeader>
          <CardContent>
            <StatusBadge status={product.stockStatus} />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="font-medium text-muted-foreground">On hand</CardTitle>
          </CardHeader>
          <CardContent className="text-lg font-semibold tabular-nums">{product.stockQty === null ? 'Unknown' : product.stockQty}</CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="font-medium text-muted-foreground">Cost</CardTitle>
          </CardHeader>
          <CardContent className="text-lg font-semibold">{product.costPrice === null ? '—' : <Money value={product.costPrice} />}</CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="font-medium text-muted-foreground">Selling</CardTitle>
          </CardHeader>
          <CardContent className="text-lg font-semibold">{product.sellingPrice === null ? '—' : <Money value={product.sellingPrice} />}</CardContent>
        </Card>
      </section>
      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">No sample movements for this product yet.</p>
      ) : (
        <Table className="stack-rows">
          <TableHeader>
            <TableRow>
              <TableHead>When</TableHead>
              <TableHead>Event</TableHead>
              <TableHead className="text-right">Quantity</TableHead>
              <TableHead>Note</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => (
              <TableRow key={row.id}>
                <TableCell label="When">{formatWhen(row.at)}</TableCell>
                <TableCell label="Event">{row.label}</TableCell>
                <TableCell label="Quantity" className="text-right">{row.change}</TableCell>
                <TableCell label="Note">{row.note}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </>
  )
}
