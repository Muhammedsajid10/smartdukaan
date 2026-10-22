import { MoreHorizontal, Plus } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import {
  DemoNote,
  EmptyState,
  LoadingBlock,
  Money,
  PageHeader,
  PaginationBar,
  SelectField,
  StatusBadge,
  TextField,
} from '@/components/shared/common'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { productCategories, stockStatusLabels } from '@/data/options'
import { useDemoStore } from '@/context/demo-store'
import { useDemoAction } from '@/hooks/use-demo-action'
import { useInitialLoad } from '@/hooks/use-initial-load'
import { parseAmount, parseQty } from '@/lib/format'
import { isLowStock, needsCount } from '@/lib/metrics'
import { demoError, demoSuccess } from '@/lib/toast'
import type { Product, StockStatus } from '@/types/domain'

const pageSize = 8

type FormState = {
  name: string
  sku: string
  category: string
  cost: string
  price: string
  qty: string
  status: StockStatus
}

const emptyForm: FormState = {
  name: '',
  sku: '',
  category: 'Chargers',
  cost: '',
  price: '',
  qty: '',
  status: 'verified',
}

function fromProduct(product: Product): FormState {
  return {
    name: product.name,
    sku: product.sku,
    category: product.category,
    cost: product.costPrice === null ? '' : String(product.costPrice),
    price: product.sellingPrice === null ? '' : String(product.sellingPrice),
    qty: product.stockQty === null ? '' : String(product.stockQty),
    status: product.stockStatus,
  }
}

