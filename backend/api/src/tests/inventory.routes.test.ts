import 'dotenv/config';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import mongoose from 'mongoose';
import express from 'express';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import helmet from 'helmet';
import jwt from 'jsonwebtoken';

import apiRouter from '../routes/index.js';
import { notFoundHandler, errorHandler } from '../middleware/error.middleware.js';
import { User } from '../models/user.model.js';
import { Shop } from '../models/shop.model.js';
import { ShopMembership } from '../models/shop-membership.model.js';
import { Product } from '../models/product.model.js';
import { SkuRegistry } from '../models/sku-registry.model.js';
import { BarcodeRegistry } from '../models/barcode-registry.model.js';
import { Inventory } from '../models/inventory.model.js';
import { StockMovement } from '../models/stock-movement.model.js';
import * as ProductService from '../services/product.service.js';

function createApp() {
  const app = express();
  app.use(helmet());
  app.use(cors());
  app.use(express.json());
  app.use(cookieParser());
  app.use('/api/v1', apiRouter);
  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}

const TEST_URI = process.env.MONGODB_TEST_URI;
const describeSuite = TEST_URI ? describe : describe.skip;

describeSuite('Inventory Routes & Mounting Integration Tests (Step 4.3)', () => {
  let app: express.Express;

  let ownerToken: string;
  let cashierToken: string;
  let managerToken: string;
  let staffToken: string;
  let shopBUserToken: string;

  let shopAId: string;
  let shopBId: string;

  let ownerUser: any;
  let cashierUser: any;
  let managerUser: any;
  let staffUser: any;
  let shopBUser: any;

  let testProduct1Id: string;
  let lowStockProductId: string;
  let variantProductId: string;
  let variant1Id: string;
  let archivedProductId: string;

  beforeAll(async () => {
    if (!TEST_URI) return;
    const t0 = Date.now();
    await mongoose.connect(TEST_URI);

    app = createApp();

    const jwtSecret = process.env.JWT_ACCESS_SECRET!;

    // 1. Create Owner User & Shop A
    ownerUser = await User.create({
      fullName: 'Inventory Owner',
      email: `inv-owner-${Date.now()}@test.com`,
      passwordHash: 'dummyHash',
      status: 'active',
    });

    const shopA = await Shop.create({
      name: 'Smart Retailers A',
      slug: `retailers-a-${Date.now()}`,
      currency: 'INR',
      status: 'active',
    });
    shopAId = shopA._id.toHexString();

    await ShopMembership.create({
      userId: ownerUser._id,
      shopId: shopA._id,
      role: 'owner',
      status: 'active',
    });

    ownerToken = jwt.sign({ sub: ownerUser._id.toHexString() }, jwtSecret, { expiresIn: '1h' });

    // 2. Create Cashier User in Shop A
    cashierUser = await User.create({
      fullName: 'Inventory Cashier',
      email: `inv-cashier-${Date.now()}@test.com`,
      passwordHash: 'dummyHash',
      status: 'active',
    });

    await ShopMembership.create({
      userId: cashierUser._id,
      shopId: shopA._id,
      role: 'cashier',
      status: 'active',
    });

    cashierToken = jwt.sign({ sub: cashierUser._id.toHexString() }, jwtSecret, { expiresIn: '1h' });

    // 3. Create Manager User in Shop A
    managerUser = await User.create({
      fullName: 'Inventory Manager',
      email: `inv-manager-${Date.now()}@test.com`,
      passwordHash: 'dummyHash',
      status: 'active',
    });

    await ShopMembership.create({
      userId: managerUser._id,
      shopId: shopA._id,
      role: 'manager',
      status: 'active',
    });

    managerToken = jwt.sign({ sub: managerUser._id.toHexString() }, jwtSecret, { expiresIn: '1h' });

    // 4. Create Staff User in Shop A
    staffUser = await User.create({
      fullName: 'Inventory Staff',
      email: `inv-staff-${Date.now()}@test.com`,
      passwordHash: 'dummyHash',
      status: 'active',
    });

    await ShopMembership.create({
      userId: staffUser._id,
      shopId: shopA._id,
      role: 'staff',
      status: 'active',
    });

    staffToken = jwt.sign({ sub: staffUser._id.toHexString() }, jwtSecret, { expiresIn: '1h' });

    // 5. Create Shop B and its User
    shopBUser = await User.create({
      fullName: 'Shop B Competitor',
      email: `competitor-${Date.now()}@test.com`,
      passwordHash: 'dummyHash',
      status: 'active',
    });

    const shopB = await Shop.create({
      name: 'Competitor Mobile B',
      slug: `competitor-b-${Date.now()}`,
      currency: 'INR',
      status: 'active',
    });
    shopBId = shopB._id.toHexString();

    await ShopMembership.create({
      userId: shopBUser._id,
      shopId: shopB._id,
      role: 'owner',
      status: 'active',
    });

    shopBUserToken = jwt.sign({ sub: shopBUser._id.toHexString() }, jwtSecret, { expiresIn: '1h' });

    // 6. Seed Products in Shop A
    const p1 = await ProductService.createProduct(shopAId, ownerUser._id.toHexString(), {
      name: 'USB-C Charging Cable',
      sku: 'CBL-USBC-01',
      sellingPrice: 29900,
      hasVariants: false,
      openingQuantity: 40,
    });
    testProduct1Id = p1._id.toHexString();

    const p2 = await ProductService.createProduct(shopAId, ownerUser._id.toHexString(), {
      name: 'Wireless Gaming Mouse',
      sku: 'MOU-WL-GM01',
      sellingPrice: 149900,
      lowStockThreshold: 10,
      hasVariants: false,
      openingQuantity: 4, // 4 <= 10 -> Low stock
    });
    lowStockProductId = p2._id.toHexString();

    const pVariant = await ProductService.createProduct(shopAId, ownerUser._id.toHexString(), {
      name: 'Tough Armor Case',
      sku: 'CAS-TGH-01',
      sellingPrice: 79900,
      hasVariants: true,
      variants: [
        { name: 'Black Matte', sku: 'CAS-TGH-BLK', sellingPrice: 79900, openingQuantity: 25 },
        { name: 'Navy Blue', sku: 'CAS-TGH-NVY', sellingPrice: 79900, openingQuantity: 30 },
      ],
    });
    variantProductId = pVariant._id.toHexString();
    variant1Id = pVariant.variants[0]._id.toHexString();

    const pArchived = await ProductService.createProduct(shopAId, ownerUser._id.toHexString(), {
      name: 'Obsolete Power Bank',
      sku: 'PWR-OBS-01',
      sellingPrice: 99900,
      hasVariants: false,
      openingQuantity: 8,
    });
    archivedProductId = pArchived._id.toHexString();
    await ProductService.archiveProduct(shopAId, archivedProductId, ownerUser._id.toHexString());

    console.log(`[InventoryRoutesTestSetup] Initialized test shops & users in ${Date.now() - t0}ms`);
  }, 60000);

  afterAll(async () => {
    if (mongoose.connection.readyState === 1) {
      const shopIds = [shopAId, shopBId].filter(Boolean);
      await Promise.all([
        Product.deleteMany({ shopId: { $in: shopIds } }),
        SkuRegistry.deleteMany({ shopId: { $in: shopIds } }),
        BarcodeRegistry.deleteMany({ shopId: { $in: shopIds } }),
        Inventory.deleteMany({ shopId: { $in: shopIds } }),
        StockMovement.deleteMany({ shopId: { $in: shopIds } }),
        ShopMembership.deleteMany({ shopId: { $in: shopIds } }),
        Shop.deleteMany({ _id: { $in: shopIds } }),
        User.deleteMany({
          _id: { $in: [ownerUser?._id, cashierUser?._id, managerUser?._id, staffUser?._id, shopBUser?._id].filter(Boolean) },
        }),
      ]);
    }
  });

  describe('1. Authentication & Security Middleware', () => {
    it('1.1 should reject unauthenticated request with 401', async () => {
      const res = await request(app).get(`/api/v1/shops/${shopAId}/inventory`);
      expect(res.status).toBe(401);
      expect(res.body.success).toBe(false);
    });

    it('1.2 should reject request with invalid bearer token with 401', async () => {
      const res = await request(app)
        .get(`/api/v1/shops/${shopAId}/inventory`)
        .set('Authorization', 'Bearer invalid-token');
      expect(res.status).toBe(401);
      expect(res.body.success).toBe(false);
    });
  });

  describe('2. Multi-Tenant Shop Isolation', () => {
    it('2.1 User of Shop B cannot access Shop A inventory with 403', async () => {
      const res = await request(app)
        .get(`/api/v1/shops/${shopAId}/inventory`)
        .set('Authorization', `Bearer ${shopBUserToken}`);
      expect(res.status).toBe(403);
      expect(res.body.error).toMatch(/Access denied/i);
    });

    it('2.2 User of Shop B cannot adjust stock in Shop A with 403', async () => {
      const res = await request(app)
        .post(`/api/v1/shops/${shopAId}/inventory/adjust`)
        .set('Authorization', `Bearer ${shopBUserToken}`)
        .send({
          productId: testProduct1Id,
          type: 'adjustment_in',
          quantity: 10,
        });
      expect(res.status).toBe(403);
      expect(res.body.error).toMatch(/Access denied/i);
    });

    it('2.3 User of Shop B cannot access Shop A low-stock alerts with 403', async () => {
      const res = await request(app)
        .get(`/api/v1/shops/${shopAId}/inventory/alerts/low-stock`)
        .set('Authorization', `Bearer ${shopBUserToken}`);
      expect(res.status).toBe(403);
      expect(res.body.error).toMatch(/Access denied/i);
    });

    it('2.4 User of Shop B cannot access Shop A stock movements with 403', async () => {
      const res = await request(app)
        .get(`/api/v1/shops/${shopAId}/inventory/movements`)
        .set('Authorization', `Bearer ${shopBUserToken}`);
      expect(res.status).toBe(403);
      expect(res.body.error).toMatch(/Access denied/i);
    });

    it('2.5 User of Shop B cannot access Shop A product inventory snapshot with 403', async () => {
      const res = await request(app)
        .get(`/api/v1/shops/${shopAId}/inventory/${testProduct1Id}`)
        .set('Authorization', `Bearer ${shopBUserToken}`);
      expect(res.status).toBe(403);
      expect(res.body.error).toMatch(/Access denied/i);
    });
  });

  describe('3. RBAC Permission Enforcement', () => {
    it('3.1 Cashier CAN view inventory catalog (inventory:view allowed) with 200', async () => {
      const res = await request(app)
        .get(`/api/v1/shops/${shopAId}/inventory`)
        .set('Authorization', `Bearer ${cashierToken}`);
      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(Array.isArray(res.body.data.items)).toBe(true);
    });

    it('3.2 Cashier CAN view low-stock alerts with 200', async () => {
      const res = await request(app)
        .get(`/api/v1/shops/${shopAId}/inventory/alerts/low-stock`)
        .set('Authorization', `Bearer ${cashierToken}`);
      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(Array.isArray(res.body.data.alerts)).toBe(true);
    });

    it('3.3 Cashier CAN view stock movements history with 200', async () => {
      const res = await request(app)
        .get(`/api/v1/shops/${shopAId}/inventory/movements`)
        .set('Authorization', `Bearer ${cashierToken}`);
      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(Array.isArray(res.body.data.movements)).toBe(true);
    });

    it('3.4 Cashier CANNOT perform manual stock adjustment (lacks inventory:adjust) with 403', async () => {
      const res = await request(app)
        .post(`/api/v1/shops/${shopAId}/inventory/adjust`)
        .set('Authorization', `Bearer ${cashierToken}`)
        .send({
          productId: testProduct1Id,
          type: 'adjustment_in',
          quantity: 5,
        });
      expect(res.status).toBe(403);
      expect(res.body.error).toMatch(/permission/i);
    });

    it('3.5 Owner CAN perform manual stock adjustment (has inventory:adjust) with 200', async () => {
      const res = await request(app)
        .post(`/api/v1/shops/${shopAId}/inventory/adjust`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          productId: testProduct1Id,
          type: 'adjustment_in',
          quantity: 10,
          note: 'Stock audit count verified',
        });
      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.inventory.quantityOnHand).toBe(50); // 40 + 10
      expect(res.body.data.movement.type).toBe('adjustment_in');
    });

    it('3.6 Manager CAN perform manual stock adjustment (has inventory:adjust) with 200', async () => {
      const res = await request(app)
        .post(`/api/v1/shops/${shopAId}/inventory/adjust`)
        .set('Authorization', `Bearer ${managerToken}`)
        .send({
          productId: testProduct1Id,
          type: 'adjustment_in',
          quantity: 5,
          note: 'Manager reconciliation',
        });
      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.inventory.quantityOnHand).toBe(55); // 50 + 5
    });

    it('3.7 Staff CANNOT perform manual stock adjustment (lacks inventory:adjust) with 403', async () => {
      const res = await request(app)
        .post(`/api/v1/shops/${shopAId}/inventory/adjust`)
        .set('Authorization', `Bearer ${staffToken}`)
        .send({
          productId: testProduct1Id,
          type: 'adjustment_in',
          quantity: 5,
        });
      expect(res.status).toBe(403);
      expect(res.body.error).toMatch(/permission/i);
    });

    it('3.8 Staff CAN view inventory catalog (inventory:view allowed) with 200', async () => {
      const res = await request(app)
        .get(`/api/v1/shops/${shopAId}/inventory`)
        .set('Authorization', `Bearer ${staffToken}`);
      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
    });
  });

  describe('4. Parameter & Request Body Validation', () => {
    it('4.1 should reject invalid shopId format with 400', async () => {
      const res = await request(app)
        .get('/api/v1/shops/not-a-valid-id/inventory')
        .set('Authorization', `Bearer ${ownerToken}`);
      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
    });

    it('4.2 should reject invalid productId format on GET /:productId with 400', async () => {
      const res = await request(app)
        .get(`/api/v1/shops/${shopAId}/inventory/not-a-valid-id`)
        .set('Authorization', `Bearer ${ownerToken}`);
      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
    });

    it('4.3 should reject invalid adjustment payload (zero/negative quantity) with 400', async () => {
      const res = await request(app)
        .post(`/api/v1/shops/${shopAId}/inventory/adjust`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          productId: testProduct1Id,
          type: 'adjustment_in',
          quantity: -5,
        });
      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
    });

    it('4.4 should reject unknown query parameters on alerts/low-stock with 400 (.strict enforcement)', async () => {
      const res = await request(app)
        .get(`/api/v1/shops/${shopAId}/inventory/alerts/low-stock?unsupportedFilter=true`)
        .set('Authorization', `Bearer ${ownerToken}`);
      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
    });

    it('4.5 should reject unknown or injected body fields in adjustStock with 400 (.strict enforcement)', async () => {
      const res = await request(app)
        .post(`/api/v1/shops/${shopAId}/inventory/adjust`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          productId: testProduct1Id,
          type: 'adjustment_in',
          quantity: 5,
          quantityOnHand: 9999, // Injected forbidden field
          shopId: shopBId, // Injected tenant mutation attempt
        });
      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
    });

    it('4.6 should reject variantId provided for a non-variant product with 400', async () => {
      const res = await request(app)
        .post(`/api/v1/shops/${shopAId}/inventory/adjust`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          productId: testProduct1Id,
          variantId: new mongoose.Types.ObjectId().toHexString(),
          type: 'adjustment_in',
          quantity: 5,
        });
      expect(res.status).toBe(400);
      expect(res.body.error).toMatch(/cannot be provided for products without variants/i);
    });

    it('4.7 should reject missing variantId for a product with variants with 400', async () => {
      const res = await request(app)
        .post(`/api/v1/shops/${shopAId}/inventory/adjust`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          productId: variantProductId,
          type: 'adjustment_in',
          quantity: 5,
        });
      expect(res.status).toBe(400);
      expect(res.body.error).toMatch(/variantId is required/i);
    });

    it('4.8 should reject non-existent variant ID on a variant product with 404', async () => {
      const res = await request(app)
        .post(`/api/v1/shops/${shopAId}/inventory/adjust`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          productId: variantProductId,
          variantId: new mongoose.Types.ObjectId().toHexString(),
          type: 'adjustment_in',
          quantity: 5,
        });
      expect(res.status).toBe(404);
      expect(res.body.error).toMatch(/Variant not found/i);
    });

    it('4.9 should reject adjustStock for a non-existent productId with 404', async () => {
      const res = await request(app)
        .post(`/api/v1/shops/${shopAId}/inventory/adjust`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          productId: new mongoose.Types.ObjectId().toHexString(),
          type: 'adjustment_in',
          quantity: 5,
        });
      expect(res.status).toBe(404);
      expect(res.body.error).toMatch(/Product not found/i);
    });

    it('4.10 should reject adjustStock on an archived product with 400', async () => {
      const res = await request(app)
        .post(`/api/v1/shops/${shopAId}/inventory/adjust`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          productId: archivedProductId,
          type: 'adjustment_in',
          quantity: 5,
        });
      expect(res.status).toBe(400);
      expect(res.body.error).toMatch(/Cannot adjust stock for an archived product/i);
    });
  });

  describe('5. Stock Operations, Movements & Low-Stock Alerts', () => {
    it('5.1 should perform successful adjustment_out and record negative signed delta (200)', async () => {
      const res = await request(app)
        .post(`/api/v1/shops/${shopAId}/inventory/adjust`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          productId: testProduct1Id,
          type: 'adjustment_out',
          quantity: 15,
          reference: 'AUDIT-DEC-01',
          note: 'Damaged during shelving',
        });
      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.inventory.quantityOnHand).toBe(40); // 55 - 15 = 40
      expect(res.body.data.movement.quantity).toBe(-15);
    });

    it('5.2 should reject adjustment_out exceeding available stock with 409 Conflict', async () => {
      const res = await request(app)
        .post(`/api/v1/shops/${shopAId}/inventory/adjust`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          productId: testProduct1Id,
          type: 'adjustment_out',
          quantity: 100, // Available is 40
        });
      expect(res.status).toBe(409);
      expect(res.body.success).toBe(false);
      expect(res.body.error).toMatch(/Insufficient stock/i);
    });

    it('5.3 should fetch single product inventory details via GET /:productId (200)', async () => {
      const res = await request(app)
        .get(`/api/v1/shops/${shopAId}/inventory/${testProduct1Id}`)
        .set('Authorization', `Bearer ${ownerToken}`);
      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.product._id).toBe(testProduct1Id);
      expect(res.body.data.inventory[0].quantityOnHand).toBe(40);
      expect(res.body.data.inventory[0].availableQuantity).toBe(40);
    });

    it('5.4 should list stock movements with populated audit information (200)', async () => {
      const res = await request(app)
        .get(`/api/v1/shops/${shopAId}/inventory/movements?productId=${testProduct1Id}`)
        .set('Authorization', `Bearer ${ownerToken}`);
      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.movements.length).toBeGreaterThanOrEqual(2);
      expect(res.body.data.movements[0].performedBy.fullName).toBeDefined();
    });

    it('5.5 should list low-stock alerts with accurate deficit calculation (200)', async () => {
      const res = await request(app)
        .get(`/api/v1/shops/${shopAId}/inventory/alerts/low-stock`)
        .set('Authorization', `Bearer ${ownerToken}`);
      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.alerts.length).toBeGreaterThanOrEqual(1);

      const alert = res.body.data.alerts.find((a: any) => a.productId === lowStockProductId);
      expect(alert).toBeDefined();
      expect(alert.productName).toBe('Wireless Gaming Mouse');
      expect(alert.quantityOnHand).toBe(4);
      expect(alert.lowStockThreshold).toBe(10);
      expect(alert.deficit).toBe(6); // 10 - 4 = 6
    });

    it('5.6 should retrieve historical inventory snapshot for an archived product via GET /:productId (200)', async () => {
      const res = await request(app)
        .get(`/api/v1/shops/${shopAId}/inventory/${archivedProductId}`)
        .set('Authorization', `Bearer ${ownerToken}`);
      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.product.status).toBe('archived');
      expect(res.body.data.inventory[0].quantityOnHand).toBe(8);
    });

    it('5.7 should return 409 Conflict when concurrent HTTP adjustment_out requests race for limited stock', async () => {
      // Create product with 10 units
      const flashProd = await ProductService.createProduct(shopAId, ownerUser._id.toHexString(), {
        name: 'Flash Sale Router',
        sku: 'RTR-FLS-01',
        sellingPrice: 499900,
        hasVariants: false,
        openingQuantity: 10,
      });

      // Launch 2 concurrent HTTP POST /adjust requests for 8 units
      const [r1, r2] = await Promise.all([
        request(app)
          .post(`/api/v1/shops/${shopAId}/inventory/adjust`)
          .set('Authorization', `Bearer ${ownerToken}`)
          .send({ productId: flashProd._id.toHexString(), type: 'adjustment_out', quantity: 8 }),
        request(app)
          .post(`/api/v1/shops/${shopAId}/inventory/adjust`)
          .set('Authorization', `Bearer ${ownerToken}`)
          .send({ productId: flashProd._id.toHexString(), type: 'adjustment_out', quantity: 8 }),
      ]);

      const statuses = [r1.status, r2.status];
      expect(statuses).toContain(200);
      expect(statuses).toContain(409);
    });

    it('5.8 should successfully adjust stock on a product variant via HTTP POST /adjust (200)', async () => {
      const res = await request(app)
        .post(`/api/v1/shops/${shopAId}/inventory/adjust`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          productId: variantProductId,
          variantId: variant1Id,
          type: 'adjustment_in',
          quantity: 10,
          note: 'Restocked variant 1',
        });
      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.inventory.quantityOnHand).toBe(35); // 25 + 10
      expect(res.body.data.movement.variantId).toBe(variant1Id);
    });
  });
});
