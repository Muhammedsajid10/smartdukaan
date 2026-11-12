import { useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { EmptyState, ErrorState, LoadingBlock, PageHeader, SelectField, TextField } from '@/components/shared/common'
import { useShopManagement } from '@/context/shop-context'
import { demoError, success } from '@/lib/toast'
import { listProducts, type ProductRecord } from '@/services/product-service'
import { adjustStock, getInventoryByProduct, inventoryErrorMessage, listInventory, type InventoryItem, type ProductInventory } from '@/services/inventory-service'

export function StockCountPage() {
  const { activeShopId, shops } = useShopManagement()
  const activeRole = shops.find(({ shop }) => shop._id === activeShopId)?.role
  const canAdjustInventory = activeRole === 'owner' || activeRole === 'admin' || activeRole === 'manager'
  const [params] = useSearchParams()
  const [products, setProducts] = useState<ProductRecord[]>([])
  const [inventory, setInventory] = useState<InventoryItem[]>([])
  const [selectedInventory, setSelectedInventory] = useState<ProductInventory['inventory']>([])
  const [selectedInventoryLoading, setSelectedInventoryLoading] = useState(false)
  const [selectedInventoryError, setSelectedInventoryError] = useState('')
  const [productId, setProductId] = useState(params.get('product') ?? '')
  const [variantId, setVariantId] = useState('root')
  const [query, setQuery] = useState('')
  const [type, setType] = useState<'adjustment_in' | 'adjustment_out'>('adjustment_in')
  const [quantity, setQuantity] = useState('')
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const [quantityError, setQuantityError] = useState('')
  const [loading, setLoading] = useState(true)
  const [pending, setPending] = useState(false)
  const inventoryRequestId = useRef(0)

  async function load() {
    if (!activeShopId) return
    setLoading(true)
    setError('')
    try {
      const [productResult, inventoryResult] = await Promise.all([listProducts(activeShopId), listInventory(activeShopId)])
      setProducts(productResult.products)
      setInventory(inventoryResult.items)
      if (!productId && productResult.products[0]) setProductId(productResult.products[0]._id)
    } catch (reason: unknown) {
      setError(inventoryErrorMessage(reason))
    } finally {
      setLoading(false)
    }
  }

  async function loadSelectedInventory(shopId: string, selectedProductId: string) {
    const requestId = ++inventoryRequestId.current
    setSelectedInventory([])
    setSelectedInventoryError('')
    if (!selectedProductId) {
      setSelectedInventoryLoading(false)
      return
    }
    setSelectedInventoryLoading(true)
    try {
      const result = await getInventoryByProduct(shopId, selectedProductId)
      if (requestId === inventoryRequestId.current) setSelectedInventory(result.inventory)
    } catch (reason: unknown) {
      if (requestId === inventoryRequestId.current) setSelectedInventoryError(inventoryErrorMessage(reason))
    } finally {
      if (requestId === inventoryRequestId.current) setSelectedInventoryLoading(false)
    }
  }

  useEffect(() => { void load() }, [activeShopId])
  useEffect(() => {
    if (activeShopId) void loadSelectedInventory(activeShopId, productId)
    else {
      inventoryRequestId.current += 1
      setSelectedInventory([])
      setSelectedInventoryLoading(false)
    }
  }, [activeShopId, productId])

  const filteredProducts = useMemo(() => {
    const needle = query.trim().toLowerCase()
    return products.filter((product) => !needle || `${product.name} ${product.sku}`.toLowerCase().includes(needle))
  }, [products, query])
  const product = products.find((item) => item._id === productId) ?? null
  const targetVariantId = variantId === 'root' ? null : variantId
  const current = selectedInventory.find((item) => item.variantId === targetVariantId)

  async function save() {
    if (!canAdjustInventory) return
    const parsed = Number(quantity)
    if (!productId) return setError('Select a product.')
    if (!Number.isInteger(parsed) || parsed <= 0) {
      setQuantityError('Please enter a valid stock quantity.')
      return
    }
    if (product?.hasVariants && !targetVariantId) return setError('Select a product variant.')
    if (!product?.hasVariants && targetVariantId) return setError('This product does not have variants.')
    if (pending || !activeShopId) return
    setPending(true)
    setError('')
    setQuantityError('')
    try {
      await adjustStock(activeShopId, { productId, variantId: targetVariantId, type, quantity: parsed, note: note.trim() || undefined })
      setQuantity('')
      setNote('')
      success('Stock adjusted successfully.')
      await Promise.all([load(), loadSelectedInventory(activeShopId, productId)])
    } catch (reason: unknown) {
      const message = inventoryErrorMessage(reason)
      setError(message)
      demoError(message)
    } finally {
      setPending(false)
    }
  }

  if (!activeShopId) return <><PageHeader title="Stock adjustment" /><EmptyState title="No shop selected" body="Select an accessible shop before adjusting inventory." /></>
  if (loading) return <LoadingBlock label="Loading inventory" />
  if (error && products.length === 0) return <><PageHeader title="Stock adjustment" /><ErrorState title="Could not load inventory" body={error} /></>
  if (!canAdjustInventory) return <><PageHeader title="Stock adjustment" /><EmptyState title="Stock adjustments are restricted" body="Your role can view inventory but cannot adjust stock. Ask a shop owner, admin, or manager for access." /></>

  return <>
    <PageHeader title="Stock adjustment" description="Apply a confirmed increase or decrease through the inventory API." />
    {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
    <div className="grid gap-4 lg:grid-cols-[0.9fr_1.1fr]">
      <Card>
        <CardHeader><CardTitle>Products</CardTitle></CardHeader>
        <CardContent className="grid gap-3">
          <label className="sr-only" htmlFor="stock-search">Search products</label>
          <Input id="stock-search" placeholder="Search products" value={query} onChange={(event) => setQuery(event.target.value)} />
          <ul className="grid max-h-[28rem] gap-2 overflow-y-auto">
            {filteredProducts.map((item) => {
              const listStock = inventory.find((row) => row.productId === item._id && !row.variantId)
              return <li key={item._id}><button type="button" onClick={() => { setProductId(item._id); setVariantId('root'); setError('') }} className={`flex w-full items-center justify-between gap-2 rounded-md border px-3 py-2 text-left text-sm ${item._id === productId ? 'border-primary bg-primary/10 font-medium' : 'border-border hover:bg-accent'}`}><span>{item.name}<span className="block text-xs text-muted-foreground">{item.sku}</span></span><span>{item.hasVariants ? 'Variants' : listStock?.availableQuantity ?? '—'}</span></button></li>
            })}
          </ul>
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle>{product?.name ?? 'Adjust stock'}</CardTitle></CardHeader>
        <CardContent className="grid gap-3">
          {product ? <>
            {selectedInventoryLoading ? <p className="text-sm text-muted-foreground" role="status">Loading selected product stock…</p> : null}
            {selectedInventoryError ? <p className="text-sm text-destructive" role="alert">{selectedInventoryError}</p> : null}
            {!selectedInventoryLoading && !selectedInventoryError ? <p className="text-sm text-muted-foreground">Current available quantity: {current ? current.availableQuantity : 'No inventory record'}</p> : null}
            {product.hasVariants ? <SelectField id="stock-variant" label="Variant" value={variantId} onValueChange={setVariantId} options={product.variants.map((variant) => ({ value: variant._id, label: `${variant.name} · ${variant.sku}` }))} placeholder="Select variant" /> : null}
            <SelectField id="stock-type" label="Operation" value={type} onValueChange={(value) => setType(value as typeof type)} options={[{ value: 'adjustment_in', label: 'Increase stock' }, { value: 'adjustment_out', label: 'Decrease stock' }]} />
            <TextField id="stock-quantity" label="Quantity" inputMode="numeric" value={quantity} error={quantityError} onChange={(event) => { setQuantity(event.target.value); if (Number.isInteger(Number(event.target.value)) && Number(event.target.value) > 0) setQuantityError('') }} />
            <TextField id="stock-note" label="Note (optional)" value={note} onChange={(event) => setNote(event.target.value)} />
            <Button type="button" onClick={() => void save()} disabled={pending || selectedInventoryLoading || Boolean(selectedInventoryError) || !current}>{pending ? 'Saving…' : 'Save adjustment'}</Button>
          </> : <EmptyState title="Select a product" body="Choose a product to view its current inventory." />}
        </CardContent>
      </Card>
    </div>
  </>
}
