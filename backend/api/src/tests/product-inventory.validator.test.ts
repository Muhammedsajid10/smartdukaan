import 'dotenv/config';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import mongoose from 'mongoose';

import {
  createProductSchema,
  updateProductSchema,
  listProductsQuerySchema,
} from '../validators/product.validator.js';
import {
  adjustStockSchema,
  listMovementsQuerySchema,
  listInventoryQuerySchema,
} from '../validators/inventory.validator.js';

import { Product } from '../models/product.model.js';
import { SkuRegistry } from '../models/sku-registry.model.js';
import { BarcodeRegistry } from '../models/barcode-registry.model.js';
import { Inventory } from '../models/inventory.model.js';
import { StockMovement } from '../models/stock-movement.model.js';

const VALID_SHOP_ID = '507f1f77bcf86cd799439011';
const VALID_PRODUCT_ID = '507f1f77bcf86cd799439012';
const VALID_VARIANT_ID = '507f1f77bcf86cd799439013';

describe('Product & Inventory Request Validators', () => {
  describe('1. createProductSchema', () => {
    it('1.1 should accept valid product without barcode or manual SKU (auto-generation allowed)', () => {
      const payload = {
        params: { shopId: VALID_SHOP_ID },
        body: {
          name: 'Fast Charging Cable USB-C 1m',
          sellingPrice: 29900, // ₹299.00 in paise
          costPrice: 12000, // ₹120.00 in paise
          category: 'Cables & Adapters',
          unit: 'pcs',
          openingQuantity: 10,
        },
      };

      const result = createProductSchema.safeParse(payload);
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.body.name).toBe('Fast Charging Cable USB-C 1m');
        expect(result.data.body.sku).toBeUndefined(); // Service will auto-generate
        expect(result.data.body.barcode).toBeUndefined();
        expect(result.data.body.sellingPrice).toBe(29900);
        expect(result.data.body.hasVariants).toBe(false);
      }
    });

    it('1.2 should accept valid product with manual SKU and barcode', () => {
      const payload = {
        params: { shopId: VALID_SHOP_ID },
        body: {
          name: 'iPhone 15 Case Transparent',
          sku: 'CASE-IP15-CLR',
          barcode: '0123456789012', // String preserving leading zero
          sellingPrice: 49900,
          costPrice: 15000,
        },
      };

      const result = createProductSchema.safeParse(payload);
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.body.sku).toBe('CASE-IP15-CLR');
        expect(result.data.body.barcode).toBe('0123456789012');
      }
    });

    it('1.3 should reject negative or non-integer prices (paise enforcement)', () => {
      const negativePrice = {
        params: { shopId: VALID_SHOP_ID },
        body: {
          name: 'Screen Guard',
          sellingPrice: -100,
        },
      };
      expect(createProductSchema.safeParse(negativePrice).success).toBe(false);

      const floatPrice = {
        params: { shopId: VALID_SHOP_ID },
        body: {
          name: 'Screen Guard',
          sellingPrice: 199.99, // Fractional rupee instead of paise
        },
      };
      expect(createProductSchema.safeParse(floatPrice).success).toBe(false);
    });

    it('1.4 should reject unknown or unsafe fields (shopId, createdBy, quantityOnHand in body)', () => {
      const unsafePayload = {
        params: { shopId: VALID_SHOP_ID },
        body: {
          name: 'Tampered Product',
          sellingPrice: 10000,
          shopId: VALID_SHOP_ID, // Untrusted shopId injection attempt
          quantityOnHand: 9999, // Arbitrary stock mutation attempt
          createdBy: VALID_SHOP_ID,
        },
      };

      const result = createProductSchema.safeParse(unsafePayload);
      expect(result.success).toBe(false);
    });

    it('1.5 should reject invalid ObjectId formats', () => {
      const invalidShop = {
        params: { shopId: 'not-a-valid-object-id' },
        body: {
          name: 'Valid Name',
          sellingPrice: 10000,
        },
      };
      expect(createProductSchema.safeParse(invalidShop).success).toBe(false);
    });

    it('1.6 should accept valid variant product and enforce variant invariants', () => {
      const validVariantProduct = {
        params: { shopId: VALID_SHOP_ID },
        body: {
          name: '65W GaN Charger',
          hasVariants: true,
          variants: [
            {
              name: 'White / Type-C',
              sku: 'CHG-65W-WHT',
              sellingPrice: 199900,
              costPrice: 90000,
              attributes: { color: 'White', port: 'Type-C' },
              openingQuantity: 5,
            },
            {
              name: 'Black / Type-C',
              sellingPrice: 199900,
              attributes: { color: 'Black', port: 'Type-C' },
            },
          ],
        },
      };

      const result = createProductSchema.safeParse(validVariantProduct);
      expect(result.success).toBe(true);

      // Should reject hasVariants: true with empty variants array
      const emptyVariants = {
        params: { shopId: VALID_SHOP_ID },
        body: {
          name: '65W GaN Charger',
          hasVariants: true,
          variants: [],
        },
      };
      expect(createProductSchema.safeParse(emptyVariants).success).toBe(false);

      // Should reject hasVariants: false with variants supplied
      const nonVariantWithVariants = {
        params: { shopId: VALID_SHOP_ID },
        body: {
          name: 'Simple Charger',
          sellingPrice: 99900,
          hasVariants: false,
          variants: [
            {
              name: 'Unwanted Variant',
              sellingPrice: 99900,
            },
          ],
        },
      };
      expect(createProductSchema.safeParse(nonVariantWithVariants).success).toBe(false);
    });
  });

  describe('2. updateProductSchema', () => {
    it('2.1 should accept valid partial metadata updates', () => {
      const payload = {
        params: { shopId: VALID_SHOP_ID, productId: VALID_PRODUCT_ID },
        body: {
          name: 'Updated Name',
          sellingPrice: 34900,
        },
      };

      const result = updateProductSchema.safeParse(payload);
      expect(result.success).toBe(true);
    });

    it('2.2 should reject empty update payload', () => {
      const payload = {
        params: { shopId: VALID_SHOP_ID, productId: VALID_PRODUCT_ID },
        body: {},
      };

      expect(updateProductSchema.safeParse(payload).success).toBe(false);
    });

    it('2.3 should reject modifying hasVariants on update (protecting variant integrity)', () => {
      const payload = {
        params: { shopId: VALID_SHOP_ID, productId: VALID_PRODUCT_ID },
        body: {
          hasVariants: true, // Forbidden field
        },
      };

      expect(updateProductSchema.safeParse(payload).success).toBe(false);
    });
  });

  describe('3. adjustStockSchema', () => {
    it('3.1 should accept valid stock adjustment with positive integer quantity', () => {
      const payload = {
        params: { shopId: VALID_SHOP_ID },
        body: {
          productId: VALID_PRODUCT_ID,
          variantId: VALID_VARIANT_ID,
          type: 'adjustment_in',
          quantity: 15,
          reference: 'INV-2026-001',
          note: 'Stock count adjustment',
        },
      };

      const result = adjustStockSchema.safeParse(payload);
      expect(result.success).toBe(true);
    });

    it('3.2 should reject zero or negative quantities (request must specify positive integer)', () => {
      const zeroQty = {
        params: { shopId: VALID_SHOP_ID },
        body: {
          productId: VALID_PRODUCT_ID,
          type: 'adjustment_out',
          quantity: 0,
        },
      };
      expect(adjustStockSchema.safeParse(zeroQty).success).toBe(false);

      const negativeQty = {
        params: { shopId: VALID_SHOP_ID },
        body: {
          productId: VALID_PRODUCT_ID,
          type: 'adjustment_out',
          quantity: -5,
        },
      };
      expect(adjustStockSchema.safeParse(negativeQty).success).toBe(false);
    });

    it('3.3 should reject unknown/unsafe fields in adjustStock body', () => {
      const unsafePayload = {
        params: { shopId: VALID_SHOP_ID },
        body: {
          productId: VALID_PRODUCT_ID,
          type: 'adjustment_in',
          quantity: 10,
          quantityOnHand: 999, // Unsafe direct mutation attempt
          performedBy: VALID_SHOP_ID,
        },
      };

      expect(adjustStockSchema.safeParse(unsafePayload).success).toBe(false);
    });
  });

  describe('4. listMovementsQuerySchema & listInventoryQuerySchema', () => {
    it('4.1 should accept valid date range and reject inverted range (from > to)', () => {
      const validRange = {
        params: { shopId: VALID_SHOP_ID },
        query: {
          from: '2026-11-01',
          to: '2026-11-10T23:59:59Z',
          page: '1',
          limit: '25',
        },
      };
      expect(listMovementsQuerySchema.safeParse(validRange).success).toBe(true);

      const invertedRange = {
        params: { shopId: VALID_SHOP_ID },
        query: {
          from: '2026-11-15',
          to: '2026-11-01',
        },
      };
      expect(listMovementsQuerySchema.safeParse(invertedRange).success).toBe(false);
    });

    it('4.2 should parse inventory query with lowStock boolean transformation', () => {
      const query = {
        params: { shopId: VALID_SHOP_ID },
        query: {
          lowStock: 'true',
          page: '2',
          limit: '50',
        },
      };

      const result = listInventoryQuerySchema.safeParse(query);
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.query?.lowStock).toBe(true);
        expect(result.data.query?.page).toBe(2);
        expect(result.data.query?.limit).toBe(50);
      }
    });
  });
});

