import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { EmptyState, PageHeader, SelectField, TextField } from '@/components/shared/common'
import { useShopManagement } from '@/context/shop-context'
import { parseQty } from '@/lib/format'
import { demoError, success } from '@/lib/toast'
import {
  adjustStock,
  getInventoryByProduct,
  getProduct,
  searchProducts,
  type InventoryProduct,
  type ProductInventory,
} from '@/services/inventory-service'
import { AuthError } from '@/services/auth-service'

function errorMessage(error: unknown) {
  return error instanceof AuthError ? error.message : 'Unable to load inventory. Please try again.'
}

export function StockCountPage() {
  const { activeShopId } = useShopManagement()

  return <StockCountContent key={activeShopId ?? 'no-shop'} />
}

function StockCountContent() {
  const { activeShopId, shops, loading: shopsLoading } = useShopManagement()

  const activeRole = shops.find(
    ({ shop }) => shop._id === activeShopId
  )?.role

  const canAdjustInventory =
    activeRole === 'owner' ||
    activeRole === 'admin' ||
    activeRole === 'manager'
  const [params] = useSearchParams()
  const presetProductId = params.get('product')
  const [query, setQuery] = useState('')
  const [page, setPage] = useState(1)
  const [products, setProducts] = useState<InventoryProduct[]>([])
  const [total, setTotal] = useState(0)
  const [totalPages, setTotalPages] = useState(1)
  const [productsLoading, setProductsLoading] = useState(false)
  const [productsError, setProductsError] = useState('')
  const [selectedProduct, setSelectedProduct] = useState<InventoryProduct | null>(null)
  const [inventory, setInventory] = useState<ProductInventory | null>(null)
  const [inventoryLoading, setInventoryLoading] = useState(false)
  const [inventoryError, setInventoryError] = useState('')
  const [variantId, setVariantId] = useState('')
  const [counted, setCounted] = useState('')
  const [reason, setReason] = useState('')
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')

  useEffect(() => {
    setSelectedProduct(null)
    setInventory(null)
    setVariantId('')
    setCounted('')
    setInventoryError('')
  }, [activeShopId])

  useEffect(() => {
    setPage(1)
  }, [query, activeShopId])

  useEffect(() => {
    if (!activeShopId) {
      setProducts([])
      setProductsError(shopsLoading ? '' : 'No shop is available for this account.')
      setProductsLoading(shopsLoading)
      return
    }
    const controller = new AbortController()
    const timer = window.setTimeout(() => {
      setProductsLoading(true)
      setProductsError('')
      void searchProducts(activeShopId, query, page, controller.signal)
        .then((result) => {
          if (controller.signal.aborted) return

          setProducts(result.products)
          setTotal(result.total)
          setTotalPages(Math.max(result.totalPages, 1))
        })
        .catch((error: unknown) => {
          if (controller.signal.aborted) return
          setProducts([])
          setTotal(0)
          setTotalPages(1)
          setProductsError(errorMessage(error))
        })
        .finally(() => {
          if (!controller.signal.aborted) setProductsLoading(false)
        })
    }, 250)
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [activeShopId, page, query, shopsLoading])

  useEffect(() => {
    if (!activeShopId || !presetProductId) return
    const controller = new AbortController()
    void getProduct(activeShopId, presetProductId, controller.signal)
      .then((product) => {
        if (controller.signal.aborted) return

        setSelectedProduct(product)
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          setSelectedProduct(null)
          setInventoryError(errorMessage(error))
        }
      })
    return () => controller.abort()
  }, [activeShopId, presetProductId])

  useEffect(() => {
    setInventory(null)
    setVariantId('')
    setCounted('')
    setInventoryError('')
    setSaveError('')
    if (!activeShopId || !selectedProduct) {
      setInventoryLoading(false)
      return
    }
    const controller = new AbortController()
    setInventoryLoading(true)
    void getInventoryByProduct(activeShopId, selectedProduct._id, controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return
        setInventory(result)
        const firstActiveVariant = selectedProduct.variants.find((variant) => variant.status === 'active')
        setVariantId(result.product.hasVariants ? firstActiveVariant?._id ?? '' : '')
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return
        setInventory(null)
        setInventoryError(errorMessage(error))
      })
      .finally(() => {
        if (!controller.signal.aborted) setInventoryLoading(false)
      })
    return () => controller.abort()
  }, [activeShopId, selectedProduct])

  const activeVariants = useMemo(
    () => selectedProduct?.variants.filter((variant) => variant.status === 'active') ?? [],
    [selectedProduct],
  )
  const selectedInventory = inventory?.inventory.find((row) =>
    inventory.product.hasVariants ? row.variantId === variantId : row.variantId === null,
  )
  const parsedQty = parseQty(counted)

  const countedQty =
    parsedQty !== null && Number.isSafeInteger(parsedQty)
      ? parsedQty
      : null
  const expectedQty = selectedInventory?.quantityOnHand
  const variance = expectedQty === undefined || countedQty === null ? null : countedQty - expectedQty

  async function saveCount() {
    if (!canAdjustInventory || saving) return
    if (!activeShopId || !selectedProduct || !inventory || !selectedInventory || countedQty === null) return
    if (inventory.product.hasVariants && !variantId) {
      setSaveError('Choose an active variant before saving this count.')
      return
    }
    if (variance === null) return
    setSaving(true)
    setSaveError('')
    let stockWasAdjusted = false
    try {
      if (variance !== 0) {
        await adjustStock(activeShopId, {
          productId: selectedProduct._id,
          variantId: inventory.product.hasVariants ? variantId : null,
          type: variance > 0 ? 'adjustment_in' : 'adjustment_out',
          quantity: Math.abs(variance),
          note: reason.trim() || `Stock count correction: counted ${countedQty}`,
        })
        stockWasAdjusted = true
      }
      const refreshed = await getInventoryByProduct(activeShopId, selectedProduct._id)
      setInventory(refreshed)
      setCounted('')
      setReason('')
      success(variance === 0 ? 'Count matches current stock' : 'Stock count saved and inventory refreshed')
    } catch (error) {
      const message = errorMessage(error)
      if (stockWasAdjusted) {
        setInventory(null)
        setInventoryError('Stock was updated, but its latest quantity could not be loaded. Refresh inventory before counting again.')
      }
      setSaveError(message)
      demoError(message)
    } finally {
      setSaving(false)
    }
  }

  if (!shopsLoading && activeShopId && !canAdjustInventory) {
    return (
      <>
        <PageHeader title="Stock count" />
        <EmptyState
          title="Stock adjustments are restricted"
          body="Your role cannot adjust stock. Ask a shop owner, admin, or manager for access."
        />
      </>
    )
  }

  return (
    <>
      <PageHeader title="Stock count" description="Compare the physical count with the latest on-hand quantity from your shop inventory." />
      <div className="grid gap-4 lg:grid-cols-[0.9fr_1.1fr]">
        <Card>
          <CardHeader><CardTitle>Products</CardTitle></CardHeader>
          <CardContent className="grid gap-3">
            <label className="sr-only" htmlFor="count-search">Search products</label>
            <Input
              id="count-search"
              placeholder="Search by name, SKU, or barcode"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
            {productsError ? <p role="alert" className="text-sm text-destructive">{productsError}</p> : null}
            {productsLoading ? <p role="status" className="text-sm text-muted-foreground">Loading products…</p> : null}
            {!productsLoading && !productsError && products.length === 0 ? (
              <EmptyState title="No products found" body={query ? 'Try another product name, SKU, or barcode.' : 'There are no active products in this shop.'} />
            ) : null}
            <ul className="grid max-h-[28rem] gap-2 overflow-y-auto">
              {products.map((product) => (
                <li key={product._id}>
                  <button
                    type="button"
                    onClick={() => setSelectedProduct(product)}
                    disabled={saving}
                    className={`flex w-full items-center justify-between gap-2 rounded-md border px-3 py-2 text-left text-sm ${product._id === selectedProduct?._id ? 'border-primary bg-primary/10 font-medium' : 'border-border hover:bg-accent'}`}
                  >
                    <span>{product.name}<span className="ml-2 text-xs text-muted-foreground">{product.sku}</span></span>
                    {product.hasVariants ? <span className="text-xs text-muted-foreground">Variants</span> : null}
                  </button>
                </li>
              ))}
            </ul>
            {total > 0 ? (
              <div className="flex items-center justify-between gap-2 text-sm">
                <span className="text-muted-foreground">{total} products · page {page} of {totalPages}</span>
                <div className="flex gap-2">
                  <Button type="button" variant="outline" size="sm" disabled={page <= 1 || productsLoading} onClick={() => setPage((current) => current - 1)}>Previous</Button>
                  <Button type="button" variant="outline" size="sm" disabled={page >= totalPages || productsLoading} onClick={() => setPage((current) => current + 1)}>Next</Button>
                </div>
              </div>
            ) : null}
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>{selectedProduct?.name ?? 'Count'}</CardTitle></CardHeader>
          <CardContent className="grid gap-3">
            {!selectedProduct ? <p className="text-sm text-muted-foreground">Select a product to load its current inventory.</p> : null}
            {selectedProduct?.hasVariants ? (
              <SelectField
                id="count-variant"
                label="Variant"
                value={variantId}
                onValueChange={(value) => {
                  setVariantId(value)
                  setCounted('')
                  setReason('')
                  setSaveError('')
                }}
                disabled={saving || inventoryLoading || activeVariants.length === 0}
                options={activeVariants.map((variant) => ({ value: variant._id, label: `${variant.name} · ${variant.sku}` }))}
                placeholder="Select a variant"
              />
            ) : null}
            {inventoryLoading ? <p role="status" className="text-sm text-muted-foreground">Loading current stock…</p> : null}
            {inventoryError ? <p role="alert" className="text-sm text-destructive">{inventoryError}</p> : null}
            {selectedProduct && inventory && !inventoryLoading && !inventoryError ? (
              <>
                <p className="text-sm">
                  Expected on hand:{' '}
                  {selectedInventory
                    ? `${selectedInventory.quantityOnHand} ${inventory.product.unit ?? selectedProduct.unit ?? ''}`.trim()
                    : 'No inventory record for this product or variant'}
                </p>
                {!selectedInventory ? <p role="status" className="text-sm text-muted-foreground">Stock is unavailable until an inventory record exists. No zero quantity is assumed.</p> : null}
                <TextField
                  id="counted"
                  label="Counted quantity"
                  inputMode="numeric"
                  value={counted}
                  disabled={saving}
                  onChange={(event) => setCounted(event.target.value)}
                />
                <p className="text-sm">Variance: {variance === null ? '—' : variance === 0 ? 'No difference' : variance > 0 ? `Excess ${variance}` : `Shortage ${Math.abs(variance)}`}</p>
                <TextField id="count-reason" label="Reason (optional)" value={reason} onChange={(event) => setReason(event.target.value)} />
                {saveError ? <p role="alert" className="text-sm text-destructive">{saveError}</p> : null}
                <Button type="button" className="w-fit" onClick={() => void saveCount()} disabled={!selectedInventory || countedQty === null || saving || inventoryLoading || (inventory.product.hasVariants && !variantId)}>
                  {saving ? 'Saving…' : 'Save count'}
                </Button>
              </>
            ) : null}
            {selectedProduct && inventory && inventory.product.hasVariants && activeVariants.length === 0 ? (
              <p className="text-sm text-muted-foreground">This product has no active variants to count.</p>
            ) : null}
          </CardContent>
        </Card>
      </div>
    </>
  )
}
