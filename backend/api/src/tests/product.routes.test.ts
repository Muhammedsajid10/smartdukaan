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

describeSuite('Product Routes & Mounting Integration Tests (Step 3.3)', () => {
  let app: express.Express;

  let ownerToken: string;
  let cashierToken: string;
  let shopBUserToken: string;

  let shopAId: string;
  let shopBId: string;

  let ownerUser: any;
  let cashierUser: any;
  let shopBUser: any;

  beforeAll(async () => {
    if (!TEST_URI) return;
    const t0 = Date.now();
    await mongoose.connect(TEST_URI);

    app = createApp();

    const jwtSecret = process.env.JWT_ACCESS_SECRET!;

    // 1. Create Owner User & Shop A
    ownerUser = await User.create({
      fullName: 'Owner User',
      email: `owner-${Date.now()}@test.com`,
      passwordHash: 'dummyHash',
      status: 'active',
    });

    const shopA = await Shop.create({
      name: 'Electronics Superstore',
      slug: `superstore-${Date.now()}`,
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
      fullName: 'Cashier User',
      email: `cashier-${Date.now()}@test.com`,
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

    // 3. Create Shop B and its User
    shopBUser = await User.create({
      fullName: 'Shop B User',
      email: `shopb-${Date.now()}@test.com`,
      passwordHash: 'dummyHash',
      status: 'active',
    });

    const shopB = await Shop.create({
      name: 'Independent Mobile Hub',
      slug: `mobilehub-${Date.now()}`,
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

    console.log(`[ProductRoutesTestSetup] Initialized test shops & users in ${Date.now() - t0}ms`);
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
          _id: { $in: [ownerUser?._id, cashierUser?._id, shopBUser?._id].filter(Boolean) },
        }),
      ]);
    }
  });

  describe('1. Authentication & Security Middleware', () => {
    it('1.1 should reject request without Authorization header with 401', async () => {
      const res = await request(app).get(`/api/v1/shops/${shopAId}/products`);
      expect(res.status).toBe(401);
      expect(res.body.success).toBe(false);
    });

    it('1.2 should reject request with invalid bearer token with 401', async () => {
      const res = await request(app)
        .get(`/api/v1/shops/${shopAId}/products`)
        .set('Authorization', 'Bearer invalid-token');
      expect(res.status).toBe(401);
      expect(res.body.success).toBe(false);
    });
  });

  describe('2. Parameter & Request Body Validation', () => {
    it('2.1 should reject invalid shopId format with 400', async () => {
      const res = await request(app)
        .get('/api/v1/shops/not-a-valid-id/products')
        .set('Authorization', `Bearer ${ownerToken}`);
      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
    });

    it('2.2 should reject creation with negative or non-integer prices with 400', async () => {
      const res = await request(app)
        .post(`/api/v1/shops/${shopAId}/products`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          name: 'Invalid Price Product',
          sellingPrice: -500, // Invalid negative paise
          hasVariants: false,
        });
      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
    });

    it('2.3 should reject creation with unknown/injected body fields with 400 (.strict enforcement)', async () => {
      const res = await request(app)
        .post(`/api/v1/shops/${shopAId}/products`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          name: 'Tampered Product',
          sellingPrice: 10000,
          hasVariants: false,
          shopId: shopBId, // Injected tenant bypass attempt
          quantityOnHand: 9999, // Injected stock bypass attempt
        });
      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
    });
  });

  describe('3. Multi-Tenant Shop Isolation', () => {
    it('3.1 User of Shop A cannot access Shop B products with 403', async () => {
      const res = await request(app)
        .get(`/api/v1/shops/${shopBId}/products`)
        .set('Authorization', `Bearer ${ownerToken}`); // User from Shop A
      expect(res.status).toBe(403);
      expect(res.body.error).toMatch(/Access denied/i);
    });

    it('3.2 User of Shop A cannot create a product in Shop B with 403', async () => {
      const res = await request(app)
        .post(`/api/v1/shops/${shopBId}/products`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          name: 'Cross Shop Creation Attempt',
          sellingPrice: 19900,
          hasVariants: false,
        });
      expect(res.status).toBe(403);
      expect(res.body.error).toMatch(/Access denied/i);
    });
  });

  describe('4. RBAC Permission Enforcement', () => {
    it('4.1 Cashier CAN view product catalog (inventory:view allowed)', async () => {
      const res = await request(app)
        .get(`/api/v1/shops/${shopAId}/products`)
        .set('Authorization', `Bearer ${cashierToken}`);
      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
    });

    it('4.2 Cashier CANNOT create product (inventory:update required) with 403', async () => {
      const res = await request(app)
        .post(`/api/v1/shops/${shopAId}/products`)
        .set('Authorization', `Bearer ${cashierToken}`)
        .send({
          name: 'Unauthorized Cashier Product',
          sellingPrice: 19900,
          hasVariants: false,
        });
      expect(res.status).toBe(403);
      expect(res.body.error).toMatch(/permission/i);
    });
  });

  describe('5. Complete Product CRUD HTTP Lifecycle', () => {
    let simpleProductId: string;
    let variantProductId: string;
    let newVariantId: string;

    it('5.1 should create a non-variant product with auto-generated SKU via POST (201)', async () => {
      const res = await request(app)
        .post(`/api/v1/shops/${shopAId}/products`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          name: 'Anker USB-C to Lightning Cable',
          sellingPrice: 149900, // ₹1,499.00
          costPrice: 70000,
          category: 'Cables',
          unit: 'pcs',
          hasVariants: false,
          openingQuantity: 20,
        });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.sku).toBeDefined();
      expect(res.body.data.name).toBe('Anker USB-C to Lightning Cable');
      simpleProductId = res.body.data._id;
    });

    it('5.2 should retrieve product details with current inventory via GET (200)', async () => {
      const res = await request(app)
        .get(`/api/v1/shops/${shopAId}/products/${simpleProductId}`)
        .set('Authorization', `Bearer ${ownerToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.product._id).toBe(simpleProductId);
      expect(res.body.data.inventory).toHaveLength(1);
      expect(res.body.data.inventory[0].availableQuantity).toBe(20);
    });

    it('5.3 should list products with search and category filters via GET (200)', async () => {
      const res = await request(app)
        .get(`/api/v1/shops/${shopAId}/products?category=Cables`)
        .set('Authorization', `Bearer ${ownerToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.products.length).toBeGreaterThan(0);
      expect(res.body.data.total).toBeGreaterThan(0);
    });

    it('5.4 should update product metadata via PATCH (200)', async () => {
      const res = await request(app)
        .patch(`/api/v1/shops/${shopAId}/products/${simpleProductId}`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          name: 'Anker PowerLine+ USB-C to Lightning',
          sellingPrice: 159900,
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.name).toBe('Anker PowerLine+ USB-C to Lightning');
      expect(res.body.data.sellingPrice).toBe(159900);
    });

    it('5.5 should create a variant product with per-variant opening stock via POST (201)', async () => {
      const res = await request(app)
        .post(`/api/v1/shops/${shopAId}/products`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          name: 'iPhone 15 Silicon Case',
          sku: 'CASE-IP15-SIL',
          hasVariants: true,
          variants: [
            {
              name: 'Storm Blue',
              sku: 'CASE-IP15-BLU',
              barcode: '0890123450001',
              costPrice: 40000,
              sellingPrice: 89900,
              attributes: { color: 'Blue' },
              openingQuantity: 12,
            },
            {
              name: 'Midnight Black',
              sku: 'CASE-IP15-BLK',
              costPrice: 40000,
              sellingPrice: 89900,
              attributes: { color: 'Black' },
              openingQuantity: 18,
            },
          ],
        });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.variants).toHaveLength(2);
      variantProductId = res.body.data._id;
    });

    it('5.6 should add a new variant via POST /:productId/variants (201)', async () => {
      const res = await request(app)
        .post(`/api/v1/shops/${shopAId}/products/${variantProductId}/variants`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          name: 'Clay White',
          sku: 'CASE-IP15-WHT',
          costPrice: 40000,
          sellingPrice: 89900,
          attributes: { color: 'White' },
          openingQuantity: 6,
        });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.variants).toHaveLength(3);
      newVariantId = res.body.data.variants[2]._id;
    });

    it('5.7 should update a variant via PATCH /:productId/variants/:variantId (200)', async () => {
      const res = await request(app)
        .patch(`/api/v1/shops/${shopAId}/products/${variantProductId}/variants/${newVariantId}`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          name: 'Clay White Matte',
          sellingPrice: 94900,
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      const updatedVariant = res.body.data.variants.find((v: any) => v._id === newVariantId);
      expect(updatedVariant.name).toBe('Clay White Matte');
      expect(updatedVariant.sellingPrice).toBe(94900);
    });

    it('5.8 should reject duplicate barcode with 409 Conflict', async () => {
      const res = await request(app)
        .post(`/api/v1/shops/${shopAId}/products`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          name: 'Duplicate Barcode Product',
          barcode: '0890123450001', // Already taken by Storm Blue variant
          sellingPrice: 19900,
          hasVariants: false,
        });

      expect(res.status).toBe(409);
      expect(res.body.success).toBe(false);
      expect(res.body.error).toMatch(/barcode already exists/i);
    });

    it('5.9 should archive product via PATCH /:productId/archive (200)', async () => {
      const res = await request(app)
        .patch(`/api/v1/shops/${shopAId}/products/${variantProductId}/archive`)
        .set('Authorization', `Bearer ${ownerToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.status).toBe('archived');
    });

    it('5.10 should reject modifying an archived product with 400', async () => {
      const res = await request(app)
        .patch(`/api/v1/shops/${shopAId}/products/${variantProductId}`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          name: 'Attempt to Rename Archived Product',
        });

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.error).toMatch(/archived/i);
    });
  });
});
