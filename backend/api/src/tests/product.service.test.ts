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

describeSuite('Product Service Layer (Step 3.1 Tests)', () => {
  const shopA_Id = new mongoose.Types.ObjectId().toHexString();
  const shopB_Id = new mongoose.Types.ObjectId().toHexString();
  const userId = new mongoose.Types.ObjectId().toHexString();

  beforeAll(async () => {
    if (!TEST_URI) return;
    const t0 = Date.now();
    await mongoose.connect(TEST_URI);

    // Clean up test shop data
    await Promise.all([
      Product.deleteMany({ shopId: { $in: [shopA_Id, shopB_Id] } }),
      SkuRegistry.deleteMany({ shopId: { $in: [shopA_Id, shopB_Id] } }),
      BarcodeRegistry.deleteMany({ shopId: { $in: [shopA_Id, shopB_Id] } }),
      Inventory.deleteMany({ shopId: { $in: [shopA_Id, shopB_Id] } }),
      StockMovement.deleteMany({ shopId: { $in: [shopA_Id, shopB_Id] } }),
    ]);

    console.log(`[ProductServiceTestSetup] Ready in ${Date.now() - t0}ms`);
  }, 30000);

  afterAll(async () => {
    if (mongoose.connection.readyState === 1) {
      await Promise.all([
        Product.deleteMany({ shopId: { $in: [shopA_Id, shopB_Id] } }),
        SkuRegistry.deleteMany({ shopId: { $in: [shopA_Id, shopB_Id] } }),
        BarcodeRegistry.deleteMany({ shopId: { $in: [shopA_Id, shopB_Id] } }),
        Inventory.deleteMany({ shopId: { $in: [shopA_Id, shopB_Id] } }),
        StockMovement.deleteMany({ shopId: { $in: [shopA_Id, shopB_Id] } }),
      ]);
    }
  });

  describe('1. Non-Variant Product Creation & Auto-SKU', () => {
    let createdProductId: string;

    it('1.1 should create a product without barcode or SKU, auto-generating SKU and creating inventory', async () => {
      const product = await ProductService.createProduct(shopA_Id, userId, {
        name: 'USB-C Fast Cable 1m',
        sellingPrice: 29900, // ₹299.00
        costPrice: 12000, // ₹120.00
        category: 'Accessories',
        unit: 'pcs',
        hasVariants: false,
        openingQuantity: 25,
      });

      expect(product).toBeDefined();
      expect(product.sku).toMatch(/^USBCFA-[A-Z0-9]+$/);
      expect(product.barcode).toBeUndefined();
      expect(product.status).toBe('active');
      createdProductId = product._id.toHexString();

      // Check SkuRegistry
      const skuEntry = await SkuRegistry.findOne({
        shopId: shopA_Id,
        sku: product.sku,
        productId: product._id,
        variantId: null,
      });
      expect(skuEntry).toBeTruthy();

      // Check Inventory record (should be exactly 1, with variantId: null)
      const inventories = await Inventory.find({
        shopId: shopA_Id,
        productId: product._id,
      }).select('+quantityOnHand +reservedQuantity');
      expect(inventories).toHaveLength(1);
      expect(inventories[0].variantId).toBeNull();
      expect(inventories[0].quantityOnHand).toBe(25);
      expect(inventories[0].reservedQuantity).toBe(0);

      // Check StockMovement (opening movement)
      const movements = await StockMovement.find({
        shopId: shopA_Id,
        productId: product._id,
      });
      expect(movements).toHaveLength(1);
      expect(movements[0].type).toBe('opening');
      expect(movements[0].quantity).toBe(25);
      expect(movements[0].quantityBefore).toBe(0);
      expect(movements[0].quantityAfter).toBe(25);
    });

    it('1.2 should create a product with manual SKU and optional barcode preserving leading zeros', async () => {
      const product = await ProductService.createProduct(shopA_Id, userId, {
        name: 'Tempered Glass Screen Protector',
        sku: 'TG-IP15-PRO',
        barcode: '0890123456789', // preserves leading zero
        sellingPrice: 19900,
        hasVariants: false,
        openingQuantity: 0, // Zero opening quantity
      });

      expect(product.sku).toBe('TG-IP15-PRO');
      expect(product.barcode).toBe('0890123456789');

      // Check BarcodeRegistry
      const barcodeEntry = await BarcodeRegistry.findOne({
        shopId: shopA_Id,
        barcode: '0890123456789',
      });
      expect(barcodeEntry).toBeTruthy();
      expect(barcodeEntry?.productId.equals(product._id)).toBe(true);
      expect(barcodeEntry?.variantId).toBeNull();

      // When openingQuantity is 0, inventory is 0, but no StockMovement record is written
      const movements = await StockMovement.find({
        shopId: shopA_Id,
        productId: product._id,
      });
      expect(movements).toHaveLength(0);
    });

    it('1.3 should reject duplicate SKU in same shop with DUPLICATE_SKU', async () => {
      await expect(
        ProductService.createProduct(shopA_Id, userId, {
          name: 'Conflicting SKU Product',
          sku: 'TG-IP15-PRO', // already taken in shopA
          sellingPrice: 24900,
          hasVariants: false,
        })
      ).rejects.toThrow(/already exists/i);
    });

    it('1.4 should reject duplicate barcode in same shop with DUPLICATE_BARCODE', async () => {
      await expect(
        ProductService.createProduct(shopA_Id, userId, {
          name: 'Conflicting Barcode Product',
          sku: 'NEW-UNIQUE-SKU',
          barcode: '0890123456789', // already taken in shopA
          sellingPrice: 24900,
          hasVariants: false,
        })
      ).rejects.toThrow(/already exists/i);
    });
  });

  describe('2. Multi-Variant Product Creation & Per-Variant Opening Stock', () => {
    let variantProductId: string;

    it('2.1 should create variant product with root SKU reservation and per-variant opening stock', async () => {
      const product = await ProductService.createProduct(shopA_Id, userId, {
        name: 'Samsung 45W Power Adapter',
        sku: 'SAMPWR-45W',
        hasVariants: true,
        variants: [
          {
            name: 'Black / Type-C',
            sku: 'SAMPWR-45W-BLK',
            barcode: '0987654321001',
            costPrice: 150000,
            sellingPrice: 299900,
            attributes: { color: 'Black', port: 'Type-C' },
            openingQuantity: 10,
          },
          {
            name: 'White / Type-C',
            sku: 'SAMPWR-45W-WHT',
            costPrice: 150000,
            sellingPrice: 299900,
            attributes: { color: 'White', port: 'Type-C' },
            openingQuantity: 15,
          },
        ],
      });

      expect(product).toBeDefined();
      expect(product.hasVariants).toBe(true);
      expect(product.variants).toHaveLength(2);
      variantProductId = product._id.toHexString();

      // Root SKU must be reserved in SkuRegistry
      const rootSkuEntry = await SkuRegistry.findOne({
        shopId: shopA_Id,
        sku: 'SAMPWR-45W',
        productId: product._id,
        variantId: null,
      });
      expect(rootSkuEntry).toBeTruthy();

      // Both variant SKUs must be registered in SkuRegistry
      const var1Sku = await SkuRegistry.findOne({
        shopId: shopA_Id,
        sku: 'SAMPWR-45W-BLK',
        productId: product._id,
      });
      expect(var1Sku).toBeTruthy();
      expect(var1Sku?.variantId?.equals(product.variants[0]._id)).toBe(true);

      const var2Sku = await SkuRegistry.findOne({
        shopId: shopA_Id,
        sku: 'SAMPWR-45W-WHT',
        productId: product._id,
      });
      expect(var2Sku).toBeTruthy();

      // Variant Barcode must be registered in BarcodeRegistry
      const var1Barcode = await BarcodeRegistry.findOne({
        shopId: shopA_Id,
        barcode: '0987654321001',
      });
      expect(var1Barcode).toBeTruthy();
      expect(var1Barcode?.variantId?.equals(product.variants[0]._id)).toBe(true);

      // Invariant: No parent inventory record (variantId: null) should exist
      const parentInv = await Inventory.findOne({
        shopId: shopA_Id,
        productId: product._id,
        variantId: null,
      });
      expect(parentInv).toBeNull();

      // Exactly two inventory records must exist, matching the two variants
      const variantInventories = await Inventory.find({
        shopId: shopA_Id,
        productId: product._id,
      }).select('+quantityOnHand');
      expect(variantInventories).toHaveLength(2);

      const blkInv = variantInventories.find((i) => i.variantId?.equals(product.variants[0]._id));
      expect(blkInv?.quantityOnHand).toBe(10);

      const whtInv = variantInventories.find((i) => i.variantId?.equals(product.variants[1]._id));
      expect(whtInv?.quantityOnHand).toBe(15);

      // Two StockMovements of type 'opening' must exist (per-variant opening movements)
      const movements = await StockMovement.find({
        shopId: shopA_Id,
        productId: product._id,
      });
      expect(movements).toHaveLength(2);
      expect(movements.every((m) => m.type === 'opening')).toBe(true);
    });
  });

  describe('3. Product Retrieval & Tenant Isolation', () => {
    it('3.1 getProduct should return product along with variant inventory details', async () => {
      const allProducts = await Product.find({ shopId: shopA_Id, hasVariants: true });
      const targetProduct = allProducts[0];

      const result = await ProductService.getProduct(shopA_Id, targetProduct._id.toHexString());
      expect(result.product._id.equals(targetProduct._id)).toBe(true);
      expect(result.inventory).toHaveLength(2);
      expect(result.inventory[0].availableQuantity).toBeDefined();
    });

    it('3.2 getProduct with different shopId should fail with PRODUCT_NOT_FOUND (Tenant Isolation)', async () => {
      const allProducts = await Product.find({ shopId: shopA_Id });
      const targetProduct = allProducts[0];

      await expect(
        ProductService.getProduct(shopB_Id, targetProduct._id.toHexString())
      ).rejects.toThrow('Product not found');
    });

    it('3.3 listProducts should only return products belonging to the requested shop', async () => {
      const result = await ProductService.listProducts(shopA_Id, { status: 'active' });
      expect(result.products.length).toBeGreaterThan(0);
      expect(result.products.every((p) => p.shopId.equals(new mongoose.Types.ObjectId(shopA_Id)))).toBe(true);

      const resultShopB = await ProductService.listProducts(shopB_Id);
      expect(resultShopB.products).toHaveLength(0);
    });
  });

  describe('4. Product Updates & Variant Management', () => {
    it('4.1 updateProduct should update metadata and re-register SKU if changed', async () => {
      const simpleProducts = await Product.find({ shopId: shopA_Id, hasVariants: false });
      const product = simpleProducts[0];

      const updated = await ProductService.updateProduct(
        shopA_Id,
        product._id.toHexString(),
        userId,
        {
          name: 'Renamed Screen Guard',
          sku: 'NEW-SCREEN-SKU',
        }
      );

      expect(updated.name).toBe('Renamed Screen Guard');
      expect(updated.sku).toBe('NEW-SCREEN-SKU');

      // Old SKU must no longer exist in SkuRegistry
      const oldSku = await SkuRegistry.findOne({ shopId: shopA_Id, sku: product.sku });
      expect(oldSku).toBeNull();

      // New SKU must exist in SkuRegistry
      const newSku = await SkuRegistry.findOne({ shopId: shopA_Id, sku: 'NEW-SCREEN-SKU' });
      expect(newSku).toBeTruthy();
    });

    it('4.2 addVariant should append variant, register its SKU and create its Inventory', async () => {
      const variantProducts = await Product.find({ shopId: shopA_Id, hasVariants: true });
      const product = variantProducts[0];

      const updated = await ProductService.addVariant(
        shopA_Id,
        product._id.toHexString(),
        userId,
        {
          name: 'Blue / Type-C',
          sku: 'SAMPWR-45W-BLU',
          costPrice: 150000,
          sellingPrice: 299900,
          openingQuantity: 8,
        }
      );

      expect(updated.variants).toHaveLength(3);
      const newVariant = updated.variants[2];
      expect(newVariant.name).toBe('Blue / Type-C');

      // Verify SkuRegistry for new variant
      const skuCheck = await SkuRegistry.findOne({
        shopId: shopA_Id,
        sku: 'SAMPWR-45W-BLU',
      });
      expect(skuCheck).toBeTruthy();

      // Verify Inventory record for new variant
      const invCheck = await Inventory.findOne({
        shopId: shopA_Id,
        productId: product._id,
        variantId: newVariant._id,
      }).select('+quantityOnHand');
      expect(invCheck?.quantityOnHand).toBe(8);
    });
  });

  describe('5. Product Archive & SKU/Barcode Release', () => {
    it('5.1 archiveProduct should set status to archived and release all SKUs and barcodes for reuse', async () => {
      const variantProducts = await Product.find({ shopId: shopA_Id, hasVariants: true });
      const product = variantProducts[0];

      const archived = await ProductService.archiveProduct(
        shopA_Id,
        product._id.toHexString(),
        userId
      );

      expect(archived.status).toBe('archived');

      // SkuRegistry records for this product (root and variants) must be deleted
      const skuRecords = await SkuRegistry.find({
        shopId: shopA_Id,
        productId: product._id,
      });
      expect(skuRecords).toHaveLength(0);

      // BarcodeRegistry records must be deleted
      const barcodeRecords = await BarcodeRegistry.find({
        shopId: shopA_Id,
        productId: product._id,
      });
      expect(barcodeRecords).toHaveLength(0);

      // Historical Inventory records must be PRESERVED
      const inventories = await Inventory.find({
        shopId: shopA_Id,
        productId: product._id,
      });
      expect(inventories.length).toBeGreaterThan(0);

      // Historical StockMovements must be PRESERVED
      const movements = await StockMovement.find({
        shopId: shopA_Id,
        productId: product._id,
      });
      expect(movements.length).toBeGreaterThan(0);
    });

    it('5.2 updateProduct on archived product should throw PRODUCT_ARCHIVED error', async () => {
      const archived = await Product.findOne({ shopId: shopA_Id, status: 'archived' });

      await expect(
        ProductService.updateProduct(shopA_Id, archived!._id.toHexString(), userId, {
          name: 'Attempted Update',
        })
      ).rejects.toThrow('Cannot update an archived product');
    });
  });
});