export function ProductsPage() {
  const { shop, data, actions } = useDemoStore()
  const loading = useInitialLoad()
  const { pending, run } = useDemoAction()
  const [params] = useSearchParams()
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState('all')
  const statusParam = params.get('status')
  const [page, setPage] = useState(1)
  const [statusSource, setStatusSource] = useState(statusParam)
  const [status, setStatus] = useState(statusParam ?? 'all')
  const [editing, setEditing] = useState<Product | null | 'new'>(null)
  const [form, setForm] = useState<FormState>(emptyForm)
  const [formError, setFormError] = useState('')
  if (statusParam && statusParam !== statusSource) {
    setStatusSource(statusParam)
    setStatus(statusParam)
    setPage(1)
  }

  const rows = useMemo(() => {
    const needle = query.trim().toLowerCase()
    return shop.products.filter((product) => {
      const matchesText = !needle || `${product.name} ${product.sku}`.toLowerCase().includes(needle)
      const matchesCategory = category === 'all' || product.category === category
      const matchesStatus =
        status === 'all' ||
        (status === 'low' && isLowStock(product, data.preferences.lowStockThreshold)) ||
        (status === 'count' && needsCount(product)) ||
        product.stockStatus === status
      return matchesText && matchesCategory && matchesStatus
    })
  }, [category, data.preferences.lowStockThreshold, query, shop.products, status])

  const pageCount = Math.max(1, Math.ceil(rows.length / pageSize))
  const visible = rows.slice((page - 1) * pageSize, page * pageSize)

  function openNew() {
    setForm(emptyForm)
    setFormError('')
    setEditing('new')
  }

  function openEdit(product: Product) {
    setForm(fromProduct(product))
    setFormError('')
    setEditing(product)
  }

  async function saveProduct() {
    const cost = form.cost.trim() ? parseAmount(form.cost) : null
    const price = form.price.trim() ? parseAmount(form.price) : null
    const qty = form.qty.trim() ? parseQty(form.qty) : null
    if (form.cost.trim() && cost === null) {
      setFormError('Cost price must be a number.')
      return
    }
    if (form.price.trim() && price === null) {
      setFormError('Selling price must be a number.')
      return
    }
    if (form.qty.trim() && qty === null) {
      setFormError('Stock must be a whole number.')
      return
    }
    const input = {
      name: form.name,
      sku: form.sku,
      category: form.category,
      costPrice: cost,
      sellingPrice: price,
      stockQty: qty,
      stockStatus: form.status,
    }
    const outcome = await run(() =>
      editing && editing !== 'new' ? actions.updateProduct(editing.id, input) : actions.addProduct(input),
    )
    if (!outcome) return
    if (!outcome.ok) {
      setFormError(outcome.message)
      demoError(outcome.message)
      return
    }
    setEditing(null)
    demoSuccess(editing === 'new' ? 'Demo product added' : 'Demo product updated')
  }

  if (loading) return <LoadingBlock />

  return (
    <>
      <PageHeader
        title="Products & stock"
        description="Verified quantities stay separate from stock that still needs a count."
        actions={
          <Button type="button" onClick={openNew}>
            <Plus />
            Add product
          </Button>
        }
      />
      <DemoNote>Search and edits apply to this sample shop only.</DemoNote>
      <div className="grid items-end gap-3 md:grid-cols-[1fr_180px_180px]">
        <div className="relative">
          <label className="sr-only" htmlFor="product-search">
            Search products
          </label>
          <Input
            id="product-search"
            placeholder="Search by name or SKU"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value)
              setPage(1)
            }}
          />
        </div>
        <SelectField
          id="category-filter"
          label="Category"
          value={category}
          onValueChange={(value) => {
            setCategory(value)
            setPage(1)
          }}
          options={[{ value: 'all', label: 'All categories' }, ...productCategories.map((item) => ({ value: item, label: item }))]}
        />
        <SelectField
          id="status-filter"
          label="Stock status"
          value={status}
          onValueChange={(value) => {
            setStatus(value)
            setPage(1)
          }}
          options={[
            { value: 'all', label: 'All statuses' },
            { value: 'verified', label: 'Verified' },
            { value: 'count', label: 'Count needed' },
            { value: 'low', label: 'Low stock' },
            { value: 'unknown', label: 'Unknown' },
          ]}
        />
      </div>
      {rows.length === 0 ? (
        <EmptyState title="No products match" body="Try another name, category, or stock status." />
      ) : (
        <Table className="stack-rows">
          <TableHeader>
            <TableRow>
              <TableHead>Product</TableHead>
              <TableHead>SKU</TableHead>
              <TableHead>Category</TableHead>
              <TableHead className="text-right">Cost</TableHead>
              <TableHead className="text-right">Selling</TableHead>
              <TableHead className="text-right">Stock</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {visible.map((product) => (
              <TableRow key={product.id}>
                <TableCell label="Product">
                  <Link className="font-medium hover:text-primary" to={`/products/${product.id}`}>
                    {product.name}
                  </Link>
                </TableCell>
                <TableCell label="SKU">{product.sku}</TableCell>
                <TableCell label="Category">{product.category}</TableCell>
                <TableCell label="Cost" className="text-right">{product.costPrice === null ? '—' : <Money value={product.costPrice} />}</TableCell>
                <TableCell label="Selling" className="text-right">
                  {product.sellingPrice === null ? '—' : <Money value={product.sellingPrice} />}
                </TableCell>
                <TableCell label="Stock" className="text-right">{product.stockQty === null ? 'Unknown' : product.stockQty}</TableCell>
                <TableCell label="Status">
                  <StatusBadge status={product.stockStatus} />
                  {isLowStock(product, data.preferences.lowStockThreshold) ? (
                    <span className="ml-2 text-xs text-warning">Low</span>
                  ) : null}
                </TableCell>
                <TableCell label="Actions">
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button type="button" variant="ghost" size="icon" aria-label={`Actions for ${product.name}`}>
                        <MoreHorizontal />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem onSelect={() => openEdit(product)}>Edit</DropdownMenuItem>
                      <DropdownMenuItem asChild>
                        <Link to={`/products/${product.id}`}>View history</Link>
                      </DropdownMenuItem>
                      <DropdownMenuItem asChild>
                        <Link to={`/stock-count?product=${product.id}`}>Count stock</Link>
                      </DropdownMenuItem>
                      <DropdownMenuItem asChild>
                        <Link to={`/purchases?product=${product.id}`}>Receive purchase</Link>
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      <PaginationBar page={page} pageCount={pageCount} total={rows.length} onPage={setPage} />
      <Dialog open={editing !== null} onOpenChange={(open) => !open && setEditing(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editing === 'new' ? 'Add product' : 'Edit product'}</DialogTitle>
            <DialogDescription>
              {stockStatusLabels[form.status]}. Verified stock needs a quantity. Unknown stock does not pretend to have a count.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-3">
            {formError ? (
              <p role="alert" className="text-sm text-destructive">
                {formError}
              </p>
            ) : null}
            <TextField id="product-name" label="Name" value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} />
            <TextField id="product-sku" label="SKU" value={form.sku} onChange={(event) => setForm({ ...form, sku: event.target.value })} />
            <SelectField
              id="product-category"
              label="Category"
              value={form.category}
              onValueChange={(value) => setForm({ ...form, category: value })}
              options={productCategories.map((item) => ({ value: item, label: item }))}
            />
            <div className="grid gap-3 sm:grid-cols-2">
              <TextField id="product-cost" label="Cost price" inputMode="decimal" value={form.cost} onChange={(event) => setForm({ ...form, cost: event.target.value })} />
              <TextField id="product-price" label="Selling price" inputMode="decimal" value={form.price} onChange={(event) => setForm({ ...form, price: event.target.value })} />
            </div>
            <TextField id="product-qty" label="Stock quantity" inputMode="numeric" value={form.qty} onChange={(event) => setForm({ ...form, qty: event.target.value })} hint="Leave blank when the quantity is unknown." />
            <SelectField
              id="product-status"
              label="Stock status"
              value={form.status}
              onValueChange={(value) => setForm({ ...form, status: value as StockStatus })}
              options={[
                { value: 'verified', label: 'Verified' },
                { value: 'count_needed', label: 'Count needed' },
                { value: 'unknown', label: 'Unknown' },
              ]}
            />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setEditing(null)}>
              Cancel
            </Button>
            <Button type="button" onClick={() => void saveProduct()} disabled={pending}>
              {pending ? 'Saving…' : 'Save in demo'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
