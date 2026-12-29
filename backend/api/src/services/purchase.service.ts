import crypto from 'node:crypto';
import mongoose from 'mongoose';
import { Purchase, type IPurchase, type TaxMode } from '../models/purchase.model.js';
import { PurchaseReceipt, type IPurchaseReceipt } from '../models/purchase-receipt.model.js';
import { Product } from '../models/product.model.js';
import { Supplier } from '../models/supplier.model.js';
import { Inventory } from '../models/inventory.model.js';
import { StockMovement } from '../models/stock-movement.model.js';
import type {
  CreatePurchaseInput,
  UpdatePurchaseInput,
  ListPurchasesQuery,
  PayPurchaseInput,
  PurchaseItemInput,
  ReceivePurchaseInput,
} from '../validators/purchase.validator.js';
import { resolveDateRangeFilter } from '../utils/date-range.js';

export { resolveDateRangeFilter as buildPurchaseDateFilter };

/**
 * Custom error factory for domain errors.
 */
function createDomainError(message: string, code: string): Error & { code: string } {
  const err = new Error(message);
  (err as NodeJS.ErrnoException).code = code;
  return err as Error & { code: string };
}

export interface ListPurchasesResult {
  purchases: IPurchase[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export interface LineItemCalculation {
  lineSubtotalPaise: number;
  lineNetPaise: number;
  lineTaxPaise: number;
  lineTotalPaise: number;
}

export interface PurchaseTotalsResult {
  subtotalPaise: number;
  totalDiscountPaise: number;
  totalTaxPaise: number;
  grandTotalPaise: number;
  lineCalculations: LineItemCalculation[];
}

/**
 * Pure monetary calculation function for purchase line items.
 * Applies standard commercial round-half-up rounding to integer paise.
 * In 'inclusive' mode, extracts embedded tax without double-counting.
 */
export function computePurchaseTotals(
  items: Array<{
    orderedQuantity: number;
    unitCostPaise: number;
    taxRatePct?: number;
    discountPaise?: number;
  }>,
  taxMode: TaxMode = 'exclusive'
): PurchaseTotalsResult {
  let subtotalPaise = 0;
  let totalDiscountPaise = 0;
  let totalTaxPaise = 0;
  let grandTotalPaise = 0;
  const lineCalculations: LineItemCalculation[] = [];

  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    const qty = Math.floor(item.orderedQuantity);
    const unitCost = Math.floor(item.unitCostPaise);
    const discount = Math.floor(item.discountPaise ?? 0);
    const taxRate = item.taxRatePct ?? 0;

    if (!Number.isSafeInteger(qty) || qty <= 0) {
      throw createDomainError(`Invalid quantity at item ${i + 1}`, 'INVALID_QUANTITY');
    }
    if (!Number.isSafeInteger(unitCost) || unitCost < 0) {
      throw createDomainError(`Invalid unit cost at item ${i + 1}`, 'INVALID_UNIT_COST');
    }
    if (!Number.isSafeInteger(discount) || discount < 0) {
      throw createDomainError(`Invalid discount at item ${i + 1}`, 'INVALID_DISCOUNT');
    }

    const lineSubtotal = qty * unitCost;
    if (discount > lineSubtotal) {
      throw createDomainError(
        `Discount cannot exceed line subtotal for item ${i + 1}`,
        'DISCOUNT_EXCEEDS_LINE_AMOUNT'
      );
    }

    const lineNet = lineSubtotal - discount;
    let lineTax = 0;
    let lineTotal = lineNet;

    if (taxRate > 0) {
      if (taxMode === 'exclusive') {
        lineTax = Math.round((lineNet * taxRate) / 100);
        lineTotal = lineNet + lineTax;
      } else {
        // Tax-inclusive: extract embedded tax, total payable remains lineNet
        lineTax = Math.round((lineNet * taxRate) / (100 + taxRate));
        lineTotal = lineNet;
      }
    }

    subtotalPaise += lineSubtotal;
    totalDiscountPaise += discount;
    totalTaxPaise += lineTax;
    grandTotalPaise += lineTotal;

    lineCalculations.push({
      lineSubtotalPaise: lineSubtotal,
      lineNetPaise: lineNet,
      lineTaxPaise: lineTax,
      lineTotalPaise: lineTotal,
    });
  }

  return {
    subtotalPaise,
    totalDiscountPaise,
    totalTaxPaise,
    grandTotalPaise,
    lineCalculations,
  };
}

/**
 * Helper to validate supplier belongs to shop and is active.
 */
async function resolveSupplier(
  shopObjectId: mongoose.Types.ObjectId,
  supplierId?: string | null
): Promise<
  | { supplierObjectId: mongoose.Types.ObjectId; supplierName: string }
  | { supplierObjectId: null; supplierName: undefined }
> {
  if (!supplierId) {
    return { supplierObjectId: null, supplierName: undefined };
  }

  const supplierObjectId = new mongoose.Types.ObjectId(supplierId);
  const supplier = await Supplier.findOne({
    _id: supplierObjectId,
    shopId: shopObjectId,
  });

  if (!supplier) {
    throw createDomainError('Supplier not found in this shop', 'SUPPLIER_NOT_FOUND');
  }

  if (supplier.status === 'inactive') {
    throw createDomainError(
      'Cannot select an inactive supplier for a purchase',
      'SUPPLIER_INACTIVE'
    );
  }

  return { supplierObjectId, supplierName: supplier.name };
}

/**
 * Helper to validate products and variants belong to shop, are active,
 * snapshot product/variant/SKU, and calculate all monetary totals.
 */
async function resolvePurchaseItems(
  shopObjectId: mongoose.Types.ObjectId,
  items: PurchaseItemInput[],
  taxMode: TaxMode
) {
  const totals = computePurchaseTotals(items, taxMode);
  const resolvedItems = [];

  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    const productObjectId = new mongoose.Types.ObjectId(item.productId);

    const product = await Product.findOne({
      _id: productObjectId,
      shopId: shopObjectId,
    });

    if (!product) {
      throw createDomainError('Product not found in this shop', 'PRODUCT_NOT_FOUND');
    }

    if (product.status === 'archived') {
      throw createDomainError(
        `Cannot add archived product "${product.name}" to purchase`,
        'PRODUCT_ARCHIVED'
      );
    }

    let targetVariantId: mongoose.Types.ObjectId | null = null;
    let variantName: string | undefined;
    let resolvedSku = product.sku;

    if (product.hasVariants) {
      if (!item.variantId) {
        throw createDomainError(
          `variantId is required for product "${product.name}" with variants`,
          'INVALID_VARIANT'
        );
      }
      const variantObjectId = new mongoose.Types.ObjectId(item.variantId);
      const matched = product.variants.id(variantObjectId);
      if (!matched) {
        throw createDomainError('Variant not found on product', 'VARIANT_NOT_FOUND');
      }
      targetVariantId = variantObjectId;
      variantName = matched.name;
      resolvedSku = matched.sku;
    } else {
      if (item.variantId) {
        throw createDomainError(
          `variantId cannot be provided for product "${product.name}" without variants`,
          'INVALID_VARIANT'
        );
      }
    }

    const calc = totals.lineCalculations[i];
    resolvedItems.push({
      productId: productObjectId,
      variantId: targetVariantId,
      productName: product.name,
      variantName,
      sku: resolvedSku,
      orderedQuantity: item.orderedQuantity,
      receivedQuantity: 0,
      unitCostPaise: item.unitCostPaise,
      taxRatePct: item.taxRatePct ?? 0,
      discountPaise: item.discountPaise ?? 0,
      lineSubtotalPaise: calc.lineSubtotalPaise,
      lineTaxPaise: calc.lineTaxPaise,
      lineTotalPaise: calc.lineTotalPaise,
    });
  }

