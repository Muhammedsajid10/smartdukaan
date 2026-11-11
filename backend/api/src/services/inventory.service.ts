import mongoose from 'mongoose';
import { Product } from '../models/product.model.js';
import { Inventory, type IInventory } from '../models/inventory.model.js';
import { StockMovement, type IStockMovement } from '../models/stock-movement.model.js';
import '../models/user.model.js'; // Ensure User model is registered for Mongoose populate
import type {
  AdjustStockInput,
  ListInventoryQuery,
  ListMovementsQuery,
} from '../validators/inventory.validator.js';

/**
 * Custom error factory for domain errors.
 */
function createDomainError(message: string, code: string): Error & { code: string } {
  const err = new Error(message);
  (err as NodeJS.ErrnoException).code = code;
  return err as Error & { code: string };
}

export interface EnrichedInventoryItem {
  _id: mongoose.Types.ObjectId;
  shopId: mongoose.Types.ObjectId;
  productId: mongoose.Types.ObjectId;
  variantId: mongoose.Types.ObjectId | null;
  quantityOnHand: number;
  reservedQuantity: number;
  availableQuantity: number;
  location?: string;
  product: {
    _id: mongoose.Types.ObjectId;
    name: string;
    sku: string;
    barcode?: string;
    category?: string;
    brand?: string;
    unit: string;
    status: string;
    lowStockThreshold: number;
    hasVariants: boolean;
  };
  variant?: {
    _id: mongoose.Types.ObjectId;
    name: string;
    sku: string;
    barcode?: string;
    status: string;
    attributes?: Record<string, string>;
  } | null;
  updatedBy: mongoose.Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

export interface ListInventoryResult {
  items: EnrichedInventoryItem[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export interface ProductInventoryDetails {
  product: {
    _id: mongoose.Types.ObjectId;
    name: string;
    sku: string;
    barcode?: string;
    category?: string;
    brand?: string;
    unit: string;
    status: string;
    lowStockThreshold: number;
    hasVariants: boolean;
  };
  inventory: Array<{
    _id: mongoose.Types.ObjectId;
    variantId: mongoose.Types.ObjectId | null;
    variantName?: string;
    variantSku?: string;
    quantityOnHand: number;
    reservedQuantity: number;
    availableQuantity: number;
    location?: string;
    updatedAt: Date;
  }>;
}

export interface AdjustStockResult {
  inventory: IInventory;
  movement: IStockMovement;
}

export interface ListMovementsResult {
  movements: IStockMovement[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export interface LowStockAlertItem {
  inventoryId: mongoose.Types.ObjectId;
  productId: mongoose.Types.ObjectId;
  productName: string;
  productSku: string;
  variantId: mongoose.Types.ObjectId | null;
  variantName?: string;
  variantSku?: string;
  quantityOnHand: number;
  reservedQuantity: number;
  availableQuantity: number;
  lowStockThreshold: number;
  deficit: number;
}

export interface LowStockAlertsResult {
  alerts: LowStockAlertItem[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

/**
 * A. listInventory(shopId, query)
 * Returns tenant-isolated inventory records enriched with product and variant metadata.
 */
export async function listInventory(
  shopId: string,
  query?: ListInventoryQuery
): Promise<ListInventoryResult> {
  const shopObjectId = new mongoose.Types.ObjectId(shopId);
  const page = Math.max(1, query?.page ?? 1);
  const limit = Math.min(100, Math.max(1, query?.limit ?? 50));
  const skip = (page - 1) * limit;

  const matchStage: Record<string, any> = {
    shopId: shopObjectId,
  };

  if (query?.productId) {
    matchStage.productId = new mongoose.Types.ObjectId(query.productId);
  }

  const pipeline: mongoose.PipelineStage[] = [
    { $match: matchStage },
    {
      $lookup: {
        from: 'products',
        localField: 'productId',
        foreignField: '_id',
        as: 'product',
      },
    },
    { $unwind: '$product' },
    {
      $match: {
        'product.shopId': shopObjectId,
        // Exclude archived products by default unless specific productId was queried
        ...(query?.productId ? {} : { 'product.status': { $ne: 'archived' } }),
      },
    },
  ];

  if (query?.lowStock) {
    pipeline.push({
      $match: {
        $expr: {
          $lte: [
            { $subtract: ['$quantityOnHand', '$reservedQuantity'] },
            '$product.lowStockThreshold',
          ],
        },
      },
    });
  }

  if (query?.search && query.search.trim()) {
    const term = query.search.trim();
    const searchRegex = new RegExp(term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    pipeline.push({
      $match: {
        $or: [
          { 'product.name': searchRegex },
          { 'product.sku': searchRegex },
          { 'product.barcode': searchRegex },
          { 'product.variants.name': searchRegex },
          { 'product.variants.sku': searchRegex },
          { 'product.variants.barcode': searchRegex },
        ],
      },
    });
  }

  pipeline.push(
    {
      $addFields: {
        availableQuantity: { $subtract: ['$quantityOnHand', '$reservedQuantity'] },
      },
    },
    { $sort: { updatedAt: -1, _id: -1 } },
    {
      $facet: {
        total: [{ $count: 'count' }],
        data: [{ $skip: skip }, { $limit: limit }],
      },
    }
  );

  const facetResult = await Inventory.aggregate(pipeline);
  const total = facetResult[0]?.total[0]?.count ?? 0;
  const rawData = facetResult[0]?.data ?? [];

  const items: EnrichedInventoryItem[] = rawData.map((doc: any) => {
    let variantInfo: EnrichedInventoryItem['variant'] = null;
    if (doc.variantId && Array.isArray(doc.product.variants)) {
      const matchedVariant = doc.product.variants.find(
        (v: any) => v._id.toString() === doc.variantId.toString()
      );
      if (matchedVariant) {
        variantInfo = {
          _id: matchedVariant._id,
          name: matchedVariant.name,
          sku: matchedVariant.sku,
          barcode: matchedVariant.barcode,
          status: matchedVariant.status,
          attributes:
            matchedVariant.attributes instanceof Map
              ? Object.fromEntries(matchedVariant.attributes)
              : matchedVariant.attributes,
        };
      }
    }

    return {
      _id: doc._id,
      shopId: doc.shopId,
      productId: doc.productId,
      variantId: doc.variantId ?? null,
      quantityOnHand: doc.quantityOnHand,
      reservedQuantity: doc.reservedQuantity,
      availableQuantity: doc.availableQuantity,
      location: doc.location,
      product: {
        _id: doc.product._id,
        name: doc.product.name,
        sku: doc.product.sku,
        barcode: doc.product.barcode,
        category: doc.product.category,
        brand: doc.product.brand,
        unit: doc.product.unit,
        status: doc.product.status,
        lowStockThreshold: doc.product.lowStockThreshold,
        hasVariants: doc.product.hasVariants,
      },
      variant: variantInfo,
      updatedBy: doc.updatedBy,
      createdAt: doc.createdAt,
      updatedAt: doc.updatedAt,
    };
  });

  return {
    items,
    total,
    page,
    limit,
    totalPages: Math.ceil(total / limit) || 1,
  };
}

/**
 * B. getInventoryByProduct(shopId, productId)
 * Returns inventory details for a product (root inventory or per-variant inventory rows).
 */
export async function getInventoryByProduct(
  shopId: string,
  productId: string
): Promise<ProductInventoryDetails> {
  const shopObjectId = new mongoose.Types.ObjectId(shopId);
  const productObjectId = new mongoose.Types.ObjectId(productId);

  const product = await Product.findOne({
    _id: productObjectId,
    shopId: shopObjectId,
  });

  if (!product) {
    throw createDomainError('Product not found in this shop', 'PRODUCT_NOT_FOUND');
  }

  const inventories = await Inventory.find({
    shopId: shopObjectId,
    productId: product._id,
  })
    .select('+quantityOnHand +reservedQuantity')
    .sort({ createdAt: 1 });

  const enrichedInventory = inventories.map((inv) => {
    let variantName: string | undefined;
    let variantSku: string | undefined;

    if (inv.variantId && product.hasVariants && Array.isArray(product.variants)) {
      const matched = product.variants.id(inv.variantId);
      if (matched) {
        variantName = matched.name;
        variantSku = matched.sku;
      }
    }

    return {
      _id: inv._id,
      variantId: inv.variantId,
      variantName,
      variantSku,
      quantityOnHand: inv.quantityOnHand,
      reservedQuantity: inv.reservedQuantity,
      availableQuantity: inv.quantityOnHand - inv.reservedQuantity,
      location: inv.location,
      updatedAt: inv.updatedAt,
    };
  });

  return {
    product: {
      _id: product._id,
      name: product.name,
      sku: product.sku,
      barcode: product.barcode,
      category: product.category,
      brand: product.brand,
      unit: product.unit,
      status: product.status,
      lowStockThreshold: product.lowStockThreshold,
      hasVariants: product.hasVariants,
    },
    inventory: enrichedInventory,
  };
}

/**
 * C. adjustStock(shopId, userId, input)
 * Applies atomic conditional stock adjustments (adjustment_in / adjustment_out)
 * with optimistic concurrency and creates immutable StockMovement audit records.
 */
export async function adjustStock(
  shopId: string,
  userId: string,
  input: AdjustStockInput
): Promise<AdjustStockResult> {
  const shopObjectId = new mongoose.Types.ObjectId(shopId);
  const userObjectId = new mongoose.Types.ObjectId(userId);
  const productObjectId = new mongoose.Types.ObjectId(input.productId);

  // 1. Service guard: Strictly allow only adjustment_in and adjustment_out
  if (input.type !== 'adjustment_in' && input.type !== 'adjustment_out') {
    throw createDomainError(
      `Manual adjustments only allow 'adjustment_in' or 'adjustment_out'. Received: ${input.type}`,
      'INVALID_ADJUSTMENT_TYPE'
    );
  }

  const session = await mongoose.startSession();
  try {
    let result: AdjustStockResult | undefined;

    await session.withTransaction(async () => {
      // 2. Validate product ownership and status inside transaction
      const product = await Product.findOne({
        _id: productObjectId,
        shopId: shopObjectId,
      }).session(session);

      if (!product) {
        throw createDomainError('Product not found in this shop', 'PRODUCT_NOT_FOUND');
      }

      if (product.status === 'archived') {
        throw createDomainError('Cannot adjust stock for an archived product', 'PRODUCT_ARCHIVED');
      }

      // 3. Validate variant requirements
      let targetVariantId: mongoose.Types.ObjectId | null = null;
      if (product.hasVariants) {
        if (!input.variantId) {
          throw createDomainError(
            'variantId is required for products with variants',
            'INVALID_VARIANT'
          );
        }
        const variantObjectId = new mongoose.Types.ObjectId(input.variantId);
        const variantExists = product.variants.some((v) => v._id.equals(variantObjectId));
        if (!variantExists) {
          throw createDomainError('Variant not found on product', 'VARIANT_NOT_FOUND');
        }
        targetVariantId = variantObjectId;
      } else {
        if (input.variantId) {
          throw createDomainError(
            'variantId cannot be provided for products without variants',
            'INVALID_VARIANT'
          );
        }
      }

      // 4. Read inventory state inside transaction with hidden fields
      const inv = await Inventory.findOne({
        shopId: shopObjectId,
        productId: product._id,
        variantId: targetVariantId,
      })
        .select('+quantityOnHand +reservedQuantity')
        .session(session);

      if (!inv) {
        throw createDomainError(
          'Inventory record not found for this product/variant',
          'INVENTORY_NOT_FOUND'
        );
      }

      const currentOnHand = inv.quantityOnHand;
      const currentReserved = inv.reservedQuantity;
      const isOutbound = input.type === 'adjustment_out';
      const signedDelta = isOutbound ? -input.quantity : input.quantity;
      const newOnHand = currentOnHand + signedDelta;

      // 5. Pre-check invariants
      if (isOutbound) {
        if (currentOnHand < input.quantity) {
          throw createDomainError(
            `Insufficient stock on hand for adjustment. Current stock: ${currentOnHand}, requested: ${input.quantity}`,
            'INSUFFICIENT_STOCK'
          );
        }
        if (newOnHand < currentReserved) {
          throw createDomainError(
            `Cannot reduce stock below reserved quantity (${currentReserved}). Available stock is ${currentOnHand - currentReserved}`,
            'INSUFFICIENT_STOCK'
          );
        }
      }

      // 6. Atomic conditional update enforcing optimistic concurrency
      const condition: Record<string, any> = {
        _id: inv._id,
        shopId: shopObjectId,
        quantityOnHand: currentOnHand,
      };

      const updatedInventory = await Inventory.findOneAndUpdate(
        condition,
        {
          $inc: { quantityOnHand: signedDelta },
          $set: { updatedBy: userObjectId },
        },
        {
          session,
          returnDocument: 'after',
          runValidators: true,
          select: '+quantityOnHand +reservedQuantity',
        }
      );

      if (!updatedInventory) {
        // Disambiguate genuine insufficient stock from concurrency conflict
        const freshInv = await Inventory.findById(inv._id)
          .select('+quantityOnHand +reservedQuantity')
          .session(session);

        if (freshInv) {
          if (
            isOutbound &&
            (freshInv.quantityOnHand < input.quantity ||
              freshInv.quantityOnHand - input.quantity < freshInv.reservedQuantity)
          ) {
            throw createDomainError(
              'Insufficient stock on hand for adjustment',
              'INSUFFICIENT_STOCK'
            );
          }
        }

        throw createDomainError(
          'Stock was modified concurrently by another transaction. Please retry.',
          'CONCURRENT_MODIFICATION'
        );
      }

      // 7. Create corresponding StockMovement record in the same transaction
      const [movement] = await StockMovement.create(
        [
          {
            shopId: shopObjectId,
            productId: product._id,
            variantId: targetVariantId,
            type: input.type,
            quantity: signedDelta,
            quantityBefore: currentOnHand,
            quantityAfter: updatedInventory.quantityOnHand,
            reference: input.reference?.trim() || undefined,
            note: input.note?.trim() || undefined,
            performedBy: userObjectId,
          },
        ],
        { session }
      );

      result = {
        inventory: updatedInventory,
        movement,
      };
    });

    if (!result) {
      throw new Error('Stock adjustment transaction completed without result');
    }

    return result;
  } finally {
    await session.endSession();
  }
}

/**
 * D. listStockMovements(shopId, query)
 * Returns paginated, read-only stock movement audit ledger for a shop.
 */
export async function listStockMovements(
  shopId: string,
  query?: ListMovementsQuery
): Promise<ListMovementsResult> {
  const shopObjectId = new mongoose.Types.ObjectId(shopId);
  const page = Math.max(1, query?.page ?? 1);
  const limit = Math.min(100, Math.max(1, query?.limit ?? 50));
  const skip = (page - 1) * limit;

  const filter: Record<string, any> = {
    shopId: shopObjectId,
  };

  if (query?.productId) {
    filter.productId = new mongoose.Types.ObjectId(query.productId);
  }

  if (query?.variantId) {
    filter.variantId = new mongoose.Types.ObjectId(query.variantId);
  }

  if (query?.type) {
    filter.type = query.type;
  }

  if (query?.from || query?.to) {
    filter.createdAt = {};
    if (query.from) {
      filter.createdAt.$gte = new Date(query.from);
    }
    if (query.to) {
      filter.createdAt.$lte = new Date(query.to);
    }
  }

  const [movements, total] = await Promise.all([
    StockMovement.find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .skip(skip)
      .limit(limit)
      .populate('performedBy', 'fullName')
      .populate('productId', 'name sku')
      .lean(),
    StockMovement.countDocuments(filter),
  ]);

  return {
    movements: movements as unknown as IStockMovement[],
    total,
    page,
    limit,
    totalPages: Math.ceil(total / limit) || 1,
  };
}

/**
 * E. getLowStockAlerts(shopId, query)
 * Detects active products and variants where availableQuantity <= lowStockThreshold.
 */
export async function getLowStockAlerts(
  shopId: string,
  query?: { page?: number; limit?: number }
): Promise<LowStockAlertsResult> {
  const shopObjectId = new mongoose.Types.ObjectId(shopId);
  const page = Math.max(1, query?.page ?? 1);
  const limit = Math.min(100, Math.max(1, query?.limit ?? 50));
  const skip = (page - 1) * limit;

  const pipeline: mongoose.PipelineStage[] = [
    {
      $match: {
        shopId: shopObjectId,
      },
    },
    {
      $lookup: {
        from: 'products',
        localField: 'productId',
        foreignField: '_id',
        as: 'product',
      },
    },
    {
      $unwind: '$product',
    },
    {
      $match: {
        'product.shopId': shopObjectId,
        'product.status': 'active',
        $expr: {
          $lte: [
            { $subtract: ['$quantityOnHand', '$reservedQuantity'] },
            '$product.lowStockThreshold',
          ],
        },
      },
    },
    {
      $addFields: {
        availableQuantity: { $subtract: ['$quantityOnHand', '$reservedQuantity'] },
        deficit: {
          $max: [
            0,
            {
              $subtract: [
                '$product.lowStockThreshold',
                { $subtract: ['$quantityOnHand', '$reservedQuantity'] },
              ],
            },
          ],
        },
      },
    },
    {
      $sort: { deficit: -1, updatedAt: -1, _id: -1 },
    },
    {
      $facet: {
        total: [{ $count: 'count' }],
        data: [{ $skip: skip }, { $limit: limit }],
      },
    },
  ];

  const facetResult = await Inventory.aggregate(pipeline);
  const total = facetResult[0]?.total[0]?.count ?? 0;
  const rawData = facetResult[0]?.data ?? [];

  const alerts: LowStockAlertItem[] = rawData.map((doc: any) => {
    let variantName: string | undefined;
    let variantSku: string | undefined;

    if (doc.variantId && Array.isArray(doc.product.variants)) {
      const matched = doc.product.variants.find(
        (v: any) => v._id.toString() === doc.variantId.toString()
      );
      if (matched) {
        variantName = matched.name;
        variantSku = matched.sku;
      }
    }

    return {
      inventoryId: doc._id,
      productId: doc.product._id,
      productName: doc.product.name,
      productSku: doc.product.sku,
      variantId: doc.variantId ?? null,
      variantName,
      variantSku,
      quantityOnHand: doc.quantityOnHand,
      reservedQuantity: doc.reservedQuantity,
      availableQuantity: doc.availableQuantity,
      lowStockThreshold: doc.product.lowStockThreshold,
      deficit: doc.deficit,
    };
  });

  return {
    alerts,
    total,
    page,
    limit,
    totalPages: Math.ceil(total / limit) || 1,
  };
}
