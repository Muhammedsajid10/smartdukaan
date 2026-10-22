import { useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Download } from 'lucide-react'
import { EmptyState, ErrorState, LoadingBlock, PageHeader, StatusBadge, TextField } from '@/components/shared/common'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useDemoStore } from '@/context/demo-store'
import { useInitialLoad } from '@/hooks/use-initial-load'
import { DEMO_TODAY } from '@/lib/constants'
import { downloadCsv, formatDate, formatINR, inDateRange } from '@/lib/format'
import { customerBalances, purchaseTotal, saleTotal } from '@/lib/metrics'
import { demoSuccess } from '@/lib/toast'

export function ReportsPage() {
  const { shop } = useDemoStore()
  const loading = useInitialLoad()
  const [from, setFrom] = useState(DEMO_TODAY)
  const [to, setTo] = useState(DEMO_TODAY)
  const [tab, setTab] = useState('sales')
  const invalid = from > to

  const sales = useMemo(() => shop.sales.filter((sale) => inDateRange(sale.at, from, to)), [from, shop.sales, to])
  const collections = useMemo(
    () => shop.ledger.filter((entry) => entry.type === 'collection' && inDateRange(entry.at, from, to)),
    [from, shop.ledger, to],
  )
  const expenses = useMemo(() => shop.expenses.filter((expense) => inDateRange(expense.at, from, to)), [from, shop.expenses, to])
  const dues = customerBalances(shop).filter((row) => row.due > 0)

  function exportCurrent() {
    if (invalid) return
    if (tab === 'sales') {
      downloadCsv('smartdukaan-demo-sales.csv', [
        ['Number', 'Date', 'Items', 'Total'],
        ...sales.map((sale) => [sale.number, sale.at.slice(0, 10), sale.items.map((item) => item.name).join('; '), String(saleTotal(sale))]),
      ])
    } else if (tab === 'collections') {
      downloadCsv('smartdukaan-demo-collections.csv', [
        ['Date', 'Description', 'Amount'],
        ...collections.map((entry) => [entry.at.slice(0, 10), entry.description, String(Math.abs(entry.amount))]),
      ])
    } else if (tab === 'expenses') {
      downloadCsv('smartdukaan-demo-expenses.csv', [
        ['Date', 'Category', 'Description', 'Amount', 'Source'],
        ...expenses.map((expense) => [expense.at.slice(0, 10), expense.category, expense.description, String(expense.amount), expense.source]),
      ])
    } else if (tab === 'credit') {
      downloadCsv('smartdukaan-demo-credit.csv', [
        ['Customer', 'Phone', 'Due'],
        ...dues.map((row) => [row.customer.name, row.customer.phone, String(row.due)]),
      ])
    } else {
      downloadCsv('smartdukaan-demo-stock.csv', [
        ['SKU', 'Name', 'Status', 'Qty', 'Cost', 'Selling'],
        ...shop.products.map((product) => [
          product.sku,
          product.name,
          product.stockStatus,
          product.stockQty === null ? '' : String(product.stockQty),
          product.costPrice === null ? '' : String(product.costPrice),
          product.sellingPrice === null ? '' : String(product.sellingPrice),
        ]),
      ])
    }
    demoSuccess('Demo CSV downloaded')
  }

  if (loading) return <LoadingBlock label="Preparing sample reports" />

  return (
    <>
      <PageHeader
        title="Reports"
        description="Sample figures for this shop. Export downloads a CSV from the browser."
        actions={
          <Button type="button" variant="outline" onClick={exportCurrent} disabled={invalid}>
            <Download />
            Export demo CSV
          </Button>
        }
      />
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField id="from-date" label="From" type="date" value={from} onChange={(event) => setFrom(event.target.value)} />
        <TextField id="to-date" label="To" type="date" value={to} onChange={(event) => setTo(event.target.value)} />
      </div>
      {invalid ? <ErrorState title="Check the dates" body="The start date must be on or before the end date." /> : null}
      <Tabs value={tab} onValueChange={setTab}>
        <TabsList>
          <TabsTrigger value="sales">Daily sales</TabsTrigger>
          <TabsTrigger value="collections">Collections</TabsTrigger>
          <TabsTrigger value="expenses">Expenses</TabsTrigger>
          <TabsTrigger value="credit">Outstanding credit</TabsTrigger>
          <TabsTrigger value="stock">Stock summary</TabsTrigger>
        </TabsList>
        <TabsContent value="sales">
          {invalid ? null : sales.length === 0 ? (
            <EmptyState title="No sales in this range" body="Widen the dates to include the sample shop day." />
          ) : (
            <ReportTable
              headers={['Bill', 'Date', 'Items', 'Total']}
              rows={sales.map((sale) => [sale.number, formatDate(sale.at), sale.items.map((item) => item.name).join(', '), formatINR(saleTotal(sale))])}
              total={formatINR(sales.reduce((sum, sale) => sum + saleTotal(sale), 0))}
            />
          )}
        </TabsContent>
        <TabsContent value="collections">
          {invalid ? null : collections.length === 0 ? (
            <EmptyState title="No collections in this range" body="Collections already in the sample books use earlier dates." />
          ) : (
            <ReportTable
              headers={['Date', 'Description', 'Amount']}
              rows={collections.map((entry) => [formatDate(entry.at), entry.description, formatINR(Math.abs(entry.amount))])}
            />
          )}
        </TabsContent>
        <TabsContent value="expenses">
          {invalid ? null : expenses.length === 0 ? (
            <EmptyState title="No expenses in this range" body="Try including 1 Oct 2026 to see the sample rent." />
          ) : (
            <ReportTable
              headers={['Date', 'Category', 'Description', 'Amount']}
              rows={expenses.map((expense) => [formatDate(expense.at), expense.category, expense.description, formatINR(expense.amount)])}
              total={formatINR(expenses.reduce((sum, expense) => sum + expense.amount, 0))}
            />
          )}
        </TabsContent>
        <TabsContent value="credit">
          <p className="mb-3 text-[13px] text-muted-foreground">This is the current due snapshot. The date filter does not change it.</p>
          {dues.length === 0 ? (
            <EmptyState title="No outstanding credit" body="Every sample customer is clear." />
          ) : (
            <ReportTable
              headers={['Customer', 'Mobile', 'Due']}
              rows={dues.map((row) => [row.customer.name, row.customer.phone, formatINR(row.due)])}
              total={formatINR(dues.reduce((sum, row) => sum + row.due, 0))}
            />
          )}
        </TabsContent>
        <TabsContent value="stock">
          <p className="mb-3 text-[13px] text-muted-foreground">Current sample stock. The date filter does not change it.</p>
          <Table className="stack-rows">
            <TableHeader>
              <TableRow>
                <TableHead>Product</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Qty</TableHead>
                <TableHead className="text-right">Stock value</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {shop.products.map((product) => (
                <TableRow key={product.id}>
                  <TableCell label="Product">{product.name}</TableCell>
                  <TableCell label="Status"><StatusBadge status={product.stockStatus} /></TableCell>
                  <TableCell label="Qty" className="text-right">{product.stockQty ?? '—'}</TableCell>
                  <TableCell label="Stock value" className="text-right">
                    {product.stockQty !== null && product.costPrice !== null ? formatINR(product.stockQty * product.costPrice) : '—'}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <p className="mt-2 text-[13px] text-muted-foreground">
            Purchases in range are not listed here. Latest bill total{' '}
            {shop.purchases[0] ? formatINR(purchaseTotal(shop.purchases[0])) : '—'}.
          </p>
        </TabsContent>
      </Tabs>
    </>
  )
}

function isNumericColumn(header: string) {
  return /qty|amount|total|due|value|fee|price/i.test(header)
}

function ReportTable({ headers, rows, total }: { headers: string[]; rows: string[][]; total?: string }) {
  return (
    <Table className="stack-rows">
      <TableHeader>
        <TableRow>
          {headers.map((header) => (
            <TableHead key={header} className={isNumericColumn(header) ? 'text-right' : undefined}>
              {header}
            </TableHead>
          ))}
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((row, index) => (
          <TableRow key={`${row[0]}-${index}`}>
            {row.map((cell, cellIndex) => (
              <TableCell
                key={`${headers[cellIndex]}-${cell}`}
                label={headers[cellIndex]}
                className={isNumericColumn(headers[cellIndex]) ? 'text-right' : undefined}
              >
                {cell}
              </TableCell>
            ))}
          </TableRow>
        ))}
        {total ? (
          <TableRow>
            <TableCell label={headers[0]} className="font-semibold">
              Total
            </TableCell>
            {headers.slice(1, -1).map((header) => (
              <TableCell key={header} label={header} className={isNumericColumn(header) ? 'text-right' : undefined} />
            ))}
            <TableCell label={headers[headers.length - 1]} className="text-right font-semibold">
              {total}
            </TableCell>
          </TableRow>
        ) : null}
      </TableBody>
    </Table>
  )
}