  return { resolvedItems, totals };
}

/**
 * 1. Create a purchase draft.
 */
export async function createPurchase(
  shopId: string,
  userId: string,
  input: CreatePurchaseInput
): Promise<IPurchase> {
  const shopObjectId = new mongoose.Types.ObjectId(shopId);
  const userObjectId = new mongoose.Types.ObjectId(userId);

  const { supplierObjectId, supplierName } = await resolveSupplier(
    shopObjectId,
    input.supplierId
  );

  const taxMode: TaxMode = input.taxMode || 'exclusive';
  const { resolvedItems, totals } = await resolvePurchaseItems(
    shopObjectId,
    input.items || [],
    taxMode
  );

  const purchase = await Purchase.create({
    shopId: shopObjectId,
    supplierId: supplierObjectId,
    supplierName,
    invoiceNumber: input.invoiceNumber?.trim() || undefined,
    purchaseDate: input.purchaseDate ? new Date(input.purchaseDate) : new Date(),
    taxMode,
    status: 'draft',
    items: resolvedItems,
    payment: {
      status: 'unpaid',
      paidAmountPaise: 0,
    },
    attachments: [],
    subtotalPaise: totals.subtotalPaise,
    totalDiscountPaise: totals.totalDiscountPaise,
    totalTaxPaise: totals.totalTaxPaise,
    grandTotalPaise: totals.grandTotalPaise,
    notes: input.notes?.trim() || undefined,
    createdBy: userObjectId,
    updatedBy: userObjectId,
  });

  return (await Purchase.findById(purchase._id)
    .populate('supplierId', 'name')
    .populate('createdBy', 'fullName')
    .populate('updatedBy', 'fullName'))!;
}

/**
 * 2. List purchases for a shop with filtering and pagination.
 */
export async function listPurchases(
  shopId: string,
  query?: ListPurchasesQuery,
  timeZone?: string
): Promise<ListPurchasesResult> {
  const shopObjectId = new mongoose.Types.ObjectId(shopId);
  const page = Math.max(1, query?.page ?? 1);
  const limit = Math.min(100, Math.max(1, query?.limit ?? 50));
  const skip = (page - 1) * limit;

  const filter: Record<string, any> = {
    shopId: shopObjectId,
  };

  if (query?.status) {
    filter.status = query.status;
  }

  if (query?.supplierId) {
    filter.supplierId = new mongoose.Types.ObjectId(query.supplierId);
  }

  if (query?.from || query?.to) {
    // Date-only bounds resolve in the authorized shop's timezone (Asia/Kolkata
    // fallback); explicit timestamps stay exact instants. Throws
    // InvalidDateRangeError (INVALID_DATE_RANGE) for empty/reversed intervals.
    filter.purchaseDate = resolveDateRangeFilter(query.from, query.to, timeZone);
  }

  const [purchases, total] = await Promise.all([
    Purchase.find(filter)
      .sort({ purchaseDate: -1, createdAt: -1, _id: -1 })
      .skip(skip)
      .limit(limit)
      .populate('supplierId', 'name')
      .populate('createdBy', 'fullName')
      .populate('updatedBy', 'fullName'),
    Purchase.countDocuments(filter),
  ]);

  return {
    purchases,
    total,
    page,
    limit,
    totalPages: Math.ceil(total / limit) || 1,
  };
}

