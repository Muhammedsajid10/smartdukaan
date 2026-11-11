import 'dotenv/config';
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import mongoose from 'mongoose';

import * as ProductService from '../services/product.service.js';
import * as InventoryService from '../services/inventory.service.js';
import { Product } from '../models/product.model.js';
import { SkuRegistry } from '../models/sku-registry.model.js';
import { BarcodeRegistry } from '../models/barcode-registry.model.js';
import { Inventory } from '../models/inventory.model.js';
import { StockMovement } from '../models/stock-movement.model.js';
import { User } from '../models/user.model.js';

const TEST_URI = process.env.MONGODB_TEST_URI;
const describeSuite = TEST_URI ? describe : describe.skip;

describeSuite('Inventory Service Layer (Step 4.1 Tests)', () => {
  const shopA_Id = new mongoose.Types.ObjectId().toHexString();
  const shopB_Id = new mongoose.Types.ObjectId().toHexString();
  const userId = new mongoose.Types.ObjectId().toHexString();

  beforeAll(async () => {
    if (!TEST_URI) return;
    const t0 = Date.now();
    await mongoose.connect(TEST_URI);

    const testShops = [shopA_Id, shopB_Id];
    await Promise.all([
      Product.deleteMany({ shopId: { $in: testShops } }),
      SkuRegistry.deleteMany({ shopId: { $in: testShops } }),
      BarcodeRegistry.deleteMany({ shopId: { $in: testShops } }),
      Inventory.deleteMany({ shopId: { $in: testShops } }),
      StockMovement.deleteMany({ shopId: { $in: testShops } }),
      User.deleteMany({ _id: userId }),
    ]);

    await User.create({
      _id: userId,
      fullName: 'Inventory Manager',
      email: `inv-manager-${Date.now()}@smartdukaan.com`,
      passwordHash: 'dummyHash123',
      status: 'active',
    });

    console.log(`[InventoryServiceTestSetup] Initialized test collections in ${Date.now() - t0}ms`);
  }, 60000);

  afterAll(async () => {
    if (mongoose.connection.readyState === 1) {
      const testShops = [shopA_Id, shopB_Id];
      await Promise.all([
        Product.deleteMany({ shopId: { $in: testShops } }),
        SkuRegistry.deleteMany({ shopId: { $in: testShops } }),
        BarcodeRegistry.deleteMany({ shopId: { $in: testShops } }),
        Inventory.deleteMany({ shopId: { $in: testShops } }),
        StockMovement.deleteMany({ shopId: { $in: testShops } }),
        User.deleteMany({ _id: userId }),
      ]);
    }
  });

  describe('1. Inventory Listing, Pagination, and Search', () => {
    let prod1Id: string;
    let prod2Id: string;
    let archivedProdId: string;

    beforeAll(async () => {
      // 1. Regular non-variant product
      const p1 = await ProductService.createProduct(shopA_Id, userId, {
        name: 'Screen Protector Glass',
        sku: 'ACC-SCR-GLS',
        barcode: '890123400001',
        category: 'Accessories',
        sellingPrice: 19900,
        hasVariants: false,
        openingQuantity: 50,
      });
      prod1Id = p1._id.toHexString();

      // 2. Low-stock product with reservations
      const p2 = await ProductService.createProduct(shopA_Id, userId, {
        name: 'Premium Leather Case',
        sku: 'ACC-LTH-CSE',
        barcode: '890123400002',
        category: 'Accessories',
        sellingPrice: 89900,
        lowStockThreshold: 10,
        hasVariants: false,
        openingQuantity: 12,
      });
      prod2Id = p2._id.toHexString();

      // Reserve 5 units on p2 so availableQuantity becomes 12 - 5 = 7 (<= threshold 10)
      await Inventory.updateOne(
        { shopId: shopA_Id, productId: p2._id },
        { $set: { reservedQuantity: 5 } }
      );

      // 3. Archived product
      const pArchived = await ProductService.createProduct(shopA_Id, userId, {
        name: 'Discontinued Charger',
        sku: 'ACC-CHG-OLD',
        sellingPrice: 49900,
        hasVariants: false,
        openingQuantity: 5,
      });
      archivedProdId = pArchived._id.toHexString();
      await ProductService.archiveProduct(shopA_Id, archivedProdId, userId);
    });

    it('1.1 should list all active inventory items for a shop with product metadata and availableQuantity', async () => {
      const result = await InventoryService.listInventory(shopA_Id);

      expect(result.items.length).toBeGreaterThanOrEqual(2);
      expect(result.total).toBeGreaterThanOrEqual(2);

      const item1 = result.items.find((i) => i.productId.toString() === prod1Id);
      expect(item1).toBeDefined();
      expect(item1?.product.name).toBe('Screen Protector Glass');
      expect(item1?.quantityOnHand).toBe(50);
      expect(item1?.reservedQuantity).toBe(0);
      expect(item1?.availableQuantity).toBe(50);

      const item2 = result.items.find((i) => i.productId.toString() === prod2Id);
      expect(item2).toBeDefined();
      expect(item2?.quantityOnHand).toBe(12);
      expect(item2?.reservedQuantity).toBe(5);
      expect(item2?.availableQuantity).toBe(7);
    });

    it('1.2 should filter low-stock items where availableQuantity <= lowStockThreshold', async () => {
      const result = await InventoryService.listInventory(shopA_Id, { lowStock: true });

      // prod2 (available 7 <= threshold 10) should be included
      const foundP2 = result.items.some((i) => i.productId.toString() === prod2Id);
      expect(foundP2).toBe(true);

      // prod1 (available 50 > threshold 5 default) should NOT be included
      const foundP1 = result.items.some((i) => i.productId.toString() === prod1Id);
      expect(foundP1).toBe(false);
    });

    it('1.3 should search inventory by product name, SKU, or barcode case-insensitively', async () => {
      const byName = await InventoryService.listInventory(shopA_Id, { search: 'leather' });
      expect(byName.items.some((i) => i.productId.toString() === prod2Id)).toBe(true);

      const bySku = await InventoryService.listInventory(shopA_Id, { search: 'SCR-GLS' });
      expect(bySku.items.some((i) => i.productId.toString() === prod1Id)).toBe(true);

      const byBarcode = await InventoryService.listInventory(shopA_Id, { search: '890123400002' });
      expect(byBarcode.items.some((i) => i.productId.toString() === prod2Id)).toBe(true);
    });

    it('1.4 should exclude archived products by default, but allow querying by specific productId for historical audit', async () => {
      // General list: archived product should NOT appear
      const generalList = await InventoryService.listInventory(shopA_Id);
      const hasArchived = generalList.items.some((i) => i.productId.toString() === archivedProdId);
      expect(hasArchived).toBe(false);

      // Specific productId query: archived product inventory IS accessible
      const specificList = await InventoryService.listInventory(shopA_Id, { productId: archivedProdId });
      expect(specificList.items.length).toBe(1);
      expect(specificList.items[0].productId.toString()).toBe(archivedProdId);
      expect(specificList.items[0].product.status).toBe('archived');
    });

    it('1.5 should support pagination with correct page slices and totalPages', async () => {
      const page1 = await InventoryService.listInventory(shopA_Id, { page: 1, limit: 1 });
      expect(page1.items).toHaveLength(1);
      expect(page1.page).toBe(1);
      expect(page1.limit).toBe(1);
      expect(page1.totalPages).toBeGreaterThanOrEqual(2);

      const page2 = await InventoryService.listInventory(shopA_Id, { page: 2, limit: 1 });
      expect(page2.items).toHaveLength(1);
      expect(page2.page).toBe(2);
      expect(page1.items[0]._id.toString()).not.toBe(page2.items[0]._id.toString());
    });
  });

  describe('2. Product Inventory Retrieval (Root & Variants)', () => {
    let nonVariantProductId: string;
    let variantProductId: string;
    let variant1Id: string;
    let variant2Id: string;

    beforeAll(async () => {
      // Non-variant product
      const p1 = await ProductService.createProduct(shopA_Id, userId, {
        name: 'Type-C OTG Adapter',
        sku: 'ACC-OTG-TYPC',
        sellingPrice: 9900,
        hasVariants: false,
        openingQuantity: 40,
      });
      nonVariantProductId = p1._id.toHexString();

      // Variant product
      const p2 = await ProductService.createProduct(shopA_Id, userId, {
        name: 'Silicone Case Series',
        sku: 'ACC-SIL-CASE',
        sellingPrice: 39900,
        hasVariants: true,
        variants: [
          {
            name: 'Midnight Black',
            sku: 'ACC-SIL-BLK',
            sellingPrice: 39900,
            openingQuantity: 15,
          },
          {
            name: 'Pacific Blue',
            sku: 'ACC-SIL-BLU',
            sellingPrice: 39900,
            openingQuantity: 20,
          },
        ],
      });
      variantProductId = p2._id.toHexString();
      variant1Id = p2.variants[0]._id.toHexString();
      variant2Id = p2.variants[1]._id.toHexString();
    });

    it('2.1 getInventoryByProduct should return root inventory for non-variant product with availableQuantity', async () => {
      const details = await InventoryService.getInventoryByProduct(shopA_Id, nonVariantProductId);

      expect(details.product._id.toString()).toBe(nonVariantProductId);
      expect(details.product.hasVariants).toBe(false);
      expect(details.inventory).toHaveLength(1);
      expect(details.inventory[0].variantId).toBeNull();
      expect(details.inventory[0].quantityOnHand).toBe(40);
      expect(details.inventory[0].reservedQuantity).toBe(0);
      expect(details.inventory[0].availableQuantity).toBe(40);
    });

    it('2.2 getInventoryByProduct should return per-variant inventory records with variant metadata', async () => {
      const details = await InventoryService.getInventoryByProduct(shopA_Id, variantProductId);

      expect(details.product._id.toString()).toBe(variantProductId);
      expect(details.product.hasVariants).toBe(true);
      expect(details.inventory).toHaveLength(2);

      const v1 = details.inventory.find((i) => i.variantId?.toString() === variant1Id);
      expect(v1).toBeDefined();
      expect(v1?.variantName).toBe('Midnight Black');
      expect(v1?.variantSku).toBe('ACC-SIL-BLK');
      expect(v1?.quantityOnHand).toBe(15);
      expect(v1?.availableQuantity).toBe(15);

      const v2 = details.inventory.find((i) => i.variantId?.toString() === variant2Id);
      expect(v2).toBeDefined();
      expect(v2?.variantName).toBe('Pacific Blue');
      expect(v2?.variantSku).toBe('ACC-SIL-BLU');
      expect(v2?.quantityOnHand).toBe(20);
      expect(v2?.availableQuantity).toBe(20);
    });

    it('2.3 getInventoryByProduct should throw PRODUCT_NOT_FOUND for unknown product or cross-shop access', async () => {
      const unknownId = new mongoose.Types.ObjectId().toHexString();
      await expect(
        InventoryService.getInventoryByProduct(shopA_Id, unknownId)
      ).rejects.toThrow(/Product not found/i);

      // Attempt reading Shop A product using Shop B context
      await expect(
        InventoryService.getInventoryByProduct(shopB_Id, nonVariantProductId)
      ).rejects.toThrow(/Product not found/i);
    });
  });

  describe('3. Manual Stock Adjustments (adjustStock)', () => {
    let testProductId: string;
    let variantProductId: string;
    let varAId: string;
    let archivedProductId: string;

    beforeAll(async () => {
      const p = await ProductService.createProduct(shopA_Id, userId, {
        name: 'Wireless Earbuds TWS',
        sku: 'AUD-EAR-TWS',
        sellingPrice: 199900,
        hasVariants: false,
        openingQuantity: 30,
      });
      testProductId = p._id.toHexString();

      const vp = await ProductService.createProduct(shopA_Id, userId, {
        name: 'Smart Watch Strap',
        sku: 'WCH-STP-PRO',
        sellingPrice: 59900,
        hasVariants: true,
        variants: [
          {
            name: 'Orange Sport',
            sku: 'WCH-STP-ORG',
            sellingPrice: 59900,
            openingQuantity: 10,
          },
        ],
      });
      variantProductId = vp._id.toHexString();
      varAId = vp.variants[0]._id.toHexString();

      const arch = await ProductService.createProduct(shopA_Id, userId, {
        name: 'Old Battery Pack',
        sku: 'PWR-BAT-OLD',
        sellingPrice: 99900,
        hasVariants: false,
        openingQuantity: 10,
      });
      archivedProductId = arch._id.toHexString();
      await ProductService.archiveProduct(shopA_Id, archivedProductId, userId);
    });

    it('3.1 adjustment_in should atomically increment stock and record StockMovement audit record', async () => {
      const result = await InventoryService.adjustStock(shopA_Id, userId, {
        productId: testProductId,
        type: 'adjustment_in',
        quantity: 15,
        reference: 'ADJ-PO-101',
        note: 'Found extra inventory during physical audit',
      });

      expect(result.inventory.quantityOnHand).toBe(45); // 30 + 15
      expect(result.movement).toBeDefined();
      expect(result.movement.type).toBe('adjustment_in');
      expect(result.movement.quantity).toBe(15);
      expect(result.movement.quantityBefore).toBe(30);
      expect(result.movement.quantityAfter).toBe(45);
      expect(result.movement.reference).toBe('ADJ-PO-101');
      expect(result.movement.note).toBe('Found extra inventory during physical audit');
      expect(result.movement.performedBy.toString()).toBe(userId);
    });

    it('3.2 adjustment_out should atomically decrement stock and record signed negative quantity delta in movement', async () => {
      const result = await InventoryService.adjustStock(shopA_Id, userId, {
        productId: testProductId,
        type: 'adjustment_out',
        quantity: 10,
        reference: 'ADJ-DMG-001',
        note: 'Damaged packaging during transit',
      });

      expect(result.inventory.quantityOnHand).toBe(35); // 45 - 10
      expect(result.movement.type).toBe('adjustment_out');
      expect(result.movement.quantity).toBe(-10); // Signed negative delta
      expect(result.movement.quantityBefore).toBe(45);
      expect(result.movement.quantityAfter).toBe(35);
      expect(result.movement.reference).toBe('ADJ-DMG-001');
    });

    it('3.3 should reject invalid adjustment types (e.g. purchase, opening, sale) with INVALID_ADJUSTMENT_TYPE', async () => {
      await expect(
        InventoryService.adjustStock(shopA_Id, userId, {
          productId: testProductId,
          type: 'purchase' as any,
          quantity: 10,
        })
      ).rejects.toThrow(/Manual adjustments only allow 'adjustment_in' or 'adjustment_out'/i);

      await expect(
        InventoryService.adjustStock(shopA_Id, userId, {
          productId: testProductId,
          type: 'opening' as any,
          quantity: 10,
        })
      ).rejects.toThrow(/Manual adjustments only allow 'adjustment_in' or 'adjustment_out'/i);
    });

    it('3.4 should reject adjustment_out exceeding available quantityOnHand with INSUFFICIENT_STOCK', async () => {
      await expect(
        InventoryService.adjustStock(shopA_Id, userId, {
          productId: testProductId,
          type: 'adjustment_out',
          quantity: 100, // Current stock is 35
        })
      ).rejects.toThrow(/Insufficient stock/i);
    });

    it('3.5 should reject adjustment_out when decrement would breach reservedQuantity', async () => {
      // Set reservedQuantity = 30 on testProductId (quantityOnHand is 35, available is 5)
      await Inventory.updateOne(
        { shopId: shopA_Id, productId: testProductId },
        { $set: { reservedQuantity: 30 } }
      );

      // Decrementing by 10 would leave quantityOnHand = 25 < reservedQuantity 30
      await expect(
        InventoryService.adjustStock(shopA_Id, userId, {
          productId: testProductId,
          type: 'adjustment_out',
          quantity: 10,
        })
      ).rejects.toThrow(/Cannot reduce stock below reserved quantity/i);

      // Reset reservedQuantity back to 0
      await Inventory.updateOne(
        { shopId: shopA_Id, productId: testProductId },
        { $set: { reservedQuantity: 0 } }
      );
    });

    it('3.6 should reject stock adjustment on an archived product with PRODUCT_ARCHIVED', async () => {
      await expect(
        InventoryService.adjustStock(shopA_Id, userId, {
          productId: archivedProductId,
          type: 'adjustment_in',
          quantity: 5,
        })
      ).rejects.toThrow(/Cannot adjust stock for an archived product/i);
    });

    it('3.7 should support variant stock adjustments and validate variant requirements', async () => {
      // 1. Missing variantId on product with variants -> INVALID_VARIANT
      await expect(
        InventoryService.adjustStock(shopA_Id, userId, {
          productId: variantProductId,
          type: 'adjustment_in',
          quantity: 5,
        })
      ).rejects.toThrow(/variantId is required/i);

      // 2. Supplying variantId on product without variants -> INVALID_VARIANT
      await expect(
        InventoryService.adjustStock(shopA_Id, userId, {
          productId: testProductId,
          variantId: varAId,
          type: 'adjustment_in',
          quantity: 5,
        })
      ).rejects.toThrow(/cannot be provided for products without variants/i);

      // 3. Valid variant adjustment
      const varResult = await InventoryService.adjustStock(shopA_Id, userId, {
        productId: variantProductId,
        variantId: varAId,
        type: 'adjustment_in',
        quantity: 5,
      });

      expect(varResult.inventory.quantityOnHand).toBe(15); // 10 + 5
      expect(varResult.movement.variantId?.toString()).toBe(varAId);
    });

    it('3.8 should enforce tenant isolation during adjustment (cannot adjust another shop’s product)', async () => {
      await expect(
        InventoryService.adjustStock(shopB_Id, userId, {
          productId: testProductId,
          type: 'adjustment_in',
          quantity: 5,
        })
      ).rejects.toThrow(/Product not found in this shop/i);
    });

    it('3.9 should reject adjusting with non-existent or foreign variant ID on a variant product with VARIANT_NOT_FOUND', async () => {
      const foreignVariantId = new mongoose.Types.ObjectId().toHexString();
      await expect(
        InventoryService.adjustStock(shopA_Id, userId, {
          productId: variantProductId,
          variantId: foreignVariantId,
          type: 'adjustment_in',
          quantity: 5,
        })
      ).rejects.toThrow(/Variant not found on product/i);
    });

    it('3.10 should throw INVENTORY_NOT_FOUND if the inventory record is missing', async () => {
      // Create a temporary product and manually delete its inventory record
      const ghostProd = await ProductService.createProduct(shopA_Id, userId, {
        name: 'Ghost Item',
        sku: 'GHO-ITM-01',
        sellingPrice: 10000,
        hasVariants: false,
        openingQuantity: 5,
      });
      await Inventory.deleteOne({ shopId: shopA_Id, productId: ghostProd._id });

      await expect(
        InventoryService.adjustStock(shopA_Id, userId, {
          productId: ghostProd._id.toHexString(),
          type: 'adjustment_in',
          quantity: 5,
        })
      ).rejects.toThrow(/Inventory record not found/i);
    });

    it('3.11 adjusting one variant must not modify another variant’s inventory', async () => {
      const multiVar = await ProductService.createProduct(shopA_Id, userId, {
        name: 'Dual Variant Phone Case',
        sku: 'CAS-DL-VAR',
        sellingPrice: 49900,
        hasVariants: true,
        variants: [
          { name: 'Red', sku: 'CAS-DL-RED', sellingPrice: 49900, openingQuantity: 10 },
          { name: 'Green', sku: 'CAS-DL-GRN', sellingPrice: 49900, openingQuantity: 20 },
        ],
      });

      const redId = multiVar.variants[0]._id.toHexString();
      const greenId = multiVar.variants[1]._id.toHexString();

      // Adjust Red variant (+5)
      await InventoryService.adjustStock(shopA_Id, userId, {
        productId: multiVar._id.toHexString(),
        variantId: redId,
        type: 'adjustment_in',
        quantity: 5,
      });

      // Verify Red is 15, Green is still 20
      const redInv = await Inventory.findOne({ shopId: shopA_Id, productId: multiVar._id, variantId: redId }).select('+quantityOnHand');
      const greenInv = await Inventory.findOne({ shopId: shopA_Id, productId: multiVar._id, variantId: greenId }).select('+quantityOnHand');

      expect(redInv?.quantityOnHand).toBe(15);
      expect(greenInv?.quantityOnHand).toBe(20);
    });
  });

  describe('4. Concurrency & Transactional Atomicity', () => {
    it('4.1 should handle concurrent adjustment_out requests: only legitimate stock is dispensed', async () => {
      // Create product with exactly 10 units
      const concProd = await ProductService.createProduct(shopA_Id, userId, {
        name: 'Limited Flash Item',
        sku: 'LTD-FLS-10',
        sellingPrice: 100000,
        hasVariants: false,
        openingQuantity: 10,
      });
      const concProdId = concProd._id.toHexString();

      // Launch two concurrent requests each trying to adjust_out 8 units (total 16 requested, only 10 available)
      const [res1, res2] = await Promise.allSettled([
        InventoryService.adjustStock(shopA_Id, userId, {
          productId: concProdId,
          type: 'adjustment_out',
          quantity: 8,
        }),
        InventoryService.adjustStock(shopA_Id, userId, {
          productId: concProdId,
          type: 'adjustment_out',
          quantity: 8,
        }),
      ]);

      const fulfilled = [res1, res2].filter((r) => r.status === 'fulfilled');
      const rejected = [res1, res2].filter((r) => r.status === 'rejected');

      // Exactly one must succeed, one must fail
      expect(fulfilled).toHaveLength(1);
      expect(rejected).toHaveLength(1);

      const rejectedReason = (rejected[0] as PromiseRejectedResult).reason;
      expect(['INSUFFICIENT_STOCK', 'CONCURRENT_MODIFICATION']).toContain(rejectedReason.code);

      // Verify the resulting inventory in database is exactly 10 - 8 = 2
      const invCheck = await Inventory.findOne({ shopId: shopA_Id, productId: concProd._id }).select('+quantityOnHand');
      expect(invCheck?.quantityOnHand).toBe(2);
    });

    it('4.2 should atomically roll back inventory changes if StockMovement creation fails', async () => {
      const rollbackProd = await ProductService.createProduct(shopA_Id, userId, {
        name: 'Rollback Invariant Product',
        sku: 'RBK-INV-001',
        sellingPrice: 20000,
        hasVariants: false,
        openingQuantity: 25,
      });
      const rollbackProdId = rollbackProd._id.toHexString();

      // Spy on StockMovement.create to simulate an audit ledger write crash
      const createSpy = vi.spyOn(StockMovement, 'create').mockImplementationOnce(async () => {
        throw new Error('Simulated database crash during StockMovement audit write');
      });

      // Attempt adjustment_in of 15 units
      await expect(
        InventoryService.adjustStock(shopA_Id, userId, {
          productId: rollbackProdId,
          type: 'adjustment_in',
          quantity: 15,
        })
      ).rejects.toThrow(/Simulated database crash/i);

      createSpy.mockRestore();

      // Assert Inventory was fully rolled back to 25 (NOT 40)
      const invAfter = await Inventory.findOne({ shopId: shopA_Id, productId: rollbackProd._id }).select('+quantityOnHand');
      expect(invAfter?.quantityOnHand).toBe(25);

      // Assert no orphaned StockMovement was created
      const movements = await StockMovement.find({
        shopId: shopA_Id,
        productId: rollbackProd._id,
        type: 'adjustment_in',
      });
      expect(movements).toHaveLength(0);
    });

    it('4.3 should handle multi-request concurrent stock depletion without negative stock or lost updates', async () => {
      const limitedItem = await ProductService.createProduct(shopA_Id, userId, {
        name: 'Triple Contest Item',
        sku: 'TRP-CNT-20',
        sellingPrice: 50000,
        hasVariants: false,
        openingQuantity: 20,
      });
      const itemId = limitedItem._id.toHexString();

      // Launch 3 concurrent requests each attempting to take 10 units (total 30 requested, 20 in stock)
      const results = await Promise.allSettled([
        InventoryService.adjustStock(shopA_Id, userId, { productId: itemId, type: 'adjustment_out', quantity: 10 }),
        InventoryService.adjustStock(shopA_Id, userId, { productId: itemId, type: 'adjustment_out', quantity: 10 }),
        InventoryService.adjustStock(shopA_Id, userId, { productId: itemId, type: 'adjustment_out', quantity: 10 }),
      ]);

      const fulfilled = results.filter((r) => r.status === 'fulfilled');
      const rejected = results.filter((r) => r.status === 'rejected');

      // Exactly 2 must succeed, 1 must fail
      expect(fulfilled).toHaveLength(2);
      expect(rejected).toHaveLength(1);

      // Final inventory must be exactly 0 (20 - 10 - 10 = 0), never negative
      const finalInv = await Inventory.findOne({ shopId: shopA_Id, productId: limitedItem._id }).select('+quantityOnHand');
      expect(finalInv?.quantityOnHand).toBe(0);

      // Exactly 2 adjustment_out movements should exist
      const outMovements = await StockMovement.find({ shopId: shopA_Id, productId: limitedItem._id, type: 'adjustment_out' });
      expect(outMovements).toHaveLength(2);
    });
  });

  describe('5. Stock Movement Ledger & Low-Stock Alerts', () => {
    let alertProdId: string;

    beforeAll(async () => {
      const p = await ProductService.createProduct(shopA_Id, userId, {
        name: 'Low Stock Cable Test',
        sku: 'CBL-LOW-TEST',
        sellingPrice: 15000,
        lowStockThreshold: 8,
        hasVariants: false,
        openingQuantity: 3, // 3 <= 8 -> low stock
      });
      alertProdId = p._id.toHexString();
    });

    it('5.1 listStockMovements should return paginated movements with accurate metadata and user info', async () => {
      const movementsResult = await InventoryService.listStockMovements(shopA_Id, {
        page: 1,
        limit: 10,
      });

      expect(movementsResult.movements.length).toBeGreaterThanOrEqual(1);
      expect(movementsResult.total).toBeGreaterThanOrEqual(1);
      expect(movementsResult.page).toBe(1);

      // Verify movement has populated fields
      const m = movementsResult.movements[0];
      expect(m.quantity).toBeDefined();
      expect(m.quantityBefore).toBeDefined();
      expect(m.quantityAfter).toBeDefined();
    });

    it('5.2 getLowStockAlerts should detect active items below threshold with calculated deficit', async () => {
      const alertsResult = await InventoryService.getLowStockAlerts(shopA_Id);

      expect(alertsResult.alerts.length).toBeGreaterThanOrEqual(1);
      const alert = alertsResult.alerts.find((a) => a.productId.toString() === alertProdId);

      expect(alert).toBeDefined();
      expect(alert?.productName).toBe('Low Stock Cable Test');
      expect(alert?.lowStockThreshold).toBe(8);
      expect(alert?.quantityOnHand).toBe(3);
      expect(alert?.availableQuantity).toBe(3);
      expect(alert?.deficit).toBe(5); // 8 - 3 = 5
    });

    it('5.3 getLowStockAlerts should evaluate variant products per-variant and populate variant metadata', async () => {
      const variantAlertProd = await ProductService.createProduct(shopA_Id, userId, {
        name: 'Multi-Variant Alert Test',
        sku: 'ALR-VAR-001',
        sellingPrice: 20000,
        lowStockThreshold: 10,
        hasVariants: true,
        variants: [
          { name: 'Low Stock Variant A', sku: 'ALR-V1-SKU', sellingPrice: 20000, openingQuantity: 2 }, // 2 <= 10 -> alert
          { name: 'Abundant Variant B', sku: 'ALR-V2-SKU', sellingPrice: 20000, openingQuantity: 30 }, // 30 > 10 -> no alert
        ],
      });

      const alertsResult = await InventoryService.getLowStockAlerts(shopA_Id);

      const varAAlert = alertsResult.alerts.find((a) => a.variantSku === 'ALR-V1-SKU');
      expect(varAAlert).toBeDefined();
      expect(varAAlert?.variantName).toBe('Low Stock Variant A');
      expect(varAAlert?.quantityOnHand).toBe(2);
      expect(varAAlert?.deficit).toBe(8); // 10 - 2 = 8

      const varBAlert = alertsResult.alerts.find((a) => a.variantSku === 'ALR-V2-SKU');
      expect(varBAlert).toBeUndefined();
    });

    it('5.4 getLowStockAlerts should immediately exclude archived products', async () => {
      const toArchiveProd = await ProductService.createProduct(shopA_Id, userId, {
        name: 'Temporary Low Stock Product',
        sku: 'TMP-LOW-ARC',
        sellingPrice: 10000,
        lowStockThreshold: 10,
        hasVariants: false,
        openingQuantity: 1, // 1 <= 10 -> alert
      });

      // Verify it appears before archiving
      const beforeAlerts = await InventoryService.getLowStockAlerts(shopA_Id);
      expect(beforeAlerts.alerts.some((a) => a.productId.toString() === toArchiveProd._id.toHexString())).toBe(true);

      // Archive it
      await ProductService.archiveProduct(shopA_Id, toArchiveProd._id.toHexString(), userId);

      // Verify it is excluded after archiving
      const afterAlerts = await InventoryService.getLowStockAlerts(shopA_Id);
      expect(afterAlerts.alerts.some((a) => a.productId.toString() === toArchiveProd._id.toHexString())).toBe(false);
    });

    it('5.5 listStockMovements and getLowStockAlerts must enforce strict tenant isolation', async () => {
      const shopBMovements = await InventoryService.listStockMovements(shopB_Id);
      expect(shopBMovements.movements.every((m: any) => m.shopId.toString() === shopB_Id)).toBe(true);

      const shopBAlerts = await InventoryService.getLowStockAlerts(shopB_Id);
      expect(shopBAlerts.alerts).toHaveLength(0);
    });
  });
});