const TEST_URI = process.env.MONGODB_TEST_URI;
const describeDbSuite = TEST_URI ? describe : describe.skip;

describeDbSuite('Phase 3 Model Index Verification (Test Database)', () => {
  beforeAll(async () => {
    if (!TEST_URI) return;
    if (mongoose.connection.readyState !== 1) {
      await mongoose.connect(TEST_URI);
    }
  }, 60000);

  afterAll(async () => {
    // Leave connection open or close if needed; existing auth suite handles connection
  });

  it('5.1 SkuRegistry should enforce shop-wide unique index on { shopId, sku }', async () => {
    const indexes = await SkuRegistry.collection.indexes();
    const uniqueSkuIndex = indexes.find(
      (idx) => idx.key.shopId === 1 && idx.key.sku === 1
    );
    expect(uniqueSkuIndex).toBeDefined();
    expect(uniqueSkuIndex?.unique).toBe(true);
  });

  it('5.2 BarcodeRegistry should enforce shop-wide unique index on { shopId, barcode }', async () => {
    const indexes = await BarcodeRegistry.collection.indexes();
    const uniqueBarcodeIndex = indexes.find(
      (idx) => idx.key.shopId === 1 && idx.key.barcode === 1
    );
    expect(uniqueBarcodeIndex).toBeDefined();
    expect(uniqueBarcodeIndex?.unique).toBe(true);
  });

  it('5.3 Inventory should enforce compound unique index on { shopId, productId, variantId }', async () => {
    const indexes = await Inventory.collection.indexes();
    const uniqueInventoryIndex = indexes.find(
      (idx) => idx.key.shopId === 1 && idx.key.productId === 1 && idx.key.variantId === 1
    );
    expect(uniqueInventoryIndex).toBeDefined();
    expect(uniqueInventoryIndex?.unique).toBe(true);
  });

  it('5.4 Product should have lookup and sparse barcode indexes', async () => {
    const indexes = await Product.collection.indexes();
    const barcodeIndex = indexes.find(
      (idx) => idx.key.shopId === 1 && idx.key.barcode === 1
    );
    expect(barcodeIndex).toBeDefined();
    expect(barcodeIndex?.sparse).toBe(true);

    const statusIndex = indexes.find(
      (idx) => idx.key.shopId === 1 && idx.key.status === 1
    );
    expect(statusIndex).toBeDefined();
  });

  it('5.5 StockMovement should have compound audit index on { shopId, createdAt: -1 }', async () => {
    const indexes = await StockMovement.collection.indexes();
    const auditIndex = indexes.find(
      (idx) => idx.key.shopId === 1 && idx.key.createdAt === -1
    );
    expect(auditIndex).toBeDefined();
  });
});