/**
 * 3. Get purchase details by ID within a shop.
 */
export async function getPurchase(
  shopId: string,
  purchaseId: string
): Promise<IPurchase> {
  const shopObjectId = new mongoose.Types.ObjectId(shopId);
  const purchaseObjectId = new mongoose.Types.ObjectId(purchaseId);

  const purchase = await Purchase.findOne({
    _id: purchaseObjectId,
    shopId: shopObjectId,
  })
    .populate('supplierId', 'name phone email gstNumber')
    .populate('createdBy', 'fullName')
    .populate('updatedBy', 'fullName')
    .populate('payment.recordedBy', 'fullName');

  if (!purchase) {
    throw createDomainError('Purchase not found in this shop', 'PURCHASE_NOT_FOUND');
  }

  return purchase;
}

/**
 * 4. Update a draft purchase.
 */
export async function updatePurchase(
  shopId: string,
  purchaseId: string,
  userId: string,
  input: UpdatePurchaseInput
): Promise<IPurchase> {
  const shopObjectId = new mongoose.Types.ObjectId(shopId);
  const purchaseObjectId = new mongoose.Types.ObjectId(purchaseId);
  const userObjectId = new mongoose.Types.ObjectId(userId);

  const purchase = await Purchase.findOne({
    _id: purchaseObjectId,
    shopId: shopObjectId,
  });

  if (!purchase) {
    throw createDomainError('Purchase not found in this shop', 'PURCHASE_NOT_FOUND');
  }

  if (purchase.status !== 'draft') {
    throw createDomainError('Only draft purchases can be edited', 'PURCHASE_CANNOT_BE_EDITED');
  }

  // F-01: In-memory guard: Reject update if payment has already been recorded
  if (purchase.payment.status === 'paid') {
    throw createDomainError(
      'Cannot edit a purchase for which payment has already been recorded',
      'PURCHASE_CANNOT_BE_EDITED'
    );
  }

  const updateSet: Record<string, any> = {
    updatedBy: userObjectId,
  };
  const updateUnset: Record<string, ''> = {};

  if (input.supplierId !== undefined) {
    const { supplierObjectId, supplierName } = await resolveSupplier(
      shopObjectId,
      input.supplierId
    );
    updateSet.supplierId = supplierObjectId;
    if (supplierObjectId === null) {
      updateUnset.supplierName = '';
    } else {
      updateSet.supplierName = supplierName;
    }
  }

  if (input.invoiceNumber !== undefined) {
    if (input.invoiceNumber === null) updateUnset.invoiceNumber = '';
    else updateSet.invoiceNumber = input.invoiceNumber.trim();
  }

  if (input.purchaseDate !== undefined) {
    updateSet.purchaseDate = new Date(input.purchaseDate);
  }

  if (input.notes !== undefined) {
    if (input.notes === null) updateUnset.notes = '';
    else updateSet.notes = input.notes.trim();
  }

  const effectiveTaxMode = input.taxMode || purchase.taxMode;
  updateSet.taxMode = effectiveTaxMode;

  if (input.items !== undefined) {
    const { resolvedItems, totals } = await resolvePurchaseItems(
      shopObjectId,
      input.items,
      effectiveTaxMode
    );
    updateSet.items = resolvedItems;
    updateSet.subtotalPaise = totals.subtotalPaise;
    updateSet.totalDiscountPaise = totals.totalDiscountPaise;
    updateSet.totalTaxPaise = totals.totalTaxPaise;
    updateSet.grandTotalPaise = totals.grandTotalPaise;
  } else if (input.taxMode !== undefined && purchase.items.length > 0) {
    // Re-compute totals with existing items under new taxMode
    const rawItems: PurchaseItemInput[] = purchase.items.map((i) => ({
      productId: i.productId.toHexString(),
      variantId: i.variantId ? i.variantId.toHexString() : null,
      orderedQuantity: i.orderedQuantity,
      unitCostPaise: i.unitCostPaise,
      taxRatePct: i.taxRatePct,
      discountPaise: i.discountPaise,
    }));
    const totals = computePurchaseTotals(rawItems, effectiveTaxMode);
    const updatedItems = purchase.items.map((item, idx) => {
      const plain = (item as any).toObject ? (item as any).toObject() : { ...item };
      plain.lineSubtotalPaise = totals.lineCalculations[idx].lineSubtotalPaise;
      plain.lineTaxPaise = totals.lineCalculations[idx].lineTaxPaise;
      plain.lineTotalPaise = totals.lineCalculations[idx].lineTotalPaise;
      return plain;
    });
    updateSet.items = updatedItems;
    updateSet.subtotalPaise = totals.subtotalPaise;
    updateSet.totalDiscountPaise = totals.totalDiscountPaise;
    updateSet.totalTaxPaise = totals.totalTaxPaise;
    updateSet.grandTotalPaise = totals.grandTotalPaise;
  }

  const update: Record<string, any> = { $set: updateSet };
  if (Object.keys(updateUnset).length > 0) update.$unset = updateUnset;

  // F-01: Atomic conditional update with database-level guards
  const updatedPurchase = await Purchase.findOneAndUpdate(
    {
      _id: purchaseObjectId,
      shopId: shopObjectId,
      status: 'draft',
      'payment.status': { $ne: 'paid' },
    },
    update,
    { returnDocument: 'after' }
  )
    .populate('supplierId', 'name')
    .populate('createdBy', 'fullName')
    .populate('updatedBy', 'fullName');

  if (!updatedPurchase) {
    const fresh = await Purchase.findOne({ _id: purchaseObjectId, shopId: shopObjectId });
    if (!fresh) {
      throw createDomainError('Purchase not found in this shop', 'PURCHASE_NOT_FOUND');
    }
    if (fresh.status !== 'draft') {
      throw createDomainError('Only draft purchases can be edited', 'PURCHASE_CANNOT_BE_EDITED');
    }
    if (fresh.payment.status === 'paid') {
      throw createDomainError(
        'Cannot edit a purchase for which payment has already been recorded',
        'PURCHASE_CANNOT_BE_EDITED'
      );
    }
    throw createDomainError(
      'Failed to update purchase due to concurrent modification',
      'CONCURRENT_MODIFICATION'
    );
  }

  return updatedPurchase as unknown as IPurchase;
}

