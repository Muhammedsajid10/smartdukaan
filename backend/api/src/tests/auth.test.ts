import 'dotenv/config';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import mongoose from 'mongoose';
import express from 'express';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import helmet from 'helmet';

import apiRouter from '../routes/index.js';
import { notFoundHandler, errorHandler } from '../middleware/error.middleware.js';
import { User } from '../models/user.model.js';
import { Shop } from '../models/shop.model.js';
import { ShopMembership } from '../models/shop-membership.model.js';
import { Session } from '../models/session.model.js';
import * as ShopService from '../services/shop.service.js';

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

describeSuite('Auth & Shop API Integration Tests', () => {
  let app: express.Express;
  let ownerAccessToken: string;
  let ownerRefreshToken: string;
  let ownerUserId: string;
  let shopId: string;

  beforeAll(async () => {
    if (!TEST_URI) return;
    const t0 = Date.now();
    await mongoose.connect(TEST_URI);

    // Pre-initialize indexes so multi-document transactions do not lock on DDL index creation
    await Promise.all([
      User.init(),
      Shop.init(),
      ShopMembership.init(),
      Session.init(),
    ]);

    // Clean up any existing test records
    await Promise.all([
      User.deleteMany({}),
      Shop.deleteMany({}),
      ShopMembership.deleteMany({}),
      Session.deleteMany({}),
    ]);

    app = createApp();
    const elapsed = Date.now() - t0;
    console.log(`[TestSetup] Connected, pre-built indexes, and cleaned collections in ${elapsed}ms`);
  });

  afterAll(async () => {
    if (mongoose.connection.readyState === 1) {
      await Promise.all([
        User.deleteMany({}),
        Shop.deleteMany({}),
        ShopMembership.deleteMany({}),
        Session.deleteMany({}),
      ]);
      await mongoose.disconnect();
    }
  });

  describe('1. Registration Workflow', () => {
    it('1.1 should register a new user and create shop + owner membership', async () => {
      const t0 = Date.now();
      const res = await request(app)
        .post('/api/v1/auth/register')
        .send({
          fullName: 'Sajid Alhijas',
          email: 'sajid@smartdukaan.test',
          phone: '9876543210',
          password: 'TestPass123!',
          shopName: 'Mobile World Calicut',
        });

      console.log(`[Test 1.1] Completed in ${Date.now() - t0}ms with status ${res.status}`);

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.user.fullName).toBe('Sajid Alhijas');
      expect(res.body.data.user.email).toBe('sajid@smartdukaan.test');
      expect(res.body.data.user.passwordHash).toBeUndefined();
      expect(res.body.data.shop.name).toBe('Mobile World Calicut');
      expect(res.body.data.accessToken).toBeDefined();

      ownerAccessToken = res.body.data.accessToken;
      ownerUserId = res.body.data.user._id;
      shopId = res.body.data.shop._id;

      const cookie = res.headers['set-cookie'];
      if (Array.isArray(cookie)) {
        const refreshCookie = cookie.find((c: string) => c.startsWith('sd_refresh='));
        if (refreshCookie) {
          ownerRefreshToken = refreshCookie.split('=')[1].split(';')[0];
        }
      }

      const membership = await ShopMembership.findOne({ userId: ownerUserId, shopId });
      expect(membership).toBeTruthy();
      expect(membership!.role).toBe('owner');
    });

    it('1.2 should reject duplicate email registration with 409 Conflict', async () => {
      const res = await request(app)
        .post('/api/v1/auth/register')
        .send({
          fullName: 'Duplicate User',
          email: 'sajid@smartdukaan.test',
          password: 'TestPass123!',
          shopName: 'Another Shop',
        });

      expect(res.status).toBe(409);
      expect(res.body.success).toBe(false);
      expect(res.body.error).toContain('already exists');
    });

    it('1.3 should never return password hash in JSON response or model serialization', async () => {
      const user = await User.findOne({ email: 'sajid@smartdukaan.test' });
      expect(user).toBeTruthy();
      expect(user!.passwordHash).toBeDefined();
      const json = user!.toJSON();
      expect(json.passwordHash).toBeUndefined();
    });

    it('1.4 should reject invalid payloads with 400 validation errors', async () => {
      const res = await request(app)
        .post('/api/v1/auth/register')
        .send({ email: 'not-an-email', password: 'short' });

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.error).toBe('Validation failed');
    });
  });

  describe('2. Login & Profile Retrieval', () => {
    it('2.1 should login with valid credentials and return access token + shops', async () => {
      const res = await request(app)
        .post('/api/v1/auth/login')
        .send({
          email: 'sajid@smartdukaan.test',
          password: 'TestPass123!',
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.user.email).toBe('sajid@smartdukaan.test');
      expect(res.body.data.accessToken).toBeDefined();
      expect(res.body.data.shops).toBeInstanceOf(Array);
      expect(res.body.data.shops.length).toBeGreaterThan(0);

      ownerAccessToken = res.body.data.accessToken;
      const cookie = res.headers['set-cookie'];
      if (Array.isArray(cookie)) {
        const refreshCookie = cookie.find((c: string) => c.startsWith('sd_refresh='));
        if (refreshCookie) {
          ownerRefreshToken = refreshCookie.split('=')[1].split(';')[0];
        }
      }
    });

    it('2.2 should reject invalid credentials with 401', async () => {
      const res = await request(app)
        .post('/api/v1/auth/login')
        .send({
          email: 'sajid@smartdukaan.test',
          password: 'WrongPassword999!',
        });

      expect(res.status).toBe(401);
      expect(res.body.success).toBe(false);
      expect(res.body.error).toBe('Invalid email or password');
    });

    it('2.3 should retrieve authenticated user profile with GET /api/v1/auth/me', async () => {
      const res = await request(app)
        .get('/api/v1/auth/me')
        .set('Authorization', `Bearer ${ownerAccessToken}`);

      expect(res.status).toBe(200);
      expect(res.body.data.user.email).toBe('sajid@smartdukaan.test');
      expect(res.body.data.shops).toBeInstanceOf(Array);
    });

    it('2.4 should reject GET /api/v1/auth/me without authorization header', async () => {
      const res = await request(app).get('/api/v1/auth/me');
      expect(res.status).toBe(401);
      expect(res.body.error).toBe('Authentication required');
    });
  });

  describe('3. Refresh Token Rotation & Replay Attack Detection', () => {
    let replayedToken: string;

    it('3.1 should successfully rotate refresh token and issue new access token', async () => {
      replayedToken = ownerRefreshToken;

      const res = await request(app)
        .post('/api/v1/auth/refresh')
        .set('Origin', process.env.FRONTEND_URL ?? 'http://localhost:5173')
        .send({ refreshToken: ownerRefreshToken });

      expect(res.status).toBe(200);
      expect(res.body.data.accessToken).toBeDefined();
      ownerAccessToken = res.body.data.accessToken;

      const cookie = res.headers['set-cookie'];
      if (Array.isArray(cookie)) {
        const refreshCookie = cookie.find((c: string) => c.startsWith('sd_refresh='));
        if (refreshCookie) {
          ownerRefreshToken = refreshCookie.split('=')[1].split(';')[0];
        }
      }
    });

    it('3.2 should detect replay attack when old refresh token is reused', async () => {
      const res = await request(app)
        .post('/api/v1/auth/refresh')
        .set('Origin', process.env.FRONTEND_URL ?? 'http://localhost:5173')
        .send({ refreshToken: replayedToken });

      expect(res.status).toBe(401);
      expect(res.body.error).toContain('reuse detected');
    });

    let cookieSessionRefresh = '';

    it('3.3 should rotate cookie-based refresh token when request body is empty object {}', async () => {
      const loginRes = await request(app)
        .post('/api/v1/auth/login')
        .send({
          email: 'sajid@smartdukaan.test',
          password: 'TestPass123!',
        });
      expect(loginRes.status).toBe(200);
      const loginCookie = loginRes.headers['set-cookie'];
      expect(Array.isArray(loginCookie)).toBe(true);
      const rawCookie = (loginCookie as string[]).find((c) => c.startsWith('sd_refresh='));
      expect(rawCookie).toBeDefined();
      cookieSessionRefresh = rawCookie!.split('=')[1].split(';')[0];

      const origin = process.env.FRONTEND_URL ?? 'http://localhost:5173';
      const res = await request(app)
        .post('/api/v1/auth/refresh')
        .set('Origin', origin)
        .set('Cookie', [`sd_refresh=${cookieSessionRefresh}`])
        .send({});

      expect(res.status).toBe(200);
      expect(res.body.data.accessToken).toBeDefined();

      const cookie = res.headers['set-cookie'];
      if (Array.isArray(cookie)) {
        const refreshCookie = cookie.find((c: string) => c.startsWith('sd_refresh='));
        if (refreshCookie) {
          cookieSessionRefresh = refreshCookie.split('=')[1].split(';')[0];
        }
      }
    });

    it('3.4 should rotate cookie-based refresh token on bodyless POST without Content-Type', async () => {
      const origin = process.env.FRONTEND_URL ?? 'http://localhost:5173';
      const res = await request(app)
        .post('/api/v1/auth/refresh')
        .set('Origin', origin)
        .set('Cookie', [`sd_refresh=${cookieSessionRefresh}`]);

      expect(res.status).toBe(200);
      expect(res.body.data.accessToken).toBeDefined();

      const cookie = res.headers['set-cookie'];
      if (Array.isArray(cookie)) {
        const refreshCookie = cookie.find((c: string) => c.startsWith('sd_refresh='));
        if (refreshCookie) {
          cookieSessionRefresh = refreshCookie.split('=')[1].split(';')[0];
        }
      }
    });

    it('3.5 should return 401 when refresh is called without cookie or body refreshToken', async () => {
      const origin = process.env.FRONTEND_URL ?? 'http://localhost:5173';
      const res = await request(app)
        .post('/api/v1/auth/refresh')
        .set('Origin', origin)
        .send({});

      expect(res.status).toBe(401);
    });

    it('3.6 should still enforce trusted origin on refresh requests', async () => {
      const res = await request(app)
        .post('/api/v1/auth/refresh')
        .set('Origin', 'https://untrusted.example.com')
        .set('Cookie', [`sd_refresh=${cookieSessionRefresh}`])
        .send({});

      expect(res.status).toBe(403);
    });
  });
  describe('4. Multi-Tenant Shop Isolation', () => {
    let shopB_OwnerToken: string;
    let shopB_Id: string;

    beforeAll(async () => {
      const regRes = await request(app)
        .post('/api/v1/auth/register')
        .send({
          fullName: 'Owner B',
          email: 'ownerb@smartdukaan.test',
          password: 'TestPass456!',
          shopName: 'City Mobiles Kochi',
        });

      shopB_OwnerToken = regRes.body.data.accessToken;
      shopB_Id = regRes.body.data.shop._id;
    });

    it('4.1 owner of Shop A can access Shop A details', async () => {
      const res = await request(app)
        .get(`/api/v1/shops/${shopId}`)
        .set('Authorization', `Bearer ${ownerAccessToken}`);

      expect(res.status).toBe(200);
      expect(res.body.data.name).toBe('Mobile World Calicut');
    });

    it('4.2 user of Shop A CANNOT access Shop B (Tenant Isolation)', async () => {
      const res = await request(app)
        .get(`/api/v1/shops/${shopB_Id}`)
        .set('Authorization', `Bearer ${ownerAccessToken}`);

      expect(res.status).toBe(403);
      expect(res.body.error).toBe('Access denied');
    });

    it('4.3 user of Shop B CANNOT access Shop A (Tenant Isolation)', async () => {
      const res = await request(app)
        .get(`/api/v1/shops/${shopId}`)
        .set('Authorization', `Bearer ${shopB_OwnerToken}`);

      expect(res.status).toBe(403);
      expect(res.body.error).toBe('Access denied');
    });
  });

  describe('5. RBAC & Privilege Escalation Defenses', () => {
    let cashierToken: string;
    let cashierMembershipId: string;
    let adminToken: string;
    let managerToken: string;

    beforeAll(async () => {
      const t0 = Date.now();

      // Ensure shopId and owner tokens are available
      if (!shopId) {
        const ownerUser = await User.findOne({ email: 'sajid@smartdukaan.test' });
        if (ownerUser) {
          const ownerMembership = await ShopMembership.findOne({ userId: ownerUser._id, role: 'owner' });
          if (ownerMembership) {
            shopId = String(ownerMembership.shopId);
            ownerUserId = String(ownerUser._id);
          }
        }
      }

      // Fast seed of staff accounts without unnecessary duplicate shop transactions
      const bcrypt = (await import('bcryptjs')).default;
      const pwdHash = await bcrypt.hash('TestPass789!', 4);

      await User.create([
        { fullName: 'Cashier Staff', email: 'cashier@smartdukaan.test', passwordHash: pwdHash, status: 'active' },
        { fullName: 'Admin User', email: 'admin@smartdukaan.test', passwordHash: pwdHash, status: 'active' },
        { fullName: 'Manager User', email: 'manager@smartdukaan.test', passwordHash: pwdHash, status: 'active' },
        { fullName: 'Prospective Staff', email: 'prospective@smartdukaan.test', passwordHash: pwdHash, status: 'active' },
      ]);

      // Login each user through the real API to obtain authentic JWT tokens
      const cashierLogin = await request(app)
        .post('/api/v1/auth/login')
        .send({ email: 'cashier@smartdukaan.test', password: 'TestPass789!' });
      cashierToken = cashierLogin.body.data.accessToken;

      const adminLogin = await request(app)
        .post('/api/v1/auth/login')
        .send({ email: 'admin@smartdukaan.test', password: 'TestPass789!' });
      adminToken = adminLogin.body.data.accessToken;

      const managerLogin = await request(app)
        .post('/api/v1/auth/login')
        .send({ email: 'manager@smartdukaan.test', password: 'TestPass789!' });
      managerToken = managerLogin.body.data.accessToken;

      // Add members via real shop API endpoints
      const addCashierRes = await request(app)
        .post(`/api/v1/shops/${shopId}/members`)
        .set('Authorization', `Bearer ${ownerAccessToken}`)
        .send({ email: 'cashier@smartdukaan.test', role: 'cashier' });
      cashierMembershipId = addCashierRes.body.data?._id;

      await request(app)
        .post(`/api/v1/shops/${shopId}/members`)
        .set('Authorization', `Bearer ${ownerAccessToken}`)
        .send({ email: 'admin@smartdukaan.test', role: 'admin' });

      await request(app)
        .post(`/api/v1/shops/${shopId}/members`)
        .set('Authorization', `Bearer ${ownerAccessToken}`)
        .send({ email: 'manager@smartdukaan.test', role: 'manager' });

      console.log(`[RBAC Setup] Configured cashier, admin, and manager in ${Date.now() - t0}ms`);
    });

    it('5.1 cashier cannot update shop settings (role lacks shop:settings:update)', async () => {
      const res = await request(app)
        .patch(`/api/v1/shops/${shopId}`)
        .set('Authorization', `Bearer ${cashierToken}`)
        .send({ name: 'Cashier Tampered Name' });

      expect(res.status).toBe(403);
    });

    it('5.2 user cannot modify their own membership', async () => {
      const res = await request(app)
        .patch(`/api/v1/shops/${shopId}/members/${cashierMembershipId}`)
        .set('Authorization', `Bearer ${cashierToken}`)
        .send({ role: 'owner' });

      expect(res.status).toBe(403);
    });

    it('5.3 admin cannot assign owner role (Privilege Escalation Prevention)', async () => {
      const res = await request(app)
        .post(`/api/v1/shops/${shopId}/members`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ email: 'prospective@smartdukaan.test', role: 'owner' });

      expect(res.status).toBe(403);
      expect(res.body.error).toContain('Only an owner');
    });

    it('5.4a user cannot remove themselves from the shop (Self-Removal Prevention)', async () => {
      const ownerMembership = await ShopMembership.findOne({
        userId: ownerUserId,
        shopId,
        role: 'owner',
      });

      const res = await request(app)
        .delete(`/api/v1/shops/${shopId}/members/${ownerMembership!._id}`)
        .set('Authorization', `Bearer ${ownerAccessToken}`);

      expect(res.status).toBe(400);
      expect(res.body.error).toContain('cannot remove yourself');
    });

    it('5.4b cannot remove or demote the last active owner of a shop (Last-Owner Invariant)', async () => {
      const ownerMembership = await ShopMembership.findOne({
        userId: ownerUserId,
        shopId,
        role: 'owner',
      });

      const externalCallerId = new mongoose.Types.ObjectId().toString();

      await expect(
        ShopService.removeMember(shopId, String(ownerMembership!._id), externalCallerId, 'owner')
      ).rejects.toThrow('Cannot remove the last active owner');

      await expect(
        ShopService.updateMember(
          shopId,
          String(ownerMembership!._id),
          { role: 'admin' },
          externalCallerId,
          'owner'
        )
      ).rejects.toThrow('Cannot demote the last active owner');

      await expect(
        ShopService.updateMember(
          shopId,
          String(ownerMembership!._id),
          { status: 'suspended' },
          externalCallerId,
          'owner'
        )
      ).rejects.toThrow('Cannot demote the last active owner');
    });

    it('5.5 manager CAN view shop members (members:view permission)', async () => {
      const res = await request(app)
        .get(`/api/v1/shops/${shopId}/members`)
        .set('Authorization', `Bearer ${managerToken}`);

      expect(res.status).toBe(200);
      expect(res.body.data).toBeInstanceOf(Array);
      expect(res.body.data.length).toBeGreaterThan(0);
    });

    it('5.6 cashier CANNOT view shop members (members:view missing)', async () => {
      const res = await request(app)
        .get(`/api/v1/shops/${shopId}/members`)
        .set('Authorization', `Bearer ${cashierToken}`);

      expect(res.status).toBe(403);
      expect(res.body.error).toContain('do not have permission');
    });

    it('5.7 admin CAN add a staff member (members:add permission)', async () => {
      const res = await request(app)
        .post(`/api/v1/shops/${shopId}/members`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ email: 'prospective@smartdukaan.test', role: 'staff' });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.role).toBe('staff');
    });
  });

  describe('6. Logout & Session Invalidation', () => {
    it('6.1 should successfully logout and invalidate refresh token', async () => {
      const loginRes = await request(app)
        .post('/api/v1/auth/login')
        .send({ email: 'sajid@smartdukaan.test', password: 'TestPass123!' });

      const token = loginRes.body.data.accessToken;
      let rt = '';
      const cookie = loginRes.headers['set-cookie'];
      if (Array.isArray(cookie)) {
        const rc = cookie.find((c: string) => c.startsWith('sd_refresh='));
        if (rc) rt = rc.split('=')[1].split(';')[0];
      }

      const logoutRes = await request(app)
        .post('/api/v1/auth/logout')
        .set('Authorization', `Bearer ${token}`)
        .set('Origin', process.env.FRONTEND_URL ?? 'http://localhost:5173')
        .send({ refreshToken: rt });

      expect(logoutRes.status).toBe(200);
      expect(logoutRes.body.success).toBe(true);

      const refreshRes = await request(app)
        .post('/api/v1/auth/refresh')
        .set('Origin', process.env.FRONTEND_URL ?? 'http://localhost:5173')
        .send({ refreshToken: rt });

      expect(refreshRes.status).toBe(401);
    });
  });



  describe('6.2 CSRF Origin Protection', () => {
    const trustedOrigin =
      process.env.FRONTEND_URL ?? 'http://localhost:5173';

    it('rejects refresh from an untrusted origin', async () => {
      const res = await request(app)
        .post('/api/v1/auth/refresh')
        .set('Origin', 'https://untrusted.example')
        .send({});

      expect(res.status).toBe(403);
    });

    it('rejects refresh without an Origin header', async () => {
      const res = await request(app)
        .post('/api/v1/auth/refresh')
        .send({});

      expect(res.status).toBe(403);
    });

    it('rejects logout from an untrusted origin', async () => {
      const res = await request(app)
        .post('/api/v1/auth/logout')
        .set('Origin', 'https://untrusted.example')
        .send({});

      expect(res.status).toBe(403);
    });

    it('rejects logout without an Origin header', async () => {
      const res = await request(app)
        .post('/api/v1/auth/logout')
        .send({});

      expect(res.status).toBe(403);
    });

    it('allows trusted origin through the Origin middleware', async () => {
      const res = await request(app)
        .post('/api/v1/auth/refresh')
        .set('Origin', trustedOrigin)
        .send({});

      // No refresh token, so controller should return 401,
      // not the Origin middleware's 403.
      expect(res.status).toBe(401);
    });
  });



  describe('7. Health Endpoint (Phase 1 Baseline)', () => {
    it('7.1 should confirm API and database are running', async () => {
      const res = await request(app).get('/api/v1/health');
      expect(res.status).toBe(200);
      expect(res.body.data.database).toBe('connected');
    });
  });
});
