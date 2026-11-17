import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { ErrorState, EmptyState, LoadingBlock, Money, PageHeader, StatusBadge, TextField } from '@/components/shared/common'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useShopManagement } from '@/context/shop-context'
import { formatWhen, parseAmount, rupeesToPaise } from '@/lib/format'
import { demoError, success } from '@/lib/toast'
import { addVariant, getProduct, productErrorMessage, updateVariant, type ProductDetails, type ProductVariant } from '@/services/product-service'
import { inventoryErrorMessage, listMovements, type StockMovementList } from '@/services/inventory-service'

type VariantForm = { name: string; sku: string; barcode: string; cost: string; price: string; opening: string }
const emptyVariant: VariantForm = { name: '', sku: '', barcode: '', cost: '', price: '', opening: '0' }

export function ProductDetailPage() {
  const { productId = '' } = useParams()
  const { activeShopId, shops } = useShopManagement()
  const activeRole = shops.find(({ shop }) => shop._id === activeShopId)?.role
  const canUpdateInventory = activeRole === 'owner' || activeRole === 'admin' || activeRole === 'manager'
  const [details, setDetails] = useState<ProductDetails | null>(null)
  const [movements, setMovements] = useState<StockMovementList['movements']>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [variantEditing, setVariantEditing] = useState<ProductVariant | 'new' | null>(null)
  const [variantForm, setVariantForm] = useState(emptyVariant)
  const [variantError, setVariantError] = useState('')
  const [pending, setPending] = useState(false)

  async function load() {
    if (!activeShopId || !productId) return
    setLoading(true)
    setError('')
    try {
      const [nextDetails, movementResult] = await Promise.all([getProduct(activeShopId, productId), listMovements(activeShopId, { productId })])
      setDetails(nextDetails)
      setMovements(movementResult.movements)
    } catch (reason: unknown) {
      setError(productErrorMessage(reason) === 'Something went wrong. Please try again.' ? inventoryErrorMessage(reason) : productErrorMessage(reason))
    } finally { setLoading(false) }
  }

  useEffect(() => { void load() }, [activeShopId, productId])

  function openVariant(variant: ProductVariant | 'new') {
    setVariantError('')
    setVariantEditing(variant)
    if (variant === 'new') setVariantForm(emptyVariant)
    else setVariantForm({ name: variant.name, sku: variant.sku, barcode: variant.barcode ?? '', cost: String(variant.costPrice / 100), price: String(variant.sellingPrice / 100), opening: '0' })
  }

  async function saveVariant() {
    if (!canUpdateInventory || !activeShopId || !details || pending) return
    const cost = parseAmount(variantForm.cost)
    const price = parseAmount(variantForm.price)
    const costPaise = cost === null ? null : rupeesToPaise(cost)
    const pricePaise = price === null ? null : rupeesToPaise(price)
    const opening = Number(variantForm.opening)
    if (!variantForm.name.trim()) return setVariantError('Variant name is required.')
    if (costPaise === null || pricePaise === null) return setVariantError('Enter non-negative prices with no more than two decimal places.')
    if (!Number.isInteger(opening) || opening < 0) return setVariantError('Please enter a valid stock quantity.')
    setPending(true)
    try {
      const input = { name: variantForm.name.trim(), sku: variantForm.sku.trim() || undefined, barcode: variantForm.barcode.trim() || undefined, costPrice: costPaise, sellingPrice: pricePaise }
      if (variantEditing === 'new') { await addVariant(activeShopId, details.product._id, { ...input, openingQuantity: opening }); success('Variant added successfully.') }
      else if (variantEditing) { await updateVariant(activeShopId, details.product._id, variantEditing._id, input); success('Variant updated successfully.') }
      setVariantEditing(null)
      await load()
    } catch (reason: unknown) { const message = productErrorMessage(reason); setVariantError(message); demoError(message) } finally { setPending(false) }
  }

  if (!activeShopId) return <><PageHeader title="Product" /><EmptyState title="No shop selected" body="Select an accessible shop before viewing products." /></>
  if (loading) return <LoadingBlock label="Loading product details" />
  if (error || !details) return <><PageHeader title="Product" breadcrumbs={[{ label: 'Products', to: '/products' }]} /><ErrorState title="Could not load product" body={error || 'Product not found.'} /></>
  const { product, inventory } = details
  const totalAvailable = inventory.reduce((total, row) => total + row.availableQuantity, 0)
  const lowStockVariants = inventory.filter((row) => row.availableQuantity <= product.lowStockThreshold).length
  const stockHealth = inventory.length === 0 ? 'Unknown' : lowStockVariants > 0 ? 'Low Stock' : 'In Stock'
  const inventoryRows = product.hasVariants
    ? product.variants.map((variant) => ({ variantId: variant._id, variant, row: inventory.find((item) => item.variantId === variant._id) }))
    : inventory.map((row) => ({ variantId: row.variantId ?? 'root', variant: undefined, row }))

  return <>
    <PageHeader title={product.name} description={`${product.sku}${product.barcode ? ` · ${product.barcode}` : ''}`} breadcrumbs={[{ label: 'Products', to: '/products' }, { label: product.name }]} actions={canUpdateInventory ? <Button asChild variant="outline"><Link to={`/stock-count?product=${product._id}`}>Adjust stock</Link></Button> : undefined} />
    <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4"><Card><CardHeader><CardTitle className="font-medium text-muted-foreground">Verification</CardTitle></CardHeader><CardContent><StatusBadge status={product.status === 'archived' ? 'unknown' : 'verified'} /></CardContent></Card><Card><CardHeader><CardTitle className="font-medium text-muted-foreground">Total available</CardTitle></CardHeader><CardContent className="text-lg font-semibold">{totalAvailable} units</CardContent></Card><Card><CardHeader><CardTitle className="font-medium text-muted-foreground">Low-stock variants</CardTitle></CardHeader><CardContent className="text-lg font-semibold">{lowStockVariants} of {inventory.length}</CardContent></Card><Card><CardHeader><CardTitle className="font-medium text-muted-foreground">Stock health · threshold {product.lowStockThreshold}</CardTitle></CardHeader><CardContent><span className={`inline-flex rounded-full px-2.5 py-1 text-sm font-medium ${stockHealth === 'Low Stock' ? 'bg-warning-bg text-warning' : stockHealth === 'In Stock' ? 'bg-success-bg text-success' : 'bg-muted text-muted-foreground'}`}>{stockHealth}</span></CardContent></Card></section>
    {product.hasVariants ? <Card><CardHeader className="flex flex-row items-center justify-between"><CardTitle>Variants</CardTitle>{canUpdateInventory ? <Button type="button" onClick={() => openVariant('new')} disabled={product.status === 'archived'}>Add variant</Button> : null}</CardHeader><CardContent>{product.variants.length === 0 ? <EmptyState title="No variants" body="Add a variant to this product." /> : null}</CardContent></Card> : null}
    <Card><CardHeader><CardTitle>Inventory</CardTitle></CardHeader><CardContent>{inventoryRows.length === 0 ? <EmptyState title="No inventory record" body="The backend has not returned an inventory snapshot." /> : <Table className="stack-rows"><TableHeader><TableRow><TableHead>Variant</TableHead><TableHead>SKU</TableHead><TableHead className="text-right">Selling price</TableHead><TableHead className="text-right">On hand</TableHead><TableHead className="text-right">Reserved</TableHead><TableHead className="text-right">Available</TableHead><TableHead>Stock health</TableHead>{canUpdateInventory && product.hasVariants ? <TableHead>Actions</TableHead> : null}</TableRow></TableHeader><TableBody>{inventoryRows.map(({ variantId, variant, row }) => <TableRow key={variantId}><TableCell label="Variant">{variant?.name ?? 'Base product'}</TableCell><TableCell label="SKU">{variant?.sku ?? product.sku}</TableCell><TableCell label="Selling price" className="text-right">{variant ? <Money value={variant.sellingPrice / 100} /> : product.hasVariants ? '—' : <Money value={product.sellingPrice / 100} />}</TableCell><TableCell label="On hand" className="text-right">{row?.quantityOnHand ?? '—'}</TableCell><TableCell label="Reserved" className="text-right">{row?.reservedQuantity ?? '—'}</TableCell><TableCell label="Available" className="text-right">{row?.availableQuantity ?? '—'}</TableCell><TableCell label="Stock health">{row ? <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-medium ${row.availableQuantity <= product.lowStockThreshold ? 'bg-warning-bg text-warning' : 'bg-success-bg text-success'}`}>{row.availableQuantity <= product.lowStockThreshold ? 'Low Stock' : 'In Stock'}</span> : 'Unknown'}</TableCell>{canUpdateInventory && product.hasVariants ? <TableCell label="Actions">{variant ? <Button type="button" variant="outline" size="sm" onClick={() => openVariant(variant)}>Edit</Button> : null}</TableCell> : null}</TableRow>)}</TableBody></Table>}</CardContent></Card>
    <Card><CardHeader><CardTitle>Stock movements</CardTitle></CardHeader><CardContent>{movements.length === 0 ? <p className="text-sm text-muted-foreground">No stock movements found.</p> : <Table className="stack-rows"><TableHeader><TableRow><TableHead>When</TableHead><TableHead>Type</TableHead><TableHead className="text-right">Quantity</TableHead><TableHead>Note</TableHead></TableRow></TableHeader><TableBody>{movements.map((movement) => <TableRow key={movement._id}><TableCell label="When">{formatWhen(movement.createdAt)}</TableCell><TableCell label="Type">{movement.type}</TableCell><TableCell label="Quantity" className="text-right">{movement.quantity}</TableCell><TableCell label="Note">{movement.note ?? '—'}</TableCell></TableRow>)}</TableBody></Table>}</CardContent></Card>
    <Dialog open={canUpdateInventory && variantEditing !== null} onOpenChange={(open) => !open && setVariantEditing(null)}><DialogContent><DialogHeader><DialogTitle>{variantEditing === 'new' ? 'Add variant' : 'Edit variant'}</DialogTitle><DialogDescription>Prices are displayed in rupees and submitted in paise.</DialogDescription></DialogHeader>{variantError ? <p role="alert" className="text-sm text-destructive">{variantError}</p> : null}<div className="grid gap-3"><TextField id="variant-name" label="Name" value={variantForm.name} onChange={(event) => setVariantForm({ ...variantForm, name: event.target.value })} /><TextField id="variant-sku" label="SKU" value={variantForm.sku} onChange={(event) => setVariantForm({ ...variantForm, sku: event.target.value })} /><TextField id="variant-barcode" label="Barcode" value={variantForm.barcode} onChange={(event) => setVariantForm({ ...variantForm, barcode: event.target.value })} /><div className="grid gap-3 sm:grid-cols-2"><TextField id="variant-cost" label="Cost price" inputMode="decimal" value={variantForm.cost} onChange={(event) => setVariantForm({ ...variantForm, cost: event.target.value })} /><TextField id="variant-price" label="Selling price" inputMode="decimal" value={variantForm.price} onChange={(event) => setVariantForm({ ...variantForm, price: event.target.value })} /></div>{variantEditing === 'new' ? <TextField id="variant-opening" label="Opening quantity" inputMode="numeric" value={variantForm.opening} onChange={(event) => setVariantForm({ ...variantForm, opening: event.target.value })} /> : null}</div><DialogFooter><Button type="button" variant="outline" onClick={() => setVariantEditing(null)} disabled={pending}>Cancel</Button><Button type="button" onClick={() => void saveVariant()} disabled={pending}>{pending ? 'Saving…' : 'Save variant'}</Button></DialogFooter></DialogContent></Dialog>
  </>
}