/**
 * 5. Confirm a purchase draft (draft -> confirmed).
 * Re-validates that items exist and none are archived.
 * Does NOT increase inventory (inventory only increases upon stock receipt).
 */
export async function confirmPurchase(
  shopId: string,
  purchaseId: string,
  userId: string
): Promise<IPurchase> {
  const shopObjectId = new mongoose.Types.ObjectId(shopId);
  const purchaseObjectId = new mongoose.Types.ObjectId(purchaseId);
  const userObjectId = new mongoose.Types.ObjectId(userId);

  const purchase = await Purchase.findOne({
    _id: purchaseObjectId,
    shopId: shopObjectId,
  });

  if (!purchase) {
    throw createDomainError('Purchase not found in this shop', 'PURCHASE_NOT_FOUND');
  }

  if (purchase.status !== 'draft') {
    throw createDomainError('Only draft purchases can be confirmed', 'INVALID_STATUS_TRANSITION');
  }

  if (!purchase.items || purchase.items.length === 0) {
    throw createDomainError(
      'Purchase must have at least one line item to be confirmed',
      'PURCHASE_HAS_NO_ITEMS'
    );
  }

  // Re-verify products are not archived at confirmation time
  for (const item of purchase.items) {
    const product = await Product.findOne({
      _id: item.productId,
      shopId: shopObjectId,
    });
    if (!product) {
      throw createDomainError(
        `Product "${item.productName}" no longer exists in this shop`,
        'PRODUCT_NOT_FOUND'
      );
    }
    if (product.status === 'archived') {
      throw createDomainError(
        `Product "${item.productName}" is archived and cannot be confirmed`,
        'PRODUCT_ARCHIVED'
      );
    }
  }

  // F-04: Atomic conditional update for draft -> confirmed transition
  const confirmedPurchase = await Purchase.findOneAndUpdate(
    {
      _id: purchaseObjectId,
      shopId: shopObjectId,
      status: 'draft',
    },
    {
      $set: {
        status: 'confirmed',
        updatedBy: userObjectId,
      },
    },
    { returnDocument: 'after' }
  )
    .populate('supplierId', 'name')
    .populate('createdBy', 'fullName')
    .populate('updatedBy', 'fullName');

  if (!confirmedPurchase) {
    const fresh = await Purchase.findOne({ _id: purchaseObjectId, shopId: shopObjectId });
    if (!fresh) {
      throw createDomainError('Purchase not found in this shop', 'PURCHASE_NOT_FOUND');
    }
    if (fresh.status === 'confirmed') {
      throw createDomainError('Purchase is already confirmed', 'INVALID_STATUS_TRANSITION');
    }
    if (fresh.status === 'cancelled') {
      throw createDomainError('Cannot confirm a cancelled purchase', 'PURCHASE_CANCELLED');
    }
    throw createDomainError('Only draft purchases can be confirmed', 'INVALID_STATUS_TRANSITION');
  }

  return confirmedPurchase as unknown as IPurchase;
}

/**
 * 6. Cancel a purchase (draft -> cancelled, confirmed -> cancelled).
 * Partially received or fully received purchases cannot be cancelled.
 * Managers can only cancel draft purchases that they personally created.
 */
