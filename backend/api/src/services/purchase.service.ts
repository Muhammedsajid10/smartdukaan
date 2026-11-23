import mongoose from 'mongoose';
import { Purchase, type IPurchase, type TaxMode } from '../models/purchase.model.js';
import { Product } from '../models/product.model.js';
import { Supplier } from '../models/supplier.model.js';
import type {
  CreatePurchaseInput,
  UpdatePurchaseInput,
  ListPurchasesQuery,
  PayPurchaseInput,
  PurchaseItemInput,
} from '../validators/purchase.validator.js';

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
): Promise<{ supplierObjectId: mongoose.Types.ObjectId | null; supplierName?: string }> {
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
  query?: ListPurchasesQuery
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
    filter.purchaseDate = {};
    if (query.from) {
      filter.purchaseDate.$gte = new Date(query.from);
    }
    if (query.to) {
      filter.purchaseDate.$lte = new Date(query.to);
    }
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

  if (input.supplierId !== undefined) {
    const { supplierObjectId, supplierName } = await resolveSupplier(
      shopObjectId,
      input.supplierId
    );
    updateSet.supplierId = supplierObjectId;
    updateSet.supplierName = supplierName;
  }

  if (input.invoiceNumber !== undefined) {
    updateSet.invoiceNumber = input.invoiceNumber?.trim() || undefined;
  }

  if (input.purchaseDate !== undefined) {
    updateSet.purchaseDate = new Date(input.purchaseDate);
  }

  if (input.notes !== undefined) {
    updateSet.notes = input.notes?.trim() || undefined;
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

  // F-01: Atomic conditional update with database-level guards
  const updatedPurchase = await Purchase.findOneAndUpdate(
    {
      _id: purchaseObjectId,
      shopId: shopObjectId,
      status: 'draft',
      'payment.status': { $ne: 'paid' },
    },
    {
      $set: updateSet,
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
