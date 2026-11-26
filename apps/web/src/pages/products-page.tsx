import { MoreHorizontal, Plus } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { EmptyState, ErrorState, LoadingBlock, Money, PageHeader, PaginationBar, SelectField, StatusBadge, TextField } from '@/components/shared/common'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { productCategories } from '@/data/options'
import { useShopManagement } from '@/context/shop-context'
import { parseAmount, parseQty, rupeesToPaise } from '@/lib/format'
import { demoError, success } from '@/lib/toast'
import { archiveProduct, createProduct, listProducts, productErrorMessage, updateProduct, type ProductRecord, type VariantInput } from '@/services/product-service'
import { listInventory, listLowStockAlerts, type InventoryItem } from '@/services/inventory-service'
import { AuthError } from '@/services/auth-service'

const pageSize = 8
const emptyForm = { name: '', sku: '', barcode: '', category: 'Chargers', cost: '', price: '', qty: '' }
type FormState = typeof emptyForm
type ProductView = ProductRecord & { stockQty: number | null; reservedQty: number; availableQty: number }
type VariantForm = { name: string; sku: string; barcode: string; cost: string; price: string; attributeName: string; attributeValue: string; opening: string }
const emptyVariant: VariantForm = { name: '', sku: '', barcode: '', cost: '0', price: '', attributeName: '', attributeValue: '', opening: '0' }

function toView(product: ProductRecord, inventory: InventoryItem[]) {
  const row = inventory.find((item) => item.productId === product._id && item.variantId === null)
  return { ...product, stockQty: row?.quantityOnHand ?? null, reservedQty: row?.reservedQuantity ?? 0, availableQty: row?.availableQuantity ?? 0 }
}

function fromProduct(product: ProductView): FormState {
  return { name: product.name, sku: product.sku, barcode: product.barcode ?? '', category: product.category ?? 'Other', cost: String(product.costPrice / 100), price: String(product.sellingPrice / 100), qty: product.stockQty === null ? '' : String(product.stockQty) }
}