export async function cancelPurchase(
  shopId: string,
  purchaseId: string,
  userId: string,
  userRole: string
): Promise<IPurchase> {
  const shopObjectId = new mongoose.Types.ObjectId(shopId);
  const purchaseObjectId = new mongoose.Types.ObjectId(purchaseId);
  const userObjectId = new mongoose.Types.ObjectId(userId);

  const purchase = await Purchase.findOne({
    _id: purchaseObjectId,
    shopId: shopObjectId,
  });

  if (!purchase) {
    throw createDomainError('Purchase not found in this shop', 'PURCHASE_NOT_FOUND');
  }

  if (purchase.status === 'cancelled') {
    throw createDomainError('Purchase is already cancelled', 'PURCHASE_ALREADY_CANCELLED');
  }

  if (purchase.status === 'received') {
    throw createDomainError('Fully received purchases cannot be cancelled', 'PURCHASE_ALREADY_RECEIVED');
  }

  if (purchase.status === 'partially_received') {
    throw createDomainError(
      'Partially received purchases cannot be cancelled in Phase 4',
      'CANNOT_CANCEL_AFTER_RECEIVE'
    );
  }

  // F-02: Prevent cancelling purchases with recorded payments
  if (purchase.payment.status === 'paid') {
    throw createDomainError(
      'Cannot cancel a purchase for which payment has already been recorded',
      'CANNOT_CANCEL_PAID_PURCHASE'
    );
  }

  // Manager Draft-Cancel Ownership Rule
  if (userRole === 'manager') {
    if (purchase.status !== 'draft') {
      throw createDomainError('Managers can only cancel draft purchases', 'INSUFFICIENT_PERMISSIONS');
    }
    if (!purchase.createdBy.equals(userObjectId)) {
      throw createDomainError(
        'Managers can only cancel purchases they created',
        'INSUFFICIENT_PERMISSIONS'
      );
    }
  }

  // F-02 & F-04: Atomic conditional update for cancellation
  const statusFilter: any = userRole === 'manager' ? 'draft' : { $in: ['draft', 'confirmed'] };
  const cancelledPurchase = await Purchase.findOneAndUpdate(
    {
      _id: purchaseObjectId,
      shopId: shopObjectId,
      status: statusFilter,
      'payment.status': { $ne: 'paid' },
    },
    {
      $set: {
        status: 'cancelled',
        updatedBy: userObjectId,
      },
    },
    { returnDocument: 'after' }
  )
    .populate('supplierId', 'name')
    .populate('createdBy', 'fullName')
    .populate('updatedBy', 'fullName');

  if (!cancelledPurchase) {
    const fresh = await Purchase.findOne({ _id: purchaseObjectId, shopId: shopObjectId });
    if (!fresh) {
      throw createDomainError('Purchase not found in this shop', 'PURCHASE_NOT_FOUND');
    }
    if (fresh.status === 'cancelled') {
      throw createDomainError('Purchase is already cancelled', 'PURCHASE_ALREADY_CANCELLED');
    }
    if (fresh.payment.status === 'paid') {
      throw createDomainError(
        'Cannot cancel a purchase for which payment has already been recorded',
        'CANNOT_CANCEL_PAID_PURCHASE'
      );
    }
    if (fresh.status === 'received') {
      throw createDomainError('Fully received purchases cannot be cancelled', 'PURCHASE_ALREADY_RECEIVED');
    }
    if (fresh.status === 'partially_received') {
      throw createDomainError(
        'Partially received purchases cannot be cancelled in Phase 4',
        'CANNOT_CANCEL_AFTER_RECEIVE'
      );
    }
    if (userRole === 'manager' && fresh.status !== 'draft') {
      throw createDomainError('Managers can only cancel draft purchases', 'INSUFFICIENT_PERMISSIONS');
    }
    throw createDomainError(
      'Failed to cancel purchase due to concurrent modification',
      'CONCURRENT_MODIFICATION'
    );
  }

  return cancelledPurchase as unknown as IPurchase;
}

/**
 * 7. Record full payment for a purchase.
 * Atomic conditional update protects against duplicate payment recordings.
 */
export async function recordPayment(
  shopId: string,
  purchaseId: string,
  userId: string,
  input: PayPurchaseInput
): Promise<IPurchase> {
  const shopObjectId = new mongoose.Types.ObjectId(shopId);
  const purchaseObjectId = new mongoose.Types.ObjectId(purchaseId);
  const userObjectId = new mongoose.Types.ObjectId(userId);

  const purchase = await Purchase.findOne({
    _id: purchaseObjectId,
    shopId: shopObjectId,
  });

  if (!purchase) {
    throw createDomainError('Purchase not found in this shop', 'PURCHASE_NOT_FOUND');
  }

  if (purchase.status === 'cancelled') {
    throw createDomainError('Cannot record payment for a cancelled purchase', 'PURCHASE_CANCELLED');
  }

  if (purchase.payment.status === 'paid') {
    throw createDomainError(
      'Payment has already been recorded for this purchase',
      'PAYMENT_ALREADY_RECORDED'
    );
  }

  // F-03: Validate purchase has items and grand total > 0
  if (!purchase.items || purchase.items.length === 0) {
    throw createDomainError(
      'Cannot record payment for a purchase with no line items',
      'PURCHASE_HAS_NO_ITEMS'
    );
  }

  if (purchase.grandTotalPaise <= 0) {
    throw createDomainError(
      'Cannot record payment for a purchase with zero or negative total amount',
      'INVALID_PAYMENT_AMOUNT'
    );
  }

  const paymentDate = input.paymentDate ? new Date(input.paymentDate) : new Date();

  // Concurrency-safe atomic conditional update
  // OCC guard: grandTotalPaise must equal previously read grandTotalPaise
  const updatedPurchase = await Purchase.findOneAndUpdate(
    {
      _id: purchaseObjectId,
      shopId: shopObjectId,
      'payment.status': { $ne: 'paid' },
      status: { $ne: 'cancelled' },
      items: { $exists: true, $not: { $size: 0 } },
      grandTotalPaise: purchase.grandTotalPaise,
    },
    {
      $set: {
        'payment.status': 'paid',
        'payment.method': input.method,
        'payment.paidAmountPaise': purchase.grandTotalPaise,
        'payment.paymentDate': paymentDate,
        'payment.paymentReference': input.paymentReference?.trim() || undefined,
        'payment.recordedBy': userObjectId,
        'payment.recordedAt': new Date(),
        updatedBy: userObjectId,
      },
    },
    { returnDocument: 'after' }
  )
    .populate('supplierId', 'name')
    .populate('createdBy', 'fullName')
    .populate('updatedBy', 'fullName');

  if (!updatedPurchase) {
    const fresh = await Purchase.findOne({ _id: purchaseObjectId, shopId: shopObjectId });
    if (!fresh) {
      throw createDomainError('Purchase not found in this shop', 'PURCHASE_NOT_FOUND');
    }
    if (fresh.payment.status === 'paid') {
      throw createDomainError(
        'Payment has already been recorded for this purchase',
        'PAYMENT_ALREADY_RECORDED'
      );
    }
    if (fresh.status === 'cancelled') {
      throw createDomainError('Cannot record payment for a cancelled purchase', 'PURCHASE_CANCELLED');
    }
    if (!fresh.items || fresh.items.length === 0) {
      throw createDomainError(
        'Cannot record payment for a purchase with no line items',
        'PURCHASE_HAS_NO_ITEMS'
      );
    }
    if (fresh.grandTotalPaise <= 0) {
      throw createDomainError(
        'Cannot record payment for a purchase with zero or negative total amount',
        'INVALID_PAYMENT_AMOUNT'
      );
    }
    if (fresh.grandTotalPaise !== purchase.grandTotalPaise) {
      throw createDomainError(
        'The purchase total was modified concurrently. Please review the updated total and retry.',
        'CONCURRENT_MODIFICATION'
      );
    }
    throw createDomainError(
      'Failed to record payment due to concurrent modification',
      'CONCURRENT_MODIFICATION'
    );
  }

  return updatedPurchase as unknown as IPurchase;
}

