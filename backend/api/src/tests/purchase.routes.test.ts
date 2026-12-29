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
import { Supplier } from '../models/supplier.model.js';
import { Product } from '../models/product.model.js';
import { Purchase } from '../models/purchase.model.js';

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

describeSuite('Purchase Routes & RBAC Integration Tests (Phase 4B)', () => {
  let app: express.Express;

  let ownerToken: string;
  let adminToken: string;
  let managerToken: string;
  let cashierToken: string;
  let staffToken: string;
  let shopBUserToken: string;

  let shopAId: string;
  let shopBId: string;

  let ownerUser: any;
  let adminUser: any;
  let managerUser: any;
  let cashierUser: any;
  let staffUser: any;
  let shopBUser: any;

  let testSupplierId: string;
  let testProductId: string;

  beforeAll(async () => {
    if (!TEST_URI) return;
    await mongoose.connect(TEST_URI);

    app = createApp();
    const jwtSecret = process.env.JWT_ACCESS_SECRET!;

    // 1. Create Users
    [ownerUser, adminUser, managerUser, cashierUser, staffUser, shopBUser] = await Promise.all([
      User.create({
        fullName: 'Purchase Test Owner',
        email: `po-owner-${Date.now()}@test.com`,
        passwordHash: 'dummyHash',
        status: 'active',
      }),
      User.create({
        fullName: 'Purchase Test Admin',
        email: `po-admin-${Date.now()}@test.com`,
        passwordHash: 'dummyHash',
        status: 'active',
      }),
      User.create({
        fullName: 'Purchase Test Manager',
        email: `po-mgr-${Date.now()}@test.com`,
        passwordHash: 'dummyHash',
        status: 'active',
      }),
      User.create({
        fullName: 'Purchase Test Cashier',
        email: `po-cashier-${Date.now()}@test.com`,
        passwordHash: 'dummyHash',
        status: 'active',
      }),
      User.create({
        fullName: 'Purchase Test Staff',
        email: `po-staff-${Date.now()}@test.com`,
        passwordHash: 'dummyHash',
        status: 'active',
      }),
      User.create({
        fullName: 'Purchase Shop B User',
        email: `po-shopb-${Date.now()}@test.com`,
        passwordHash: 'dummyHash',
        status: 'active',
      }),
    ]);

    // 2. Create Shops
    const [shopA, shopB] = await Promise.all([
      Shop.create({
        name: 'Mobile Hub Kerala',
        slug: `hub-a-${Date.now()}`,
        currency: 'INR',
        status: 'active',
      }),
      Shop.create({
        name: 'Mobile Hub Kochi',
        slug: `hub-b-${Date.now()}`,
        currency: 'INR',
        status: 'active',
      }),
    ]);
    shopAId = shopA._id.toHexString();
    shopBId = shopB._id.toHexString();

    // 3. Create Shop Memberships
    await Promise.all([
      ShopMembership.create({ userId: ownerUser._id, shopId: shopA._id, role: 'owner', status: 'active' }),
      ShopMembership.create({ userId: adminUser._id, shopId: shopA._id, role: 'admin', status: 'active' }),
      ShopMembership.create({ userId: managerUser._id, shopId: shopA._id, role: 'manager', status: 'active' }),
      ShopMembership.create({ userId: cashierUser._id, shopId: shopA._id, role: 'cashier', status: 'active' }),
      ShopMembership.create({ userId: staffUser._id, shopId: shopA._id, role: 'staff', status: 'active' }),
      ShopMembership.create({ userId: shopBUser._id, shopId: shopB._id, role: 'owner', status: 'active' }),
    ]);

    // 4. Generate JWT tokens
    ownerToken = jwt.sign({ sub: ownerUser._id.toHexString() }, jwtSecret, { expiresIn: '1h' });
    adminToken = jwt.sign({ sub: adminUser._id.toHexString() }, jwtSecret, { expiresIn: '1h' });
    managerToken = jwt.sign({ sub: managerUser._id.toHexString() }, jwtSecret, { expiresIn: '1h' });
    cashierToken = jwt.sign({ sub: cashierUser._id.toHexString() }, jwtSecret, { expiresIn: '1h' });
    staffToken = jwt.sign({ sub: staffUser._id.toHexString() }, jwtSecret, { expiresIn: '1h' });
    shopBUserToken = jwt.sign({ sub: shopBUser._id.toHexString() }, jwtSecret, { expiresIn: '1h' });

    // 5. Create Supplier & Product in Shop A
    const sup = await Supplier.create({
      shopId: shopA._id,
      name: 'Calicut Wholesale Parts',
      phone: '+919876543210',
      status: 'active',
      createdBy: ownerUser._id,
      updatedBy: ownerUser._id,
    });
    testSupplierId = sup._id.toHexString();

    const prod = await Product.create({
      shopId: shopA._id,
      name: 'Type-C Braided Cable 1m',
      sku: 'CBL-BRD-001',
      unit: 'pcs',
      costPrice: 80,
      sellingPrice: 199,
      taxRate: 0,
      hasVariants: false,
      variants: [],
      status: 'active',
      lowStockThreshold: 5,
      createdBy: ownerUser._id,
      updatedBy: ownerUser._id,
    });
    testProductId = prod._id.toHexString();
  }, 60000);

  afterAll(async () => {
    if (mongoose.connection.readyState === 1) {
      const testShopIds = [shopAId, shopBId];
      await Promise.all([
        Purchase.deleteMany({ shopId: { $in: testShopIds } }),
        Product.deleteMany({ shopId: { $in: testShopIds } }),
        Supplier.deleteMany({ shopId: { $in: testShopIds } }),
        ShopMembership.deleteMany({ shopId: { $in: testShopIds } }),
        Shop.deleteMany({ _id: { $in: testShopIds } }),
        User.deleteMany({
          _id: {
            $in: [
              ownerUser?._id,
              adminUser?._id,
              managerUser?._id,
              cashierUser?._id,
              staffUser?._id,
              shopBUser?._id,
            ].filter(Boolean),
          },
        }),
      ]);
    }
  });

  describe('1. POST /api/v1/shops/:shopId/purchases (Create Purchase Draft)', () => {
    it('1.1 should allow Owner to create purchase draft (201)', async () => {
      const res = await request(app)
        .post(`/api/v1/shops/${shopAId}/purchases`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          supplierId: testSupplierId,
          invoiceNumber: 'INV-RT-001',
          taxMode: 'exclusive',
          items: [
            {
              productId: testProductId,
              orderedQuantity: 25,
              unitCostPaise: 7500, // ₹75.00
              taxRatePct: 0,
              discountPaise: 0,
            },
          ],
        });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.status).toBe('draft');
      expect(res.body.data.grandTotalPaise).toBe(187500); // 25 * 7500
      expect(res.body.data.payment.status).toBe('unpaid');
    });

    it('1.2 should allow Manager to create purchase draft (201)', async () => {
      const res = await request(app)
        .post(`/api/v1/shops/${shopAId}/purchases`)
        .set('Authorization', `Bearer ${managerToken}`)
        .send({
          supplierId: testSupplierId,
          items: [
            {
              productId: testProductId,
              orderedQuantity: 10,
              unitCostPaise: 7500,
            },
          ],
        });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.status).toBe('draft');
    });

    it('1.3 should reject Cashier with 403 Forbidden (RBAC)', async () => {
      const res = await request(app)
        .post(`/api/v1/shops/${shopAId}/purchases`)
        .set('Authorization', `Bearer ${cashierToken}`)
        .send({
          items: [],
        });

      expect(res.status).toBe(403);
    });

    it('1.4 should reject Staff with 403 Forbidden (RBAC)', async () => {
      const res = await request(app)
        .post(`/api/v1/shops/${shopAId}/purchases`)
        .set('Authorization', `Bearer ${staffToken}`)
        .send({
          items: [],
        });

      expect(res.status).toBe(403);
    });

    it('1.5 should reject unauthenticated request with 401 Unauthorized', async () => {
      const res = await request(app)
        .post(`/api/v1/shops/${shopAId}/purchases`)
        .send({
          items: [],
        });

      expect(res.status).toBe(401);
    });

    it('1.6 should reject invalid line item with 400 Bad Request', async () => {
      const res = await request(app)
        .post(`/api/v1/shops/${shopAId}/purchases`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          items: [
            {
              productId: testProductId,
              orderedQuantity: -5, // Invalid negative qty
              unitCostPaise: 1000,
            },
          ],
        });

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
    });
  });

  describe('2. GET /api/v1/shops/:shopId/purchases (List Purchases)', () => {
    it('2.1 should allow Owner to list purchases (200)', async () => {
      const res = await request(app)
        .get(`/api/v1/shops/${shopAId}/purchases`)
        .set('Authorization', `Bearer ${ownerToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(Array.isArray(res.body.data.purchases)).toBe(true);
      expect(res.body.data.total).toBeDefined();
      expect(res.body.data.page).toBe(1);
    });

    it('2.2 should reject Cashier from listing purchases with 403 Forbidden', async () => {
      const res = await request(app)
        .get(`/api/v1/shops/${shopAId}/purchases`)
        .set('Authorization', `Bearer ${cashierToken}`);

      expect(res.status).toBe(403);
    });

    it('2.3 should reject Shop B user with 403 Forbidden (Tenant Isolation)', async () => {
      const res = await request(app)
        .get(`/api/v1/shops/${shopAId}/purchases`)
        .set('Authorization', `Bearer ${shopBUserToken}`);

      expect(res.status).toBe(403);
    });

    it('2.4 should reject reversed date-only range with 400', async () => {
      const res = await request(app)
        .get(`/api/v1/shops/${shopAId}/purchases?from=2026-12-25&to=2026-12-24`)
        .set('Authorization', `Bearer ${ownerToken}`);

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
    });

    it('2.5 should reject impossible calendar date with 400', async () => {
      const res = await request(app)
        .get(`/api/v1/shops/${shopAId}/purchases?from=2026-02-30`)
        .set('Authorization', `Bearer ${ownerToken}`);

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
    });

    it('2.6 should include the whole date-only end day in the authorized shop timezone (default Asia/Kolkata)', async () => {
      const base = {
        shopId: new mongoose.Types.ObjectId(shopAId),
        status: 'draft' as const,
        taxMode: 'exclusive' as const,
        items: [],
        payment: { status: 'unpaid' as const, paidAmountPaise: 0 },
        subtotalPaise: 0,
        totalDiscountPaise: 0,
        totalTaxPaise: 0,
        grandTotalPaise: 0,
        createdBy: ownerUser._id,
        updatedBy: ownerUser._id,
      };
      // 2026-12-24 in Asia/Kolkata spans 2026-12-23T18:30Z .. 2026-12-24T18:30Z (exclusive).
      const included = await Purchase.create({ ...base, purchaseDate: new Date('2026-12-24T18:29:59.999Z') });
      const excluded = await Purchase.create({ ...base, purchaseDate: new Date('2026-12-24T18:30:00.000Z') });
      try {
        const res = await request(app)
          .get(`/api/v1/shops/${shopAId}/purchases?from=2026-12-24&to=2026-12-24&limit=100`)
          .set('Authorization', `Bearer ${ownerToken}`);

        expect(res.status).toBe(200);
        const ids = (res.body.data.purchases as Array<{ _id: string }>).map((p) => p._id);
        expect(ids).toContain(included._id.toHexString());
        expect(ids).not.toContain(excluded._id.toHexString());
      } finally {
        await Purchase.deleteMany({ _id: { $in: [included._id, excluded._id] } });
      }
    });

    it('2.7 should propagate an explicit Asia/Dubai shop timezone through the route and ignore a client timezone', async () => {
      const shopC = await Shop.create({
        name: 'Dubai Timezone Purchase Test Shop',
        slug: `dubai-tz-${new mongoose.Types.ObjectId().toHexString()}`,
        currency: 'INR',
        timezone: 'Asia/Dubai',
        status: 'active',
      });
      try {
        await ShopMembership.create({
          userId: ownerUser._id,
          shopId: shopC._id,
          role: 'owner',
          status: 'active',
        });
        const base = {
          shopId: shopC._id,
          status: 'draft' as const,
          taxMode: 'exclusive' as const,
          items: [],
          payment: { status: 'unpaid' as const, paidAmountPaise: 0 },
          subtotalPaise: 0,
          totalDiscountPaise: 0,
          totalTaxPaise: 0,
          grandTotalPaise: 0,
          createdBy: ownerUser._id,
          updatedBy: ownerUser._id,
        };
        // 2026-12-24 in Asia/Dubai spans 2026-12-23T20:00:00.000Z (inclusive)
        // to 2026-12-24T20:00:00.000Z (exclusive).
        const dayStart = await Purchase.create({ ...base, purchaseDate: new Date('2026-12-23T20:00:00.000Z') });
        const lastMs = await Purchase.create({ ...base, purchaseDate: new Date('2026-12-24T19:59:59.999Z') });
        const previousDayLastMs = await Purchase.create({ ...base, purchaseDate: new Date('2026-12-23T19:59:59.999Z') });
        const nextDayStart = await Purchase.create({ ...base, purchaseDate: new Date('2026-12-24T20:00:00.000Z') });

        const res = await request(app)
          .get(`/api/v1/shops/${shopC._id.toHexString()}/purchases?from=2026-12-24&to=2026-12-24&limit=100&timezone=UTC`)
          .set('Authorization', `Bearer ${ownerToken}`);

        expect(res.status).toBe(200);
        const ids = (res.body.data.purchases as Array<{ _id: string }>).map((p) => p._id);
        expect(ids).toContain(dayStart._id.toHexString());
        expect(ids).toContain(lastMs._id.toHexString());
        expect(ids).not.toContain(previousDayLastMs._id.toHexString());
        expect(ids).not.toContain(nextDayStart._id.toHexString());
        expect(res.body.data.total).toBe(2);

        const denied = await request(app)
          .get(`/api/v1/shops/${shopC._id.toHexString()}/purchases?from=2026-12-24&to=2026-12-24`)
          .set('Authorization', `Bearer ${shopBUserToken}`);

        expect(denied.status).toBe(403);
      } finally {
        await Purchase.deleteMany({ shopId: shopC._id });
        await ShopMembership.deleteMany({ shopId: shopC._id });
        await Shop.deleteOne({ _id: shopC._id });
      }
    });
  });

  describe('3. GET /api/v1/shops/:shopId/purchases/:purchaseId (Purchase Details)', () => {
    let testPurchaseId: string;

    beforeAll(async () => {
      const p = await Purchase.create({
        shopId: new mongoose.Types.ObjectId(shopAId),
        status: 'draft',
        taxMode: 'exclusive',
        items: [],
        payment: { status: 'unpaid', paidAmountPaise: 0 },
        subtotalPaise: 0,
        totalDiscountPaise: 0,
        totalTaxPaise: 0,
        grandTotalPaise: 0,
        createdBy: ownerUser._id,
        updatedBy: ownerUser._id,
      });
      testPurchaseId = p._id.toHexString();
    });

    it('3.1 should retrieve purchase details by ID (200)', async () => {
      const res = await request(app)
        .get(`/api/v1/shops/${shopAId}/purchases/${testPurchaseId}`)
        .set('Authorization', `Bearer ${ownerToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data._id).toBe(testPurchaseId);
    });

    it('3.2 should return 404 for non-existent purchase ID', async () => {
      const fakeId = new mongoose.Types.ObjectId().toHexString();
      const res = await request(app)
        .get(`/api/v1/shops/${shopAId}/purchases/${fakeId}`)
        .set('Authorization', `Bearer ${ownerToken}`);

      expect(res.status).toBe(404);
      expect(res.body.success).toBe(false);
    });
  });

  describe('4. PATCH /api/v1/shops/:shopId/purchases/:purchaseId (Update Draft)', () => {
    let editablePurchaseId: string;
    let replacementSupplierId: string;

    beforeAll(async () => {
      const replacementSupplier = await Supplier.create({
        shopId: new mongoose.Types.ObjectId(shopAId),
        name: 'Replacement Route Supplier',
        status: 'active',
        createdBy: ownerUser._id,
        updatedBy: ownerUser._id,
      });
      replacementSupplierId = replacementSupplier._id.toHexString();

      const p = await Purchase.create({
        shopId: new mongoose.Types.ObjectId(shopAId),
        supplierId: new mongoose.Types.ObjectId(testSupplierId),
        supplierName: 'Calicut Wholesale Parts',
        invoiceNumber: 'INV-EDIT-ORIGINAL',
        notes: 'Original route notes',
        status: 'draft',
        taxMode: 'exclusive',
        items: [],
        payment: { status: 'unpaid', paidAmountPaise: 0 },
        subtotalPaise: 0,
        totalDiscountPaise: 0,
        totalTaxPaise: 0,
        grandTotalPaise: 0,
        createdBy: ownerUser._id,
        updatedBy: ownerUser._id,
      });
      editablePurchaseId = p._id.toHexString();
    });

    it('4.1 should update draft header fields (200)', async () => {
      const res = await request(app)
        .patch(`/api/v1/shops/${shopAId}/purchases/${editablePurchaseId}`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          invoiceNumber: 'INV-UPDATED-99',
          notes: 'Updated wholesale order notes',
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.invoiceNumber).toBe('INV-UPDATED-99');
      expect(res.body.data.supplierName).toBe('Calicut Wholesale Parts');
    });

    it('4.2 should reject Cashier with 403 Forbidden', async () => {
      const res = await request(app)
        .patch(`/api/v1/shops/${shopAId}/purchases/${editablePurchaseId}`)
        .set('Authorization', `Bearer ${cashierToken}`)
        .send({ notes: 'cashier edit' });

      expect(res.status).toBe(403);
    });

    it('4.3 should reject empty or whitespace-only invoiceNumber and notes with 400', async () => {
      for (const field of ['invoiceNumber', 'notes']) {
        for (const value of ['', '   ']) {
          const res = await request(app)
            .patch(`/api/v1/shops/${shopAId}/purchases/${editablePurchaseId}`)
            .set('Authorization', `Bearer ${ownerToken}`)
            .send({ [field]: value });

          expect(res.status, `${field} should reject ${JSON.stringify(value)}`).toBe(400);
          expect(res.body.success).toBe(false);
        }
      }

      const stored = await Purchase.findById(editablePurchaseId).lean();
      expect(stored?.supplierName).toBe('Calicut Wholesale Parts');
      expect(stored?.invoiceNumber).toBe('INV-UPDATED-99');
      expect(stored?.notes).toBe('Updated wholesale order notes');
    });

    it('4.4 should clear supplierId, cached supplierName, invoiceNumber, and notes with explicit null', async () => {
      const res = await request(app)
        .patch(`/api/v1/shops/${shopAId}/purchases/${editablePurchaseId}`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          supplierId: null,
          invoiceNumber: null,
          notes: null,
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.supplierId).toBeNull();
      for (const field of ['supplierName', 'invoiceNumber', 'notes']) {
        expect(res.body.data, `${field} should be absent from response`).not.toHaveProperty(field);
      }

      const stored = await Purchase.findById(editablePurchaseId).lean();
      expect(stored?.supplierId).toBeNull();
      for (const field of ['supplierName', 'invoiceNumber', 'notes']) {
        expect(stored, `${field} should be removed from storage`).not.toHaveProperty(field);
      }
    });

    it('4.5 should set supplierId and cached supplierName when assigning a valid supplier', async () => {
      const res = await request(app)
        .patch(`/api/v1/shops/${shopAId}/purchases/${editablePurchaseId}`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          supplierId: replacementSupplierId,
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.supplierName).toBe('Replacement Route Supplier');
      const supplierId = res.body.data.supplierId?._id ?? res.body.data.supplierId;
      expect(supplierId).toBe(replacementSupplierId);
      expect(res.body.data).not.toHaveProperty('invoiceNumber');
      expect(res.body.data).not.toHaveProperty('notes');

      const stored = await Purchase.findById(editablePurchaseId).lean();
      expect(stored?.supplierId?.toString()).toBe(replacementSupplierId);
      expect(stored?.supplierName).toBe('Replacement Route Supplier');
      expect(stored).not.toHaveProperty('invoiceNumber');
      expect(stored).not.toHaveProperty('notes');
    });
  });

  describe('5. POST /api/v1/shops/:shopId/purchases/:purchaseId/confirm (Confirm Purchase)', () => {
    let draftPurchaseId: string;

    beforeAll(async () => {
      const res = await request(app)
        .post(`/api/v1/shops/${shopAId}/purchases`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          supplierId: testSupplierId,
          items: [
            {
              productId: testProductId,
              orderedQuantity: 10,
              unitCostPaise: 5000,
            },
          ],
        });
      draftPurchaseId = res.body.data._id;
    });

    it('5.1 should allow Owner to confirm draft purchase (200)', async () => {
      const res = await request(app)
        .post(`/api/v1/shops/${shopAId}/purchases/${draftPurchaseId}/confirm`)
        .set('Authorization', `Bearer ${ownerToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.status).toBe('confirmed');
    });

    it('5.2 should return 409 Conflict when confirming already confirmed purchase', async () => {
      const res = await request(app)
        .post(`/api/v1/shops/${shopAId}/purchases/${draftPurchaseId}/confirm`)
        .set('Authorization', `Bearer ${ownerToken}`);

      expect(res.status).toBe(409);
      expect(res.body.success).toBe(false);
    });
  });

  describe('6. POST /api/v1/shops/:shopId/purchases/:purchaseId/cancel (Cancel Purchase)', () => {
    let cancelablePurchaseId: string;

    beforeAll(async () => {
      const res = await request(app)
        .post(`/api/v1/shops/${shopAId}/purchases`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          items: [
            {
              productId: testProductId,
              orderedQuantity: 5,
              unitCostPaise: 5000,
            },
          ],
        });
      cancelablePurchaseId = res.body.data._id;
    });

    it('6.1 should allow Owner to cancel purchase (200)', async () => {
      const res = await request(app)
        .post(`/api/v1/shops/${shopAId}/purchases/${cancelablePurchaseId}/cancel`)
        .set('Authorization', `Bearer ${ownerToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.status).toBe('cancelled');
    });

    it('6.2 should return 409 Conflict when cancelling already cancelled purchase', async () => {
      const res = await request(app)
        .post(`/api/v1/shops/${shopAId}/purchases/${cancelablePurchaseId}/cancel`)
        .set('Authorization', `Bearer ${ownerToken}`);

      expect(res.status).toBe(409);
      expect(res.body.success).toBe(false);
    });
  });

  describe('7. POST /api/v1/shops/:shopId/purchases/:purchaseId/pay (Record Full Payment)', () => {
    let payablePurchaseId: string;

    beforeAll(async () => {
      const res = await request(app)
        .post(`/api/v1/shops/${shopAId}/purchases`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          supplierId: testSupplierId,
          items: [
            {
              productId: testProductId,
              orderedQuantity: 10,
              unitCostPaise: 5000, // ₹500.00
            },
          ],
        });
      payablePurchaseId = res.body.data._id;
    });

    it('7.1 should record full payment for purchase (200)', async () => {
      const res = await request(app)
        .post(`/api/v1/shops/${shopAId}/purchases/${payablePurchaseId}/pay`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          method: 'upi',
          paymentReference: 'UPI-TRANS-98765',
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.payment.status).toBe('paid');
      expect(res.body.data.payment.paidAmountPaise).toBe(50000);
      expect(res.body.data.payment.method).toBe('upi');
    });

    it('7.2 should return 409 Conflict when attempting to record payment again', async () => {
      const res = await request(app)
        .post(`/api/v1/shops/${shopAId}/purchases/${payablePurchaseId}/pay`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          method: 'cash',
        });

      expect(res.status).toBe(409);
      expect(res.body.success).toBe(false);
    });

    it('7.3 should reject Cashier from recording payment with 403 Forbidden', async () => {
      const res = await request(app)
        .post(`/api/v1/shops/${shopAId}/purchases/${payablePurchaseId}/pay`)
        .set('Authorization', `Bearer ${cashierToken}`)
        .send({
          method: 'cash',
        });

      expect(res.status).toBe(403);
    });
  });
});