export function ProductsPage() {
  const { activeShopId, shops } = useShopManagement()
  const activeRole = shops.find(({ shop }) => shop._id === activeShopId)?.role
  const canUpdateInventory = activeRole === 'owner' || activeRole === 'admin' || activeRole === 'manager'
  const [params] = useSearchParams()
  const [products, setProducts] = useState<ProductView[]>([])
  const [lowStockProductIds, setLowStockProductIds] = useState<Set<string>>(new Set())
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState('all')
  const [status, setStatus] = useState(params.get('status') ?? 'all')
  const [page, setPage] = useState(1)
  const [editing, setEditing] = useState<ProductView | 'new' | null>(null)
  const [form, setForm] = useState<FormState>(emptyForm)
  const [hasVariants, setHasVariants] = useState(false)
  const [variants, setVariants] = useState<VariantForm[]>([{ ...emptyVariant }])
  const [fieldErrors, setFieldErrors] = useState<{ name?: string; sku?: string; price?: string; cost?: string; qty?: string }>({})
  const [formError, setFormError] = useState('')
  const [pending, setPending] = useState(false)

  async function loadProducts() {
    if (!activeShopId) return
    setLoading(true)
    setError('')
    try {
      const [productResult, inventoryResult, lowStockResult] = await Promise.all([
        listProducts(activeShopId, { status: status === 'archived' ? 'archived' : 'active' }),
        listInventory(activeShopId),
        status === 'low' ? listLowStockAlerts(activeShopId) : Promise.resolve(null),
      ])
      setProducts(productResult.products.map((product) => toView(product, inventoryResult.items)))
      setLowStockProductIds(new Set(lowStockResult?.alerts.map((alert) => alert.productId) ?? []))
    } catch (reason: unknown) {
      setError(productErrorMessage(reason))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { void loadProducts() }, [activeShopId, status])

  const rows = useMemo(() => {
    const needle = query.trim().toLowerCase()
    return products.filter((product) => {
      const textMatch = !needle || `${product.name} ${product.sku} ${product.barcode ?? ''}`.toLowerCase().includes(needle)
      const categoryMatch = category === 'all' || product.category === category
      const statusMatch = status === 'all' || status === 'archived' && product.status === 'archived' || status === 'low' && lowStockProductIds.has(product._id)
      return textMatch && categoryMatch && statusMatch
    })
  }, [category, lowStockProductIds, products, query, status])
  const pageCount = Math.max(1, Math.ceil(rows.length / pageSize))
  const visible = rows.slice((page - 1) * pageSize, page * pageSize)

  function openNew() { setForm(emptyForm); setFieldErrors({}); setFormError(''); setHasVariants(false); setVariants([{ ...emptyVariant }]); setEditing('new') }
  function openEdit(product: ProductView) { if (!canUpdateInventory) return; setForm(fromProduct(product)); setFieldErrors({}); setFormError(''); setEditing(product) }

  async function saveProduct() {
    if (!canUpdateInventory || !activeShopId || pending) return
    const nextErrors: typeof fieldErrors = {}
    const name = form.name.trim()
    const cost = form.cost.trim() ? parseAmount(form.cost) : 0
    const price = hasVariants ? null : form.price.trim() ? parseAmount(form.price) : null
    const qty = form.qty.trim() ? parseQty(form.qty) : 0
    const costPaise = cost === null ? null : rupeesToPaise(cost)
    const pricePaise = price === null ? null : rupeesToPaise(price)
    if (!name) nextErrors.name = 'Product name is required.'
    if (costPaise === null) nextErrors.cost = 'Please enter a valid product price (up to two decimal places).'
    if (!hasVariants && pricePaise === null) nextErrors.price = 'Please enter a valid product price (up to two decimal places).'
    if (qty === null) nextErrors.qty = 'Please enter a valid stock quantity.'
    const parsedVariants: VariantInput[] = []
    let variantError = ''
    if (editing === 'new' && hasVariants) {
      if (variants.length < 1) variantError = 'Add at least one variant.'
      variants.forEach((variant, index) => {
        const variantCost = variant.cost.trim() ? parseAmount(variant.cost) : 0
        const variantPrice = variant.price.trim() ? parseAmount(variant.price) : null
        const variantCostPaise = variantCost === null ? null : rupeesToPaise(variantCost)
        const variantPricePaise = variantPrice === null ? null : rupeesToPaise(variantPrice)
        const openingQuantity = variant.opening.trim() ? parseQty(variant.opening) : null
        if (!variant.name.trim()) variantError ||= `Enter a name for variant ${index + 1}.`
        else if (variantCostPaise === null || variantPricePaise === null || openingQuantity === null) variantError ||= `Enter valid prices (up to two decimal places) and opening quantity for variant ${index + 1}.`
        else parsedVariants.push({
          name: variant.name.trim(), sku: variant.sku.trim() || undefined, barcode: variant.barcode.trim() || undefined,
          costPrice: variantCostPaise, sellingPrice: variantPricePaise, openingQuantity,
          attributes: variant.attributeName.trim() && variant.attributeValue.trim() ? { [variant.attributeName.trim()]: variant.attributeValue.trim() } : undefined,
        })
      })
    }
    if (variantError) {
      setFormError(variantError)
      return
    }
    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors)
      setFormError('')
      demoError(Object.keys(nextErrors).length > 1 ? 'Please correct the highlighted fields.' : Object.values(nextErrors)[0] ?? 'Please correct the highlighted fields.')
      return
    }
    setPending(true)
    try {
      if (editing === 'new') {
        await createProduct(activeShopId, {
          name, sku: form.sku.trim() || undefined, barcode: form.barcode.trim() || undefined, category: form.category || undefined, costPrice: costPaise ?? 0,
          hasVariants, ...(hasVariants ? { variants: parsedVariants } : { sellingPrice: pricePaise ?? 0, openingQuantity: qty ?? 0 }),
        })
        success('Product created successfully.')
      } else if (editing) {
        await updateProduct(activeShopId, editing._id, { name, sku: form.sku.trim() || undefined, barcode: form.barcode.trim() || undefined, category: form.category || undefined, costPrice: costPaise ?? 0, sellingPrice: pricePaise ?? 0 })
        success('Product updated successfully.')
      }
      setEditing(null)
      await loadProducts()
    } catch (reason: unknown) {
      if (reason instanceof AuthError && reason.validationMessages.length > 0) {
        const nextErrors: typeof fieldErrors = {}
        for (const validationMessage of reason.validationMessages) {
          const message = validationMessage.toLowerCase()
          if (message.includes('product name') || message.includes('name is required')) nextErrors.name = 'Product name is required.'
          else if (message.includes('sku')) nextErrors.sku = 'Please enter a valid SKU.'
          else if (message.includes('sellingprice') || message.includes('selling price')) nextErrors.price = 'Please enter a valid product price.'
          else if (message.includes('costprice') || message.includes('cost price')) nextErrors.cost = 'Please enter a valid product price.'
          else if (message.includes('opening quantity')) nextErrors.qty = 'Please enter a valid stock quantity.'
        }
        if (Object.keys(nextErrors).length > 0) {
          setFieldErrors(nextErrors)
          setFormError('')
          demoError(Object.keys(nextErrors).length > 1 ? 'Please correct the highlighted fields.' : Object.values(nextErrors)[0] ?? 'Please correct the highlighted fields.')
          return
        }
      }
      const message = productErrorMessage(reason)
      setFormError(message)
      demoError(message)
    } finally {
      setPending(false)
    }
  }

  async function archive(product: ProductView) {
    if (!canUpdateInventory || !activeShopId || pending || !window.confirm(`Archive ${product.name}?`)) return
    setPending(true)
    try {
      await archiveProduct(activeShopId, product._id)
      success('Product archived successfully.')
      await loadProducts()
    } catch (reason: unknown) { demoError(productErrorMessage(reason)) } finally { setPending(false) }
  }

  if (!activeShopId) return <><PageHeader title="Products & stock" /><EmptyState title="No shop selected" body="Select an accessible shop before managing products." /></>
  if (loading) return <LoadingBlock label="Loading products" />
  if (error) return <><PageHeader title="Products & stock" /><ErrorState title="Could not load products" body={error} /></>

  return <>
    {!canUpdateInventory ? <style>{'[aria-label^="Actions for "] { display: none; }'}</style> : null}
    <PageHeader title="Products & stock" description="Manage products, prices, identifiers, and stock visibility." actions={canUpdateInventory ? <Button type="button" onClick={openNew}><Plus /> Add product</Button> : undefined} />
    <div className="grid items-end gap-3 md:grid-cols-[1fr_180px_180px]">
      <TextField id="product-search" label="Search" placeholder="Search by name, SKU, or barcode" value={query} onChange={(event) => { setQuery(event.target.value); setPage(1) }} />
      <SelectField id="category-filter" label="Category" value={category} onValueChange={(value) => { setCategory(value); setPage(1) }} options={[{ value: 'all', label: 'All categories' }, ...productCategories.map((item) => ({ value: item, label: item }))]} />
      <SelectField id="status-filter" label="Status" value={status} onValueChange={(value) => { setStatus(value); setPage(1) }} options={[{ value: 'all', label: 'Active products' }, { value: 'low', label: 'Low stock' }, { value: 'archived', label: 'Archived products' }]} />
    </div>
    {rows.length === 0 ? <EmptyState title="No products match" body="Try another name, category, or status." /> : <Table className="stack-rows"><TableHeader><TableRow><TableHead>Product</TableHead><TableHead>SKU</TableHead><TableHead>Category</TableHead><TableHead className="text-right">Cost</TableHead><TableHead className="text-right">Selling</TableHead><TableHead className="text-right">Stock</TableHead><TableHead>Status</TableHead><TableHead>Actions</TableHead></TableRow></TableHeader><TableBody>{visible.map((product) => <TableRow key={product._id}><TableCell label="Product"><Link className="font-medium hover:text-primary" to={`/products/${product._id}`}>{product.name}</Link>{product.barcode ? <span className="block text-xs text-muted-foreground">{product.barcode}</span> : null}</TableCell><TableCell label="SKU">{product.sku}</TableCell><TableCell label="Category">{product.category ?? '—'}</TableCell><TableCell label="Cost" className="text-right"><Money value={product.costPrice / 100} /></TableCell><TableCell label="Selling" className="text-right"><Money value={product.sellingPrice / 100} /></TableCell><TableCell label="Stock" className="text-right">{product.hasVariants ? 'Variants' : product.stockQty === null ? 'Unknown' : product.stockQty}</TableCell><TableCell label="Status"><StatusBadge status={product.status === 'archived' ? 'unknown' : product.stockQty !== null && product.stockQty <= product.lowStockThreshold ? 'count_needed' : 'verified'} /></TableCell><TableCell label="Actions"><DropdownMenu><DropdownMenuTrigger asChild><Button type="button" variant="ghost" size="icon" aria-label={`Actions for ${product.name}`}><MoreHorizontal /></Button></DropdownMenuTrigger><DropdownMenuContent align="end"><DropdownMenuItem onSelect={() => openEdit(product)}>Edit</DropdownMenuItem><DropdownMenuItem asChild><Link to={`/products/${product._id}`}>View details</Link></DropdownMenuItem>{product.status !== 'archived' ? <DropdownMenuItem onSelect={() => void archive(product)}>Archive</DropdownMenuItem> : null}</DropdownMenuContent></DropdownMenu></TableCell></TableRow>)}</TableBody></Table>}
    <PaginationBar page={page} pageCount={pageCount} total={rows.length} onPage={setPage} />
    <Dialog open={canUpdateInventory && editing !== null} onOpenChange={(open) => !open && setEditing(null)}><DialogContent className="max-h-[90vh] overflow-y-auto"><DialogHeader><DialogTitle>{editing === 'new' ? 'Add product' : 'Edit product'}</DialogTitle><DialogDescription>Prices are displayed in rupees and saved using the backend paise convention.</DialogDescription></DialogHeader><div className="grid gap-3">{formError ? <p role="alert" className="text-sm text-destructive">{formError}</p> : null}<TextField id="product-name" label="Name" value={form.name} error={fieldErrors.name} onChange={(event) => { setForm({ ...form, name: event.target.value }); if (event.target.value.trim()) setFieldErrors({ ...fieldErrors, name: undefined }) }} /><TextField id="product-sku" label="SKU (optional)" value={form.sku} error={fieldErrors.sku} onChange={(event) => { setForm({ ...form, sku: event.target.value }); if (event.target.value.trim()) setFieldErrors({ ...fieldErrors, sku: undefined }) }} /><TextField id="product-barcode" label="Barcode (optional)" value={form.barcode ?? ''} onChange={(event) => setForm({ ...form, barcode: event.target.value })} /><SelectField id="product-category" label="Category" value={form.category} onValueChange={(value) => setForm({ ...form, category: value })} options={productCategories.map((item) => ({ value: item, label: item }))} />{editing === 'new' ? <label className="flex items-center justify-between rounded-md border p-3 text-sm" htmlFor="product-has-variants"><span>This product has variants</span><Switch id="product-has-variants" checked={hasVariants} onCheckedChange={setHasVariants} /></label> : null}{hasVariants && editing === 'new' ? <div className="grid gap-3"><p className="text-sm text-muted-foreground">Add one or more variants. Variant SKUs are generated automatically when left blank.</p>{variants.map((variant, index) => <section key={index} className="grid gap-3 rounded-md border p-3"><div className="flex items-center justify-between"><h3 className="font-medium">Variant {index + 1}</h3>{variants.length > 1 ? <Button type="button" variant="outline" size="sm" onClick={() => setVariants(variants.filter((_, row) => row !== index))}>Remove</Button> : null}</div><TextField id={`variant-name-${index}`} label="Name (e.g. Black / 128 GB)" value={variant.name} onChange={(event) => setVariants(variants.map((row, i) => i === index ? { ...row, name: event.target.value } : row))} /><div className="grid gap-3 sm:grid-cols-2"><TextField id={`variant-sku-${index}`} label="SKU (optional)" value={variant.sku} onChange={(event) => setVariants(variants.map((row, i) => i === index ? { ...row, sku: event.target.value } : row))} /><TextField id={`variant-barcode-${index}`} label="Barcode (optional)" value={variant.barcode} onChange={(event) => setVariants(variants.map((row, i) => i === index ? { ...row, barcode: event.target.value } : row))} /></div><div className="grid gap-3 sm:grid-cols-2"><TextField id={`variant-cost-${index}`} label="Cost price" inputMode="decimal" value={variant.cost} onChange={(event) => setVariants(variants.map((row, i) => i === index ? { ...row, cost: event.target.value } : row))} /><TextField id={`variant-price-${index}`} label="Selling price" inputMode="decimal" value={variant.price} onChange={(event) => setVariants(variants.map((row, i) => i === index ? { ...row, price: event.target.value } : row))} /></div><div className="grid gap-3 sm:grid-cols-2"><TextField id={`variant-attribute-name-${index}`} label="Attribute (optional, e.g. Color)" value={variant.attributeName} onChange={(event) => setVariants(variants.map((row, i) => i === index ? { ...row, attributeName: event.target.value } : row))} /><TextField id={`variant-attribute-value-${index}`} label="Value (optional, e.g. Black)" value={variant.attributeValue} onChange={(event) => setVariants(variants.map((row, i) => i === index ? { ...row, attributeValue: event.target.value } : row))} /></div><TextField id={`variant-opening-${index}`} label="Opening quantity" inputMode="numeric" value={variant.opening} onChange={(event) => setVariants(variants.map((row, i) => i === index ? { ...row, opening: event.target.value } : row))} /></section>)}<Button type="button" variant="outline" onClick={() => setVariants([...variants, { ...emptyVariant }])}>Add another variant</Button></div> : <><div className="grid gap-3 sm:grid-cols-2"><TextField id="product-cost" label="Cost price" inputMode="decimal" value={form.cost} error={fieldErrors.cost} onChange={(event) => setForm({ ...form, cost: event.target.value })} /><TextField id="product-price" label="Selling price" inputMode="decimal" value={form.price} error={fieldErrors.price} onChange={(event) => setForm({ ...form, price: event.target.value })} /></div><TextField id="product-qty" label="Opening stock quantity" inputMode="numeric" value={form.qty} error={fieldErrors.qty} disabled={editing !== 'new'} onChange={(event) => setForm({ ...form, qty: event.target.value })} hint={editing === 'new' ? 'Use stock adjustments for existing products.' : 'Stock is managed through inventory adjustments.'} /></>}</div><DialogFooter><Button type="button" variant="outline" onClick={() => setEditing(null)} disabled={pending}>Cancel</Button><Button type="button" onClick={() => void saveProduct()} disabled={pending}>{pending ? 'Saving…' : 'Save product'}</Button></DialogFooter></DialogContent></Dialog>
  </>
}