export interface ReceivePurchaseResult {
  receipt: IPurchaseReceipt;
  purchase: IPurchase;
  isIdempotentReplay: boolean;
}

/**
 * Computes canonical payload hash for idempotency verification.
 * Deterministically sorts items by purchaseItemId.
 *
 * NOTE ON RECEIVING NOTES:
 * Receiving notes are intentionally excluded from the canonical idempotency payload hash.
 * The idempotency guarantee strictly protects the state-mutating payload (the specific
 * purchaseId and the set of purchase line items with their received quantities).
 *
 * Behavior:
 * - A retry request with the same idempotency key and identical purchase items/quantities
 *   returns the original receipt (isIdempotentReplay: true).
 * - New or modified notes provided in a retry request do NOT overwrite previously saved notes
 *   on the original receipt, and do NOT trigger a payload mismatch conflict.
 */
export function computeReceivePayloadHash(
  purchaseId: string,
  items: Array<{ purchaseItemId: string; quantity: number }>
): string {
  const sortedItems = [...items].sort((a, b) =>
    a.purchaseItemId.localeCompare(b.purchaseItemId)
  );
  const normalized = JSON.stringify({
    purchaseId,
    items: sortedItems.map((it) => ({
      purchaseItemId: it.purchaseItemId,
      quantity: it.quantity,
    })),
  });
  return crypto.createHash('sha256').update(normalized).digest('hex');
}

/**
 * 8. Receive stock for a confirmed purchase.
 * Atomically validates items, increments inventoryOnHand, creates StockMovements,
 * records PurchaseReceipt with idempotency protection, and updates purchase receiving status.
 *
 * Note on idempotency and notes:
 * Receiving notes are excluded from the canonical idempotency payload hash.
 * A retry with the same key and identical items/quantities returns the original receipt.
 * New notes do not overwrite previously saved notes on the receipt.
 */
