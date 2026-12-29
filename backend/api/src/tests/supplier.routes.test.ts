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

describeSuite('Supplier Routes & RBAC Integration Tests (Phase 4A)', () => {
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

  beforeAll(async () => {
    if (!TEST_URI) return;
    await mongoose.connect(TEST_URI);

    app = createApp();
    const jwtSecret = process.env.JWT_ACCESS_SECRET!;

    // 1. Create Users
    [ownerUser, adminUser, managerUser, cashierUser, staffUser, shopBUser] = await Promise.all([
      User.create({
        fullName: 'Supplier Owner',
        email: `sup-owner-${Date.now()}@test.com`,
        passwordHash: 'dummyHash',
        status: 'active',
      }),
      User.create({
        fullName: 'Supplier Admin',
        email: `sup-admin-${Date.now()}@test.com`,
        passwordHash: 'dummyHash',
        status: 'active',
      }),
      User.create({
        fullName: 'Supplier Manager',
        email: `sup-mgr-${Date.now()}@test.com`,
        passwordHash: 'dummyHash',
        status: 'active',
      }),
      User.create({
        fullName: 'Supplier Cashier',
        email: `sup-cashier-${Date.now()}@test.com`,
        passwordHash: 'dummyHash',
        status: 'active',
      }),
      User.create({
        fullName: 'Supplier Staff',
        email: `sup-staff-${Date.now()}@test.com`,
        passwordHash: 'dummyHash',
        status: 'active',
      }),
      User.create({
        fullName: 'Shop B User',
        email: `sup-shopb-${Date.now()}@test.com`,
        passwordHash: 'dummyHash',
        status: 'active',
      }),
    ]);

    // 2. Create Shops
    const [shopA, shopB] = await Promise.all([
      Shop.create({
        name: 'Smart Retailers Alpha',
        slug: `alpha-${Date.now()}`,
        currency: 'INR',
        status: 'active',
      }),
      Shop.create({
        name: 'Smart Retailers Beta',
        slug: `beta-${Date.now()}`,
        currency: 'INR',
        status: 'active',
      }),
    ]);
    shopAId = shopA._id.toHexString();
    shopBId = shopB._id.toHexString();

    // 3. Create Shop Memberships for Shop A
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
  }, 60000);

  afterAll(async () => {
    if (mongoose.connection.readyState === 1) {
      const testShopIds = [shopAId, shopBId];
      await Promise.all([
        Supplier.deleteMany({ shopId: { $in: testShopIds } }),
        ShopMembership.deleteMany({ shopId: { $in: testShopIds } }),
        Shop.deleteMany({ _id: { $in: testShopIds } }),
        User.deleteMany({
          _id: { $in: [ownerUser?._id, adminUser?._id, managerUser?._id, cashierUser?._id, staffUser?._id, shopBUser?._id].filter(Boolean) },
        }),
      ]);
    }
  });

  describe('1. POST /api/v1/shops/:shopId/suppliers (Create Supplier)', () => {
    it('1.1 should allow Owner to create supplier (201)', async () => {
      const res = await request(app)
        .post(`/api/v1/shops/${shopAId}/suppliers`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          name: 'Route Test Supplier Owner',
          phone: '+919876500001',
          email: 'owner-sup@test.com',
          gstNumber: '32ABCDE1234F1Z5',
        });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.name).toBe('Route Test Supplier Owner');
      expect(res.body.data.status).toBe('active');
    });

    it('1.2 should allow Admin to create supplier (201)', async () => {
      const res = await request(app)
        .post(`/api/v1/shops/${shopAId}/suppliers`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          name: 'Route Test Supplier Admin',
        });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.name).toBe('Route Test Supplier Admin');
    });

    it('1.3 should allow Manager to create supplier (201)', async () => {
      const res = await request(app)
        .post(`/api/v1/shops/${shopAId}/suppliers`)
        .set('Authorization', `Bearer ${managerToken}`)
        .send({
          name: 'Route Test Supplier Manager',
        });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.name).toBe('Route Test Supplier Manager');
    });

    it('1.4 should reject Cashier from creating supplier with 403 Forbidden', async () => {
      const res = await request(app)
        .post(`/api/v1/shops/${shopAId}/suppliers`)
        .set('Authorization', `Bearer ${cashierToken}`)
        .send({
          name: 'Unauthorized Cashier Supplier',
        });

      expect(res.status).toBe(403);
      expect(res.body.success).toBe(false);
      expect(res.body.error).toMatch(/permission/i);
    });

    it('1.5 should reject Staff from creating supplier with 403 Forbidden', async () => {
      const res = await request(app)
        .post(`/api/v1/shops/${shopAId}/suppliers`)
        .set('Authorization', `Bearer ${staffToken}`)
        .send({
          name: 'Unauthorized Staff Supplier',
        });

      expect(res.status).toBe(403);
      expect(res.body.success).toBe(false);
      expect(res.body.error).toMatch(/permission/i);
    });

    it('1.6 should reject user belonging to different shop with 403 Forbidden (Tenant Boundary)', async () => {
      const res = await request(app)
        .post(`/api/v1/shops/${shopAId}/suppliers`)
        .set('Authorization', `Bearer ${shopBUserToken}`)
        .send({
          name: 'Cross Shop Hijack Supplier',
        });

      expect(res.status).toBe(403);
      expect(res.body.success).toBe(false);
    });

    it('1.7 should return 400 Validation Error on missing supplier name', async () => {
      const res = await request(app)
        .post(`/api/v1/shops/${shopAId}/suppliers`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({});

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
    });
  });

  describe('2. GET /api/v1/shops/:shopId/suppliers (List Suppliers)', () => {
    it('2.1 should allow Owner, Admin, and Manager to list suppliers (200)', async () => {
      const [rOwner, rAdmin, rMgr] = await Promise.all([
        request(app).get(`/api/v1/shops/${shopAId}/suppliers`).set('Authorization', `Bearer ${ownerToken}`),
        request(app).get(`/api/v1/shops/${shopAId}/suppliers`).set('Authorization', `Bearer ${adminToken}`),
        request(app).get(`/api/v1/shops/${shopAId}/suppliers`).set('Authorization', `Bearer ${managerToken}`),
      ]);

      expect(rOwner.status).toBe(200);
      expect(rAdmin.status).toBe(200);
      expect(rMgr.status).toBe(200);
      expect(rOwner.body.data.suppliers.length).toBeGreaterThanOrEqual(1);
    });

    it('2.2 should reject Cashier and Staff with 403 Forbidden', async () => {
      const [rCashier, rStaff] = await Promise.all([
        request(app).get(`/api/v1/shops/${shopAId}/suppliers`).set('Authorization', `Bearer ${cashierToken}`),
        request(app).get(`/api/v1/shops/${shopAId}/suppliers`).set('Authorization', `Bearer ${staffToken}`),
      ]);

      expect(rCashier.status).toBe(403);
      expect(rStaff.status).toBe(403);
    });

    it('2.3 should support search and pagination query parameters', async () => {
      const res = await request(app)
        .get(`/api/v1/shops/${shopAId}/suppliers?search=Owner&page=1&limit=10`)
        .set('Authorization', `Bearer ${ownerToken}`);

      expect(res.status).toBe(200);
      expect(res.body.data.suppliers.length).toBeGreaterThanOrEqual(1);
      expect(res.body.data.suppliers[0].name).toContain('Owner');
      expect(res.body.data.page).toBe(1);
    });
  });

  describe('3. GET /api/v1/shops/:shopId/suppliers/:supplierId (Get Details)', () => {
    let createdSupplierId: string;

    beforeAll(async () => {
      const s = await Supplier.create({
        shopId: shopAId,
        name: 'Details Test Supplier',
        createdBy: ownerUser._id,
        updatedBy: ownerUser._id,
      });
      createdSupplierId = s._id.toHexString();
    });

    it('3.1 should return supplier details for authorized roles (200)', async () => {
      const res = await request(app)
        .get(`/api/v1/shops/${shopAId}/suppliers/${createdSupplierId}`)
        .set('Authorization', `Bearer ${ownerToken}`);

      expect(res.status).toBe(200);
      expect(res.body.data._id).toBe(createdSupplierId);
      expect(res.body.data.name).toBe('Details Test Supplier');
    });

    it('3.2 should return 404 when querying a supplier using a different shopId (Tenant Isolation)', async () => {
      const res = await request(app)
        .get(`/api/v1/shops/${shopBId}/suppliers/${createdSupplierId}`)
        .set('Authorization', `Bearer ${shopBUserToken}`);

      expect(res.status).toBe(404);
      expect(res.body.success).toBe(false);
      expect(res.body.error).toMatch(/not found/i);
    });

    it('3.3 should return 403 for Cashier and Staff', async () => {
      const res = await request(app)
        .get(`/api/v1/shops/${shopAId}/suppliers/${createdSupplierId}`)
        .set('Authorization', `Bearer ${cashierToken}`);

      expect(res.status).toBe(403);
    });
  });

  describe('4. PATCH /api/v1/shops/:shopId/suppliers/:supplierId (Update Supplier)', () => {
    let updateSupplierId: string;

    beforeAll(async () => {
      const s = await Supplier.create({
        shopId: shopAId,
        name: 'Supplier To Update',
        phone: '+919123456789',
        email: 'original@example.com',
        address: 'Original Address',
        gstNumber: '32ABCDE1234F1Z5',
        notes: 'Original notes',
        createdBy: ownerUser._id,
        updatedBy: ownerUser._id,
      });
      updateSupplierId = s._id.toHexString();
    });

    it('4.1 should update supplier fields (200)', async () => {
      const res = await request(app)
        .patch(`/api/v1/shops/${shopAId}/suppliers/${updateSupplierId}`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          name: 'Updated Supplier Name via HTTP',
          notes: 'Added via PATCH',
        });

      expect(res.status).toBe(200);
      expect(res.body.data.name).toBe('Updated Supplier Name via HTTP');
      expect(res.body.data.notes).toBe('Added via PATCH');
    });

    it('4.2 should reject empty update body with 400 Bad Request', async () => {
      const res = await request(app)
        .patch(`/api/v1/shops/${shopAId}/suppliers/${updateSupplierId}`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({});

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
    });

    it('4.3 should return 403 for Cashier attempting update', async () => {
      const res = await request(app)
        .patch(`/api/v1/shops/${shopAId}/suppliers/${updateSupplierId}`)
        .set('Authorization', `Bearer ${cashierToken}`)
        .send({ name: 'Cashier Attempt' });

      expect(res.status).toBe(403);
    });

    it('4.4 should reject empty or whitespace-only optional text with 400 and leave stored values unchanged', async () => {
      for (const field of ['phone', 'email', 'address', 'gstNumber', 'notes']) {
        const res = await request(app)
          .patch(`/api/v1/shops/${shopAId}/suppliers/${updateSupplierId}`)
          .set('Authorization', `Bearer ${ownerToken}`)
          .send({ [field]: '   ' });

        expect(res.status, `${field} should be rejected`).toBe(400);
        expect(res.body.success).toBe(false);
      }

      const stored = await Supplier.findById(updateSupplierId).lean();
      expect(stored?.name).toBe('Updated Supplier Name via HTTP');
      expect(stored?.phone).toBe('+919123456789');
      expect(stored?.email).toBe('original@example.com');
      expect(stored?.address).toBe('Original Address');
      expect(stored?.gstNumber).toBe('32ABCDE1234F1Z5');
      expect(stored?.notes).toBe('Added via PATCH');
    });

    it('4.5 should clear optional text fields with explicit null while preserving name', async () => {
      const res = await request(app)
        .patch(`/api/v1/shops/${shopAId}/suppliers/${updateSupplierId}`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          phone: null,
          email: null,
          address: null,
          gstNumber: null,
          notes: null,
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.name).toBe('Updated Supplier Name via HTTP');
      for (const field of ['phone', 'email', 'address', 'gstNumber', 'notes']) {
        expect(res.body.data, `${field} should be absent from response`).not.toHaveProperty(field);
      }

      const stored = await Supplier.findById(updateSupplierId).lean();
      expect(stored?.name).toBe('Updated Supplier Name via HTTP');
      for (const field of ['phone', 'email', 'address', 'gstNumber', 'notes']) {
        expect(stored, `${field} should be removed from storage`).not.toHaveProperty(field);
      }
    });

    it('4.6 should keep non-clearable fields non-nullable on update', async () => {
      for (const body of [{ name: null }, { status: null }]) {
        const res = await request(app)
          .patch(`/api/v1/shops/${shopAId}/suppliers/${updateSupplierId}`)
          .set('Authorization', `Bearer ${ownerToken}`)
          .send(body);
        expect(res.status).toBe(400);
      }
    });
  });

  describe('5. DELETE /api/v1/shops/:shopId/suppliers/:supplierId (Soft-Deactivate)', () => {
    let toDeactivateId: string;

    beforeAll(async () => {
      const s = await Supplier.create({
        shopId: shopAId,
        name: 'Supplier To Deactivate',
        status: 'active',
        createdBy: ownerUser._id,
        updatedBy: ownerUser._id,
      });
      toDeactivateId = s._id.toHexString();
    });

    it('5.1 should soft-deactivate supplier setting status to inactive (200)', async () => {
      const res = await request(app)
        .delete(`/api/v1/shops/${shopAId}/suppliers/${toDeactivateId}`)
        .set('Authorization', `Bearer ${ownerToken}`);

      expect(res.status).toBe(200);
      expect(res.body.data.status).toBe('inactive');

      // Verify in DB that document is preserved
      const inDb = await Supplier.findById(toDeactivateId);
      expect(inDb).not.toBeNull();
      expect(inDb?.status).toBe('inactive');
    });

    it('5.2 should return 403 for Cashier attempting deactivation', async () => {
      const res = await request(app)
        .delete(`/api/v1/shops/${shopAId}/suppliers/${toDeactivateId}`)
        .set('Authorization', `Bearer ${cashierToken}`);

      expect(res.status).toBe(403);
    });

    it('5.3 should return 404 when attempting deactivation with mismatched shopId', async () => {
      const res = await request(app)
        .delete(`/api/v1/shops/${shopBId}/suppliers/${toDeactivateId}`)
        .set('Authorization', `Bearer ${shopBUserToken}`);

      expect(res.status).toBe(404);
    });
  });
});
