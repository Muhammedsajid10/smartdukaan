import 'dotenv/config';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import mongoose from 'mongoose';

import * as ProductService from '../services/product.service.js';
import { Product } from '../models/product.model.js';
import { SkuRegistry } from '../models/sku-registry.model.js';
import { BarcodeRegistry } from '../models/barcode-registry.model.js';
import { Inventory } from '../models/inventory.model.js';
import { StockMovement } from '../models/stock-movement.model.js';

const TEST_URI = process.env.MONGODB_TEST_URI;
const describeSuite = TEST_URI ? describe : describe.skip;

describeSuite('Product API Edge-Case & Concurrency Tests (Step 3.4)', () => {
  const shopA_Id = new mongoose.Types.ObjectId().toHexString();
  const shopB_Id = new mongoose.Types.ObjectId().toHexString();
  const userId = new mongoose.Types.ObjectId().toHexString();

  beforeAll(async () => {
    if (!TEST_URI) return;
    const t0 = Date.now();
    await mongoose.connect(TEST_URI);

    // Clean up test shop collections
    const shopIds = [shopA_Id, shopB_Id];
    await Promise.all([
      Product.deleteMany({ shopId: { $in: shopIds } }),
      SkuRegistry.deleteMany({ shopId: { $in: shopIds } }),
      BarcodeRegistry.deleteMany({ shopId: { $in: shopIds } }),
      Inventory.deleteMany({ shopId: { $in: shopIds } }),
      StockMovement.deleteMany({ shopId: { $in: shopIds } }),
    ]);

    console.log(`[EdgeCasesTestSetup] Cleaned test shop collections in ${Date.now() - t0}ms`);
  }, 60000);

  afterAll(async () => {
    if (mongoose.connection.readyState === 1) {
      const shopIds = [shopA_Id, shopB_Id];
      await Promise.all([
        Product.deleteMany({ shopId: { $in: shopIds } }),
        SkuRegistry.deleteMany({ shopId: { $in: shopIds } }),
        BarcodeRegistry.deleteMany({ shopId: { $in: shopIds } }),
        Inventory.deleteMany({ shopId: { $in: shopIds } }),
        StockMovement.deleteMany({ shopId: { $in: shopIds } }),
      ]);
    }
  });

  describe('1. Concurrency Handling & Engine-Level Locks', () => {
    it('1.1 should serialize concurrent requests with identical SKU: exactly one succeeds, one fails with DUPLICATE_SKU', async () => {
      const targetSku = 'CONC-SKU-001';

      const [res1, res2] = await Promise.allSettled([
        ProductService.createProduct(shopA_Id, userId, {
          name: 'Concurrent Product A',
          sku: targetSku,
          sellingPrice: 10000,
          hasVariants: false,
        }),
        ProductService.createProduct(shopA_Id, userId, {
          name: 'Concurrent Product B',
          sku: targetSku,
          sellingPrice: 10000,
          hasVariants: false,
        }),
      ]);

      const fulfilled = [res1, res2].filter((r) => r.status === 'fulfilled');
      const rejected = [res1, res2].filter((r) => r.status === 'rejected');

      expect(fulfilled).toHaveLength(1);
      expect(rejected).toHaveLength(1);

      const rejectedReason = (rejected[0] as PromiseRejectedResult).reason;
      expect(rejectedReason.code).toBe('DUPLICATE_SKU');
      expect(rejectedReason.message).toMatch(/already exists/i);

      // Verify SkuRegistry contains exactly one record for this SKU
      const registryEntries = await SkuRegistry.find({ shopId: shopA_Id, sku: targetSku });
      expect(registryEntries).toHaveLength(1);
    });

    it('1.2 should serialize concurrent requests with identical Barcode: exactly one succeeds, one fails with DUPLICATE_BARCODE', async () => {
      const targetBarcode = '0999888777666';

      const [res1, res2] = await Promise.allSettled([
        ProductService.createProduct(shopA_Id, userId, {
          name: 'Concurrent Barcode Prod 1',
          barcode: targetBarcode,
          sellingPrice: 15000,
          hasVariants: false,
        }),
        ProductService.createProduct(shopA_Id, userId, {
          name: 'Concurrent Barcode Prod 2',
          barcode: targetBarcode,
          sellingPrice: 15000,
          hasVariants: false,
        }),
      ]);

      const fulfilled = [res1, res2].filter((r) => r.status === 'fulfilled');
      const rejected = [res1, res2].filter((r) => r.status === 'rejected');

      expect(fulfilled).toHaveLength(1);
      expect(rejected).toHaveLength(1);

      const rejectedReason = (rejected[0] as PromiseRejectedResult).reason;
      expect(rejectedReason.code).toBe('DUPLICATE_BARCODE');
      expect(rejectedReason.message).toMatch(/already exists/i);

      // Verify BarcodeRegistry contains exactly one entry
      const barcodeEntries = await BarcodeRegistry.find({ shopId: shopA_Id, barcode: targetBarcode });
      expect(barcodeEntries).toHaveLength(1);
    });
  });

  describe('2. Multi-Document Transaction Rollback', () => {
    it('2.1 should roll back all collection writes atomically if any variant registration fails', async () => {
      // Create a pre-existing product to claim a barcode
      await ProductService.createProduct(shopA_Id, userId, {
        name: 'Pre-existing Product',
        sku: 'PRE-EXIST-01',
        barcode: '0777666555444',
        sellingPrice: 20000,
        hasVariants: false,
      });

      const candidateSku = 'FAIL-TX-VARIANT';

      // Attempt to create a variant product where Variant 2 uses the already-claimed barcode
      await expect(
        ProductService.createProduct(shopA_Id, userId, {
          name: 'Doomed Variant Product',
          sku: candidateSku,
          hasVariants: true,
          variants: [
            {
              name: 'Variant 1 Valid',
              sku: 'FAIL-V1-SKU',
              sellingPrice: 10000,
              openingQuantity: 10,
            },
            {
              name: 'Variant 2 Conflict',
              sku: 'FAIL-V2-SKU',
              barcode: '0777666555444', // Conflict! Will abort transaction
              sellingPrice: 10000,
              openingQuantity: 10,
            },
          ],
        })
      ).rejects.toThrow(/already exists/i);

      // Verify complete transaction rollback across all collections
      const productCheck = await Product.findOne({ shopId: shopA_Id, sku: candidateSku });
      expect(productCheck).toBeNull();

      const skuCheck = await SkuRegistry.findOne({ shopId: shopA_Id, sku: 'FAIL-V1-SKU' });
      expect(skuCheck).toBeNull();

      const invCheck = await Inventory.find({ shopId: shopA_Id, productId: productCheck?._id });
      expect(invCheck).toHaveLength(0);

      const movementCheck = await StockMovement.find({ shopId: shopA_Id, note: /Opening stock for variant Variant 1/ });
      expect(movementCheck).toHaveLength(0);
    });
  });

  describe('3. Reusing Released SKU and Barcode After Archiving', () => {
    it('3.1 should allow a new product to claim SKU and barcode previously released by an archived product', async () => {
      const recycleSku = 'RECYCLE-SKU-99';
      const recycleBarcode = '0112233445566';

      // 1. Create first product
      const productA = await ProductService.createProduct(shopA_Id, userId, {
        name: 'Original Product to Archive',
        sku: recycleSku,
        barcode: recycleBarcode,
        sellingPrice: 50000,
        hasVariants: false,
        openingQuantity: 30,
      });

      expect(productA.sku).toBe(recycleSku);

      // 2. Archive productA
      await ProductService.archiveProduct(shopA_Id, productA._id.toHexString(), userId);

      // Verify SkuRegistry and BarcodeRegistry no longer have entries for recycleSku and recycleBarcode
      const skuAfter = await SkuRegistry.findOne({ shopId: shopA_Id, sku: recycleSku });
      expect(skuAfter).toBeNull();

      const barcodeAfter = await BarcodeRegistry.findOne({ shopId: shopA_Id, barcode: recycleBarcode });
      expect(barcodeAfter).toBeNull();

      // 3. Create second product with the exact same SKU and barcode
      const productB = await ProductService.createProduct(shopA_Id, userId, {
        name: 'New Product Claiming Recycled SKU',
        sku: recycleSku,
        barcode: recycleBarcode,
        sellingPrice: 60000,
        hasVariants: false,
        openingQuantity: 15,
      });

      expect(productB._id.equals(productA._id)).toBe(false);
      expect(productB.sku).toBe(recycleSku);
      expect(productB.barcode).toBe(recycleBarcode);

      // 4. Invariant: Historical Inventory and StockMovement of productA must still be preserved
      const productA_Inventories = await Inventory.find({ shopId: shopA_Id, productId: productA._id });
      expect(productA_Inventories).toHaveLength(1);

      const productA_Movements = await StockMovement.find({ shopId: shopA_Id, productId: productA._id });
      expect(productA_Movements).toHaveLength(1);
      expect(productA_Movements[0].quantity).toBe(30);
    });
  });

  describe('4. StockMovement Snapshot Accuracy & Available Quantity Virtual', () => {
    it('4.1 should record opening stock with precise before=0 and after=openingQuantity snapshots', async () => {
      const product = await ProductService.createProduct(shopA_Id, userId, {
        name: 'Accurate Movement Product',
        sellingPrice: 40000,
        hasVariants: false,
        openingQuantity: 42,
      });

      const movement = await StockMovement.findOne({ shopId: shopA_Id, productId: product._id });
      expect(movement).toBeTruthy();
      expect(movement?.type).toBe('opening');
      expect(movement?.quantity).toBe(42);
      expect(movement?.quantityBefore).toBe(0);
      expect(movement?.quantityAfter).toBe(42);
      expect(movement?.performedBy.toHexString()).toBe(userId);
    });

    it('4.2 getProduct should compute availableQuantity = quantityOnHand - reservedQuantity correctly', async () => {
      const product = await ProductService.createProduct(shopA_Id, userId, {
        name: 'Reserved Stock Test Product',
        sellingPrice: 10000,
        hasVariants: false,
        openingQuantity: 50,
      });

      // Manually simulate a reserved quantity on the inventory record
      await Inventory.updateOne(
        { shopId: shopA_Id, productId: product._id },
        { $set: { reservedQuantity: 15 } }
      );

      const details = await ProductService.getProduct(shopA_Id, product._id.toHexString());
      expect(details.inventory).toHaveLength(1);
      expect(details.inventory[0].quantityOnHand).toBe(50);
      expect(details.inventory[0].reservedQuantity).toBe(15);
      expect(details.inventory[0].availableQuantity).toBe(35); // 50 - 15
    });
  });

  describe('5. Pagination, Search, and Filtering', () => {
    beforeAll(async () => {
      // Seed products with distinct attributes for filtering
      await ProductService.createProduct(shopA_Id, userId, {
        name: 'Apple iPhone 15 Pro Max',
        sku: 'PHN-APL-15PM',
        category: 'Smartphones',
        brand: 'Apple',
        sellingPrice: 15990000,
        hasVariants: false,
      });

      await ProductService.createProduct(shopA_Id, userId, {
        name: 'Samsung Galaxy S24 Ultra',
        sku: 'PHN-SAM-S24U',
        category: 'Smartphones',
        brand: 'Samsung',
        sellingPrice: 12990000,
        hasVariants: false,
      });

      await ProductService.createProduct(shopA_Id, userId, {
        name: 'Sony WH-1000XM5 Headphones',
        sku: 'AUD-SNY-XM5',
        category: 'Audio',
        brand: 'Sony',
        sellingPrice: 2999000,
        hasVariants: false,
      });
    });

    it('5.1 should filter products by category', async () => {
      const result = await ProductService.listProducts(shopA_Id, { category: 'Smartphones' });
      expect(result.products.length).toBeGreaterThanOrEqual(2);
      expect(result.products.every((p) => p.category === 'Smartphones')).toBe(true);
    });

    it('5.2 should filter products by brand', async () => {
      const result = await ProductService.listProducts(shopA_Id, { brand: 'Sony' });
      expect(result.products.length).toBeGreaterThanOrEqual(1);
      expect(result.products.every((p) => p.brand === 'Sony')).toBe(true);
    });

    it('5.3 should perform case-insensitive regex search by name, SKU, or barcode', async () => {
      const searchByName = await ProductService.listProducts(shopA_Id, { search: 'Galaxy' });
      expect(searchByName.products.length).toBeGreaterThanOrEqual(1);
      expect(searchByName.products.some((p) => p.name.includes('Galaxy'))).toBe(true);

      const searchBySku = await ProductService.listProducts(shopA_Id, { search: 'PHN-APL' });
      expect(searchBySku.products.length).toBeGreaterThanOrEqual(1);
      expect(searchBySku.products.some((p) => p.sku === 'PHN-APL-15PM')).toBe(true);
    });

    it('5.4 should support paginated results with totalPages calculation', async () => {
      const page1 = await ProductService.listProducts(shopA_Id, { page: 1, limit: 2 });
      expect(page1.products).toHaveLength(2);
      expect(page1.page).toBe(1);
      expect(page1.limit).toBe(2);
      expect(page1.totalPages).toBeGreaterThanOrEqual(2);

      const page2 = await ProductService.listProducts(shopA_Id, { page: 2, limit: 2 });
      expect(page2.page).toBe(2);
      // Different items on page 2
      expect(page1.products[0]._id.equals(page2.products[0]._id)).toBe(false);
    });
  });

  describe('6. Cross-Shop Access Security via Service API', () => {
    it('6.1 should prevent fetching or updating another shop’s product', async () => {
      const productInA = await ProductService.createProduct(shopA_Id, userId, {
        name: 'Shop A Secret Product',
        sellingPrice: 10000,
        hasVariants: false,
      });

      // Attempt getProduct from Shop B
      await expect(
        ProductService.getProduct(shopB_Id, productInA._id.toHexString())
      ).rejects.toThrow('Product not found');

      // Attempt updateProduct from Shop B
      await expect(
        ProductService.updateProduct(shopB_Id, productInA._id.toHexString(), userId, {
          name: 'Hacked Name',
        })
      ).rejects.toThrow('Product not found');

      // Attempt archiveProduct from Shop B
      await expect(
        ProductService.archiveProduct(shopB_Id, productInA._id.toHexString(), userId)
      ).rejects.toThrow('Product not found');

      // Attempt addVariant from Shop B
      await expect(
        ProductService.addVariant(shopB_Id, productInA._id.toHexString(), userId, {
          name: 'Hacked Variant',
          sellingPrice: 10000,
        })
      ).rejects.toThrow('Product not found');
    });
  });
});