export async function receivePurchase(
  shopId: string,
  purchaseId: string,
  userId: string,
  input: ReceivePurchaseInput
): Promise<ReceivePurchaseResult> {
  const shopObjectId = new mongoose.Types.ObjectId(shopId);
  const purchaseObjectId = new mongoose.Types.ObjectId(purchaseId);
  const userObjectId = new mongoose.Types.ObjectId(userId);

  const payloadHash = computeReceivePayloadHash(purchaseId, input.items);

  // 1. Fast-path Idempotency Check
  const existingReceipt = await PurchaseReceipt.findOne({
    shopId: shopObjectId,
    idempotencyKey: input.idempotencyKey,
  }).populate('receivedBy', 'fullName');

  if (existingReceipt) {
    const isMatchingShop = existingReceipt.shopId.equals(shopObjectId);
    const isMatchingKey = existingReceipt.idempotencyKey === input.idempotencyKey;
    const isMatchingPurchase = existingReceipt.purchaseId.equals(purchaseObjectId);
    const isMatchingHash = existingReceipt.payloadHash === payloadHash;

    if (!isMatchingShop || !isMatchingKey || !isMatchingPurchase || !isMatchingHash) {
      throw createDomainError(
        'Idempotency key was reused with differing payload',
        'IDEMPOTENCY_KEY_REUSE_PAYLOAD_MISMATCH'
      );
    }
    const currentPurchase = await Purchase.findOne({
      _id: purchaseObjectId,
      shopId: shopObjectId,
    })
      .populate('supplierId', 'name')
      .populate('createdBy', 'fullName')
      .populate('updatedBy', 'fullName');

    if (!currentPurchase) {
      throw createDomainError('Purchase not found in this shop', 'PURCHASE_NOT_FOUND');
    }

    return {
      receipt: existingReceipt,
      purchase: currentPurchase,
      isIdempotentReplay: true,
    };
  }

  // 2. Transactional execution
  const session = await mongoose.startSession();
  try {
    let result: ReceivePurchaseResult | undefined;

    await session.withTransaction(async () => {
      // Re-verify idempotency inside transaction
      const inTxReceipt = await PurchaseReceipt.findOne({
        shopId: shopObjectId,
        idempotencyKey: input.idempotencyKey,
      })
        .populate('receivedBy', 'fullName')
        .session(session);

      if (inTxReceipt) {
        const isMatchingShop = inTxReceipt.shopId.equals(shopObjectId);
        const isMatchingKey = inTxReceipt.idempotencyKey === input.idempotencyKey;
        const isMatchingPurchase = inTxReceipt.purchaseId.equals(purchaseObjectId);
        const isMatchingHash = inTxReceipt.payloadHash === payloadHash;

        if (!isMatchingShop || !isMatchingKey || !isMatchingPurchase || !isMatchingHash) {
          throw createDomainError(
            'Idempotency key was reused with differing payload',
            'IDEMPOTENCY_KEY_REUSE_PAYLOAD_MISMATCH'
          );
        }
        const p = await Purchase.findOne({
          _id: purchaseObjectId,
          shopId: shopObjectId,
        })
          .populate('supplierId', 'name')
          .populate('createdBy', 'fullName')
          .populate('updatedBy', 'fullName')
          .session(session);

        if (!p) {
          throw createDomainError('Purchase not found in this shop', 'PURCHASE_NOT_FOUND');
        }

        result = {
          receipt: inTxReceipt,
          purchase: p,
          isIdempotentReplay: true,
        };
        return;
      }

      // Fetch purchase inside transaction
      const purchase = await Purchase.findOne({
        _id: purchaseObjectId,
        shopId: shopObjectId,
      }).session(session);

      if (!purchase) {
        throw createDomainError('Purchase not found in this shop', 'PURCHASE_NOT_FOUND');
      }

      if (purchase.status === 'draft') {
        throw createDomainError(
          'Cannot receive stock for a draft purchase. Confirm the purchase first.',
          'PURCHASE_NOT_CONFIRMED'
        );
      }

      if (purchase.status === 'cancelled') {
        throw createDomainError(
          'Cannot receive stock for a cancelled purchase',
          'PURCHASE_CANCELLED'
        );
      }

      if (purchase.status === 'received') {
        throw createDomainError(
          'Purchase has already been fully received',
          'PURCHASE_ALREADY_RECEIVED'
        );
      }

      if (purchase.status !== 'confirmed' && purchase.status !== 'partially_received') {
        throw createDomainError(
          `Cannot receive stock for purchase with status "${purchase.status}"`,
          'INVALID_STATUS_TRANSITION'
        );
      }

      const receiptItemsToRecord = [];

      for (const reqItem of input.items) {
        const lineItem = purchase.items.id(reqItem.purchaseItemId);
        if (!lineItem) {
          throw createDomainError(
            `Purchase line item "${reqItem.purchaseItemId}" not found on this purchase`,
            'PURCHASE_ITEM_NOT_FOUND'
          );
        }

        const remaining = lineItem.orderedQuantity - lineItem.receivedQuantity;
        if (reqItem.quantity > remaining) {
          throw createDomainError(
            `Received quantity (${reqItem.quantity}) exceeds remaining quantity (${remaining}) for product "${lineItem.productName}"`,
            'RECEIVE_EXCEEDS_ORDER'
          );
        }

        // Verify Product and Variant in shop
        const product = await Product.findOne({
          _id: lineItem.productId,
          shopId: shopObjectId,
        }).session(session);

        if (!product) {
          throw createDomainError(
            `Product "${lineItem.productName}" not found in this shop`,
            'PRODUCT_NOT_FOUND'
          );
        }

        if (product.status === 'archived') {
          throw createDomainError(
            `Cannot receive stock for archived product "${product.name}"`,
            'PRODUCT_ARCHIVED'
          );
        }

        if (product.hasVariants) {
          if (!lineItem.variantId) {
            throw createDomainError(
              `variantId is required for product "${product.name}" with variants`,
              'INVALID_VARIANT'
            );
          }
          const variantExists = product.variants.some((v) => v._id.equals(lineItem.variantId!));
          if (!variantExists) {
            throw createDomainError(
              `Variant not found on product "${product.name}"`,
              'VARIANT_NOT_FOUND'
            );
          }
        }

        // Find Inventory
        const inv = await Inventory.findOne({
          shopId: shopObjectId,
          productId: lineItem.productId,
          variantId: lineItem.variantId,
        })
          .select('+quantityOnHand +reservedQuantity')
          .session(session);

        if (!inv) {
          throw createDomainError(
            `Inventory record not found for product "${lineItem.productName}"`,
            'INVENTORY_NOT_FOUND'
          );
        }

        const quantityBefore = inv.quantityOnHand;

        // Atomic optimistic increment of Inventory
        const updatedInv = await Inventory.findOneAndUpdate(
          {
            _id: inv._id,
            shopId: shopObjectId,
            quantityOnHand: quantityBefore,
          },
          {
            $inc: { quantityOnHand: reqItem.quantity },
            $set: { updatedBy: userObjectId },
          },
          {
            session,
            returnDocument: 'after',
            runValidators: true,
            select: '+quantityOnHand +reservedQuantity',
          }
        );

        if (!updatedInv) {
          throw createDomainError(
            'Stock was modified concurrently by another transaction. Please retry.',
            'CONCURRENT_MODIFICATION'
          );
        }

        // Create StockMovement audit record
        await StockMovement.create(
          [
            {
              shopId: shopObjectId,
              productId: lineItem.productId,
              variantId: lineItem.variantId,
              type: 'purchase',
              quantity: reqItem.quantity,
              quantityBefore,
              quantityAfter: updatedInv.quantityOnHand,
              reference: purchase.invoiceNumber || `PUR-${purchase._id}`,
              note: input.notes?.trim() || `Received against purchase ${purchase._id}`,
              performedBy: userObjectId,
            },
          ],
          { session }
        );

        // Increment line item received quantity
        lineItem.receivedQuantity += reqItem.quantity;

        receiptItemsToRecord.push({
          purchaseItemId: lineItem._id,
          productId: lineItem.productId,
          variantId: lineItem.variantId,
          productName: lineItem.productName,
          variantName: lineItem.variantName,
          sku: lineItem.sku,
          quantity: reqItem.quantity,
        });
      }

      // Update purchase status
      const isFullyReceived = purchase.items.every(
        (item) => item.receivedQuantity >= item.orderedQuantity
      );
      purchase.status = isFullyReceived ? 'received' : 'partially_received';
      purchase.updatedBy = userObjectId;

      await purchase.save({ session });

      // Create PurchaseReceipt inside the transaction
      const [receipt] = await PurchaseReceipt.create(
        [
          {
            shopId: shopObjectId,
            purchaseId: purchase._id,
            idempotencyKey: input.idempotencyKey,
            payloadHash,
            items: receiptItemsToRecord,
            notes: input.notes?.trim() || undefined,
            receivedBy: userObjectId,
            receivedAt: new Date(),
          },
        ],
        { session }
      );

      result = {
        receipt,
        purchase,
        isIdempotentReplay: false,
      };
    });

    if (!result) {
      throw new Error('Stock receiving transaction completed without result');
    }

    return result;
  } catch (error: any) {
    // 1. Defensive E11000 duplicate key race handling on idempotencyKey
    const isIdempotencyKeyDuplicate =
      (error.code === 11000 || error.code === 11001) &&
      (Boolean(error.keyPattern?.idempotencyKey) ||
        Boolean(error.keyValue?.idempotencyKey) ||
        (typeof error.message === 'string' &&
          (error.message.includes('idempotencyKey') ||
            error.message.includes('shopId_1_idempotencyKey_1'))));

    if (isIdempotencyKeyDuplicate) {
      const existing = await PurchaseReceipt.findOne({
        shopId: shopObjectId,
        idempotencyKey: input.idempotencyKey,
      }).populate('receivedBy', 'fullName');

      if (existing) {
        // Verify matching shop, key, purchase, and canonical payload hash
        const isMatchingShop = existing.shopId.equals(shopObjectId);
        const isMatchingKey = existing.idempotencyKey === input.idempotencyKey;
        const isMatchingPurchase = existing.purchaseId.equals(purchaseObjectId);
        const isMatchingHash = existing.payloadHash === payloadHash;

        if (isMatchingShop && isMatchingKey && isMatchingPurchase && isMatchingHash) {
          const p = await Purchase.findOne({
            _id: purchaseObjectId,
            shopId: shopObjectId,
          })
            .populate('supplierId', 'name')
            .populate('createdBy', 'fullName')
            .populate('updatedBy', 'fullName');

          if (!p) {
            throw createDomainError('Purchase not found in this shop', 'PURCHASE_NOT_FOUND');
          }

          return {
            receipt: existing,
            purchase: p,
            isIdempotentReplay: true,
          };
        }

        throw createDomainError(
          'Idempotency key was reused with differing payload',
          'IDEMPOTENCY_KEY_REUSE_PAYLOAD_MISMATCH'
        );
      }

      // If no matching committed receipt exists (e.g. concurrent race failed or aborted), preserve a conflict error
      throw createDomainError(
        'Operation encountered a concurrent transaction conflict on the idempotency key. Please retry.',
        'CONCURRENT_MODIFICATION'
      );
    }

    // 2. Transaction conflict / WriteConflict / OCC VersionError handling
    if (
      error.name === 'VersionError' ||
      error.code === 112 ||
      error.codeName === 'WriteConflict' ||
      error.hasErrorLabel?.('TransientTransactionError') ||
      (Array.isArray(error.errorLabels) && error.errorLabels.includes('TransientTransactionError'))
    ) {
      throw createDomainError(
        'Stock or purchase was modified concurrently by another transaction. Please retry.',
        'CONCURRENT_MODIFICATION'
      );
    }

    throw error;
  } finally {
    await session.endSession();
  }
}

/**
 * 9. List receipts for a purchase.
 */
export async function listPurchaseReceipts(
  shopId: string,
  purchaseId: string
): Promise<IPurchaseReceipt[]> {
  const shopObjectId = new mongoose.Types.ObjectId(shopId);
  const purchaseObjectId = new mongoose.Types.ObjectId(purchaseId);

  const purchase = await Purchase.findOne({
    _id: purchaseObjectId,
    shopId: shopObjectId,
  });

  if (!purchase) {
    throw createDomainError('Purchase not found in this shop', 'PURCHASE_NOT_FOUND');
  }

  return PurchaseReceipt.find({
    shopId: shopObjectId,
    purchaseId: purchaseObjectId,
  })
    .sort({ createdAt: -1 })
    .populate('receivedBy', 'fullName');
}
