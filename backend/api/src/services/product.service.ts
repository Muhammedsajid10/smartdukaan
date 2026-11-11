import mongoose from 'mongoose';
import { Product, type IProduct, type IVariant } from '../models/product.model.js';
import { SkuRegistry } from '../models/sku-registry.model.js';
import { BarcodeRegistry } from '../models/barcode-registry.model.js';
import { Inventory } from '../models/inventory.model.js';
import { StockMovement } from '../models/stock-movement.model.js';
import type {
  CreateProductInput,
  UpdateProductInput,
  AddVariantInput,
  UpdateVariantInput,
  ListProductsQuery,
} from '../validators/product.validator.js';

export interface ProductWithInventory {
  product: IProduct;
  inventory: Array<{
    variantId: mongoose.Types.ObjectId | null;
    quantityOnHand: number;
    reservedQuantity: number;
    availableQuantity: number;
  }>;
}

export interface ListProductsResult {
  products: IProduct[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

/**
 * Generate a collision-safe uppercase SKU for a shop.
 */
async function generateUniqueSku(
  shopId: mongoose.Types.ObjectId,
  prefix: string,
  session: mongoose.ClientSession
): Promise<string> {
  const cleanPrefix =
    prefix
      .replace(/[^a-zA-Z0-9]/g, '')
      .slice(0, 6)
      .toUpperCase() || 'PROD';

  for (let attempt = 0; attempt < 5; attempt++) {
    const randomSuffix = Math.random().toString(36).substring(2, 7).toUpperCase();
    const candidate = `${cleanPrefix}-${randomSuffix}`;

    const existing = await SkuRegistry.findOne(
      { shopId, sku: candidate },
      null,
      { session }
    );
    if (!existing) {
      return candidate;
    }
  }

  // Fallback with high-entropy timestamp if collisions occur
  return `${cleanPrefix}-${Date.now().toString(36).toUpperCase()}`;
}

/**
 * Helper to map Mongo duplicate key errors to domain error codes.
 */
function handleMongoDuplicateError(error: unknown): never {
  const err = error as { code?: number; keyPattern?: Record<string, number>; message?: string };
  if (err.code === 11000) {
    if (err.keyPattern?.barcode || err.message?.includes('barcode')) {
      const customErr = new Error('A product or variant with this barcode already exists in this shop');
      (customErr as NodeJS.ErrnoException).code = 'DUPLICATE_BARCODE';
      throw customErr;
    }
    if (err.keyPattern?.sku || err.message?.includes('sku')) {
      const customErr = new Error('A product or variant with this SKU already exists in this shop');
      (customErr as NodeJS.ErrnoException).code = 'DUPLICATE_SKU';
      throw customErr;
    }
  }
  throw error;
}

/**
 * Create a new product with atomic SkuRegistry, BarcodeRegistry, Inventory,
 * and optional initial StockMovement creation.
 */
export async function createProduct(
  shopId: string,
  userId: string,
  input: CreateProductInput
): Promise<IProduct> {
  const shopObjectId = new mongoose.Types.ObjectId(shopId);
  const userObjectId = new mongoose.Types.ObjectId(userId);

  const session = await mongoose.startSession();
  try {
    let createdProduct: IProduct | undefined;

    await session.withTransaction(async () => {
      // 1. Resolve Root SKU
      const rootSku =
        input.sku?.trim().toUpperCase() ||
        (await generateUniqueSku(shopObjectId, input.name, session));

      // 2. Resolve Root Selling Price
      let rootSellingPrice = input.sellingPrice;
      if (input.hasVariants && rootSellingPrice === undefined) {
        // Documented policy: For variant products where root sellingPrice is omitted,
        // compute the minimum variant selling price as the base starting price.
        const variantPrices = input.variants?.map((v) => v.sellingPrice) ?? [];
        rootSellingPrice = variantPrices.length > 0 ? Math.min(...variantPrices) : 0;
      }

      // 3. Process Variants if hasVariants is true
      const variantDocs: Array<Partial<IVariant> & { _id: mongoose.Types.ObjectId }> = [];
      const variantOpeningQuantities: Array<{ variantId: mongoose.Types.ObjectId; openingQuantity: number }> = [];

      if (input.hasVariants && input.variants && input.variants.length > 0) {
        for (let i = 0; i < input.variants.length; i++) {
          const v = input.variants[i];
          const variantId = new mongoose.Types.ObjectId();
          const variantSku =
            v.sku?.trim().toUpperCase() || `${rootSku}-V${i + 1}`;

          variantDocs.push({
            _id: variantId,
            name: v.name.trim(),
            sku: variantSku,
            barcode: v.barcode?.trim() || undefined,
            costPrice: v.costPrice ?? 0,
            sellingPrice: v.sellingPrice,
            attributes: v.attributes ? new Map(Object.entries(v.attributes)) : new Map(),
            status: v.status || 'active',
          });

          if (v.openingQuantity && v.openingQuantity > 0) {
            variantOpeningQuantities.push({
              variantId,
              openingQuantity: v.openingQuantity,
            });
          }
        }
      }

      // 4. Instantiate Product Document
      const product = new Product({
        shopId: shopObjectId,
        name: input.name.trim(),
        sku: rootSku,
        barcode: input.barcode?.trim() || undefined,
        category: input.category?.trim() || undefined,
        brand: input.brand?.trim() || undefined,
        description: input.description?.trim() || undefined,
        unit: input.unit || 'pcs',
        costPrice: input.costPrice ?? 0,
        sellingPrice: rootSellingPrice,
        taxRate: input.taxRate ?? 0,
        hasVariants: input.hasVariants,
        variants: variantDocs,
        status: 'active',
        lowStockThreshold: input.lowStockThreshold ?? 5,
        createdBy: userObjectId,
        updatedBy: userObjectId,
      });

      await product.save({ session });

      // 5. Register Root SKU in SkuRegistry (shop-wide reservation)
      await SkuRegistry.create(
        [
          {
            shopId: shopObjectId,
            sku: rootSku,
            productId: product._id,
            variantId: null,
          },
        ],
        { session }
      );

      // 6. Register Root Barcode in BarcodeRegistry if provided
      if (product.barcode) {
        await BarcodeRegistry.create(
          [
            {
              shopId: shopObjectId,
              barcode: product.barcode,
              productId: product._id,
              variantId: null,
            },
          ],
          { session }
        );
      }

      // 7. Process SKU & Barcode Registrations and Inventories
      if (!input.hasVariants) {
        // Simple product: exactly one Inventory record with variantId: null
        const openingQty = input.openingQuantity ?? 0;

        await Inventory.create(
          [
            {
              shopId: shopObjectId,
              productId: product._id,
              variantId: null,
              quantityOnHand: openingQty,
              reservedQuantity: 0,
              updatedBy: userObjectId,
            },
          ],
          { session }
        );

        if (openingQty > 0) {
          await StockMovement.create(
            [
              {
                shopId: shopObjectId,
                productId: product._id,
                variantId: null,
                type: 'opening',
                quantity: openingQty,
                quantityBefore: 0,
                quantityAfter: openingQty,
                note: 'Opening stock on product creation',
                performedBy: userObjectId,
              },
            ],
            { session }
          );
        }
      } else {
        // Variant product: register each variant SKU, barcode, and inventory
        for (const variant of variantDocs) {
          await SkuRegistry.create(
            [
              {
                shopId: shopObjectId,
                sku: variant.sku!,
                productId: product._id,
                variantId: variant._id,
              },
            ],
            { session }
          );

          if (variant.barcode) {
            await BarcodeRegistry.create(
              [
                {
                  shopId: shopObjectId,
                  barcode: variant.barcode,
                  productId: product._id,
                  variantId: variant._id,
                },
              ],
              { session }
            );
          }

          const vOpening = variantOpeningQuantities.find((vo) =>
            vo.variantId.equals(variant._id)
          );
          const variantQty = vOpening?.openingQuantity ?? 0;

          await Inventory.create(
            [
              {
                shopId: shopObjectId,
                productId: product._id,
                variantId: variant._id,
                quantityOnHand: variantQty,
                reservedQuantity: 0,
                updatedBy: userObjectId,
              },
            ],
            { session }
          );

          if (variantQty > 0) {
            await StockMovement.create(
              [
                {
                  shopId: shopObjectId,
                  productId: product._id,
                  variantId: variant._id,
                  type: 'opening',
                  quantity: variantQty,
                  quantityBefore: 0,
                  quantityAfter: variantQty,
                  note: `Opening stock for variant ${variant.name}`,
                  performedBy: userObjectId,
                },
              ],
              { session }
            );
          }
        }
      }

      createdProduct = product;
    });

    return createdProduct!;
  } catch (error) {
    handleMongoDuplicateError(error);
  } finally {
    await session.endSession();
  }
}

/**
 * List products for a shop with pagination, search, and status filtering.
 */
export async function listProducts(
  shopId: string,
  query: Partial<ListProductsQuery> = {}
): Promise<ListProductsResult> {
  const shopObjectId = new mongoose.Types.ObjectId(shopId);

  const filter: Record<string, unknown> = {
    shopId: shopObjectId,
  };

  if (query.status && query.status !== 'all') {
    filter.status = query.status;
  } else if (!query.status) {
    filter.status = 'active';
  }

  if (query.category) {
    filter.category = query.category;
  }

  if (query.brand) {
    filter.brand = query.brand;
  }

  if (typeof query.hasVariants === 'boolean') {
    filter.hasVariants = query.hasVariants;
  }

  if (query.search) {
    const escaped = query.search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    filter.$or = [
      { name: { $regex: escaped, $options: 'i' } },
      { sku: { $regex: escaped, $options: 'i' } },
      { barcode: { $regex: escaped, $options: 'i' } },
    ];
  }

  const page = Math.max(1, query.page || 1);
  const limit = Math.max(1, Math.min(100, query.limit || 20));
  const skip = (page - 1) * limit;

  const [products, total] = await Promise.all([
    Product.find(filter)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit),
    Product.countDocuments(filter),
  ]);

  return {
    products,
    total,
    page,
    limit,
    totalPages: Math.ceil(total / limit),
  };
}

/**
 * Retrieve a single product by ID scoped to shop, along with its current inventory.
 */
export async function getProduct(
  shopId: string,
  productId: string
): Promise<ProductWithInventory> {
  const shopObjectId = new mongoose.Types.ObjectId(shopId);
  const productObjectId = new mongoose.Types.ObjectId(productId);

  const product = await Product.findOne({
    _id: productObjectId,
    shopId: shopObjectId,
  });

  if (!product) {
    const err = new Error('Product not found');
    (err as NodeJS.ErrnoException).code = 'PRODUCT_NOT_FOUND';
    throw err;
  }

  // Load inventories with quantityOnHand and reservedQuantity explicitly selected
  const inventories = await Inventory.find({
    shopId: shopObjectId,
    productId: productObjectId,
  }).select('+quantityOnHand +reservedQuantity');

  return {
    product,
    inventory: inventories.map((inv) => ({
      variantId: inv.variantId,
      quantityOnHand: inv.quantityOnHand,
      reservedQuantity: inv.reservedQuantity,
      availableQuantity: inv.quantityOnHand - inv.reservedQuantity,
    })),
  };
}

/**
 * Update product metadata. SKU and barcode modifications atomically update registries.
 * Variant mode cannot be changed.
 */
export async function updateProduct(
  shopId: string,
  productId: string,
  userId: string,
  input: UpdateProductInput
): Promise<IProduct> {
  const shopObjectId = new mongoose.Types.ObjectId(shopId);
  const productObjectId = new mongoose.Types.ObjectId(productId);
  const userObjectId = new mongoose.Types.ObjectId(userId);

  const session = await mongoose.startSession();
  try {
    let updatedProduct: IProduct | undefined;

    await session.withTransaction(async () => {
      const product = await Product.findOne({
        _id: productObjectId,
        shopId: shopObjectId,
      }).session(session);

      if (!product) {
        const err = new Error('Product not found');
        (err as NodeJS.ErrnoException).code = 'PRODUCT_NOT_FOUND';
        throw err;
      }

      if (product.status === 'archived') {
        const err = new Error('Cannot update an archived product');
        (err as NodeJS.ErrnoException).code = 'PRODUCT_ARCHIVED';
        throw err;
      }

      // Handle SKU update
      if (input.sku) {
        const newSku = input.sku.trim().toUpperCase();
        if (newSku !== product.sku) {
          // Delete old root SKU from SkuRegistry
          await SkuRegistry.deleteOne(
            {
              shopId: shopObjectId,
              productId: product._id,
              variantId: null,
            },
            { session }
          );

          // Register new root SKU
          await SkuRegistry.create(
            [
              {
                shopId: shopObjectId,
                sku: newSku,
                productId: product._id,
                variantId: null,
              },
            ],
            { session }
          );

          product.sku = newSku;
        }
      }

      // Handle Barcode update
      if (input.barcode !== undefined) {
        const newBarcode = input.barcode === null ? undefined : input.barcode.trim();
        if (newBarcode !== product.barcode) {
          // Delete existing root barcode registration if present
          if (product.barcode) {
            await BarcodeRegistry.deleteOne(
              {
                shopId: shopObjectId,
                productId: product._id,
                variantId: null,
              },
              { session }
            );
          }

          // Register new barcode if provided
          if (newBarcode) {
            await BarcodeRegistry.create(
              [
                {
                  shopId: shopObjectId,
                  barcode: newBarcode,
                  productId: product._id,
                  variantId: null,
                },
              ],
              { session }
            );
          }

          product.barcode = newBarcode;
        }
      }

      // Update general metadata fields
      if (input.name !== undefined) product.name = input.name.trim();
      if (input.category !== undefined) product.category = input.category === null ? undefined : input.category.trim();
      if (input.brand !== undefined) product.brand = input.brand === null ? undefined : input.brand.trim();
      if (input.description !== undefined) product.description = input.description === null ? undefined : input.description.trim();
      if (input.unit !== undefined) product.unit = input.unit;
      if (input.costPrice !== undefined) product.costPrice = input.costPrice;
      if (input.sellingPrice !== undefined) product.sellingPrice = input.sellingPrice;
      if (input.taxRate !== undefined) product.taxRate = input.taxRate;
      if (input.status !== undefined) product.status = input.status;
      if (input.lowStockThreshold !== undefined) product.lowStockThreshold = input.lowStockThreshold;

      product.updatedBy = userObjectId;

      await product.save({ session });
      updatedProduct = product;
    });

    return updatedProduct!;
  } catch (error) {
    handleMongoDuplicateError(error);
  } finally {
    await session.endSession();
  }
}

/**
 * Archive a product.
 * Sets status to 'archived', deletes all SkuRegistry and BarcodeRegistry records
 * (releasing the namespace), while strictly preserving Inventory and StockMovement records.
 */
export async function archiveProduct(
  shopId: string,
  productId: string,
  userId: string
): Promise<IProduct> {
  const shopObjectId = new mongoose.Types.ObjectId(shopId);
  const productObjectId = new mongoose.Types.ObjectId(productId);
  const userObjectId = new mongoose.Types.ObjectId(userId);

  const session = await mongoose.startSession();
  try {
    let archivedProduct: IProduct | undefined;

    await session.withTransaction(async () => {
      const product = await Product.findOne({
        _id: productObjectId,
        shopId: shopObjectId,
      }).session(session);

      if (!product) {
        const err = new Error('Product not found');
        (err as NodeJS.ErrnoException).code = 'PRODUCT_NOT_FOUND';
        throw err;
      }

      if (product.status === 'archived') {
        archivedProduct = product;
        return;
      }

      product.status = 'archived';
      product.updatedBy = userObjectId;
      await product.save({ session });

      // Release all SKU and Barcode registrations for this product and its variants
      await SkuRegistry.deleteMany(
        { shopId: shopObjectId, productId: product._id },
        { session }
      );

      await BarcodeRegistry.deleteMany(
        { shopId: shopObjectId, productId: product._id },
        { session }
      );

      // Inventory and StockMovement records are retained untouched for auditing
      archivedProduct = product;
    });

    return archivedProduct!;
  } finally {
    await session.endSession();
  }
}

/**
 * Add a new variant to an existing variant product.
 * Atomically updates Product, registers SKU and barcode, and creates Inventory and opening StockMovement.
 */
export async function addVariant(
  shopId: string,
  productId: string,
  userId: string,
  input: AddVariantInput
): Promise<IProduct> {
  const shopObjectId = new mongoose.Types.ObjectId(shopId);
  const productObjectId = new mongoose.Types.ObjectId(productId);
  const userObjectId = new mongoose.Types.ObjectId(userId);

  const session = await mongoose.startSession();
  try {
    let updatedProduct: IProduct | undefined;

    await session.withTransaction(async () => {
      const product = await Product.findOne({
        _id: productObjectId,
        shopId: shopObjectId,
      }).session(session);

      if (!product) {
        const err = new Error('Product not found');
        (err as NodeJS.ErrnoException).code = 'PRODUCT_NOT_FOUND';
        throw err;
      }

      if (!product.hasVariants) {
        const err = new Error('Cannot add variant to a product without variants');
        (err as NodeJS.ErrnoException).code = 'CANNOT_ADD_VARIANT';
        throw err;
      }

      if (product.status === 'archived') {
        const err = new Error('Cannot add variant to an archived product');
        (err as NodeJS.ErrnoException).code = 'PRODUCT_ARCHIVED';
        throw err;
      }

      const variantId = new mongoose.Types.ObjectId();
      const variantSku =
        input.sku?.trim().toUpperCase() ||
        `${product.sku}-V${product.variants.length + 1}`;

      const newVariant = {
        _id: variantId,
        name: input.name.trim(),
        sku: variantSku,
        barcode: input.barcode?.trim() || undefined,
        costPrice: input.costPrice ?? 0,
        sellingPrice: input.sellingPrice,
        attributes: input.attributes ? new Map(Object.entries(input.attributes)) : new Map(),
        status: input.status || 'active',
      };

      // Register SKU in SkuRegistry
      await SkuRegistry.create(
        [
          {
            shopId: shopObjectId,
            sku: variantSku,
            productId: product._id,
            variantId,
          },
        ],
        { session }
      );

      // Register Barcode in BarcodeRegistry if provided
      if (newVariant.barcode) {
        await BarcodeRegistry.create(
          [
            {
              shopId: shopObjectId,
              barcode: newVariant.barcode,
              productId: product._id,
              variantId,
            },
          ],
          { session }
        );
      }

      // Create Inventory record for new variant
      const openingQty = input.openingQuantity ?? 0;
      await Inventory.create(
        [
          {
            shopId: shopObjectId,
            productId: product._id,
            variantId,
            quantityOnHand: openingQty,
            reservedQuantity: 0,
            updatedBy: userObjectId,
          },
        ],
        { session }
      );

      // Create opening stock movement if quantity > 0
      if (openingQty > 0) {
        await StockMovement.create(
          [
            {
              shopId: shopObjectId,
              productId: product._id,
              variantId,
              type: 'opening',
              quantity: openingQty,
              quantityBefore: 0,
              quantityAfter: openingQty,
              note: `Opening stock for new variant ${newVariant.name}`,
              performedBy: userObjectId,
            },
          ],
          { session }
        );
      }

      product.variants.push(newVariant as unknown as IVariant & mongoose.Document);
      product.updatedBy = userObjectId;

      await product.save({ session });
      updatedProduct = product;
    });

    return updatedProduct!;
  } catch (error) {
    handleMongoDuplicateError(error);
  } finally {
    await session.endSession();
  }
}

/**
 * Update an existing variant of a product.
 * Atomically updates SKU and Barcode registries if modified.
 */
export async function updateVariant(
  shopId: string,
  productId: string,
  variantId: string,
  userId: string,
  input: UpdateVariantInput
): Promise<IProduct> {
  const shopObjectId = new mongoose.Types.ObjectId(shopId);
  const productObjectId = new mongoose.Types.ObjectId(productId);
  const variantObjectId = new mongoose.Types.ObjectId(variantId);
  const userObjectId = new mongoose.Types.ObjectId(userId);

  const session = await mongoose.startSession();
  try {
    let updatedProduct: IProduct | undefined;

    await session.withTransaction(async () => {
      const product = await Product.findOne({
        _id: productObjectId,
        shopId: shopObjectId,
      }).session(session);

      if (!product) {
        const err = new Error('Product not found');
        (err as NodeJS.ErrnoException).code = 'PRODUCT_NOT_FOUND';
        throw err;
      }

      if (product.status === 'archived') {
        const err = new Error('Cannot update variant of an archived product');
        (err as NodeJS.ErrnoException).code = 'PRODUCT_ARCHIVED';
        throw err;
      }

      const variant = product.variants.find((v) => v._id.equals(variantObjectId));
      if (!variant) {
        const err = new Error('Variant not found');
        (err as NodeJS.ErrnoException).code = 'VARIANT_NOT_FOUND';
        throw err;
      }

      // Handle SKU change
      if (input.sku) {
        const newSku = input.sku.trim().toUpperCase();
        if (newSku !== variant.sku) {
          await SkuRegistry.deleteOne(
            {
              shopId: shopObjectId,
              productId: product._id,
              variantId: variant._id,
            },
            { session }
          );

          await SkuRegistry.create(
            [
              {
                shopId: shopObjectId,
                sku: newSku,
                productId: product._id,
                variantId: variant._id,
              },
            ],
            { session }
          );

          variant.sku = newSku;
        }
      }

      // Handle Barcode change
      if (input.barcode !== undefined) {
        const newBarcode = input.barcode === null ? undefined : input.barcode.trim();
        if (newBarcode !== variant.barcode) {
          if (variant.barcode) {
            await BarcodeRegistry.deleteOne(
              {
                shopId: shopObjectId,
                productId: product._id,
                variantId: variant._id,
              },
              { session }
            );
          }

          if (newBarcode) {
            await BarcodeRegistry.create(
              [
                {
                  shopId: shopObjectId,
                  barcode: newBarcode,
                  productId: product._id,
                  variantId: variant._id,
                },
              ],
              { session }
            );
          }

          variant.barcode = newBarcode;
        }
      }

      // Update variant metadata
      if (input.name !== undefined) variant.name = input.name.trim();
      if (input.costPrice !== undefined) variant.costPrice = input.costPrice;
      if (input.sellingPrice !== undefined) variant.sellingPrice = input.sellingPrice;
      if (input.status !== undefined) variant.status = input.status;
      if (input.attributes !== undefined) {
        variant.attributes = new Map(Object.entries(input.attributes));
      }

      product.updatedBy = userObjectId;
      await product.save({ session });
      updatedProduct = product;
    });

    return updatedProduct!;
  } catch (error) {
    handleMongoDuplicateError(error);
  } finally {
    await session.endSession();
  }
}
