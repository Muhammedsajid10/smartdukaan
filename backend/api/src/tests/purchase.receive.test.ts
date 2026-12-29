import 'dotenv/config';
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import request from 'supertest';
import mongoose from 'mongoose';
import express from 'express';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import helmet from 'helmet';
import jwt from 'jsonwebtoken';
import { randomUUID } from 'node:crypto';

import apiRouter from '../routes/index.js';
import { notFoundHandler, errorHandler } from '../middleware/error.middleware.js';
import * as PurchaseService from '../services/purchase.service.js';
import * as SupplierService from '../services/supplier.service.js';
import { Purchase } from '../models/purchase.model.js';
import { PurchaseReceipt } from '../models/purchase-receipt.model.js';
import { Supplier } from '../models/supplier.model.js';
import { Product } from '../models/product.model.js';
import { Inventory } from '../models/inventory.model.js';
import { StockMovement } from '../models/stock-movement.model.js';
import { Shop } from '../models/shop.model.js';
import { ShopMembership } from '../models/shop-membership.model.js';
import { User } from '../models/user.model.js';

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

describeSuite('Purchase Stock Receiving & Inventory Integration Tests (Phase 4C)', () => {
  let app: express.Express;
  const shopId = new mongoose.Types.ObjectId().toHexString();
  const otherShopId = new mongoose.Types.ObjectId().toHexString();

  const ownerUserId = new mongoose.Types.ObjectId().toHexString();
  const adminUserId = new mongoose.Types.ObjectId().toHexString();
  const managerUserId = new mongoose.Types.ObjectId().toHexString();
  const cashierUserId = new mongoose.Types.ObjectId().toHexString();
  const staffUserId = new mongoose.Types.ObjectId().toHexString();

  let ownerToken: string;
  let adminToken: string;
  let managerToken: string;
  let cashierToken: string;
  let staffToken: string;

  let activeSupplierId: string;
  let standaloneProductId: string;
  let variantProductId: string;
  let variantAId: string;
  let variantBId: string;

  beforeAll(async () => {
    if (!TEST_URI) return;
    await mongoose.connect(TEST_URI);

    app = createApp();
    const jwtSecret = process.env.JWT_ACCESS_SECRET!;

    // Clean test collections
    const cleanShopIds = [shopId, otherShopId];
    await Promise.all([
      Purchase.deleteMany({ shopId: { $in: cleanShopIds } }),
      PurchaseReceipt.deleteMany({ shopId: { $in: cleanShopIds } }),
      Supplier.deleteMany({ shopId: { $in: cleanShopIds } }),
      Product.deleteMany({ shopId: { $in: cleanShopIds } }),
      Inventory.deleteMany({ shopId: { $in: cleanShopIds } }),
      StockMovement.deleteMany({ shopId: { $in: cleanShopIds } }),
      ShopMembership.deleteMany({ shopId: { $in: cleanShopIds } }),
      Shop.deleteMany({ _id: { $in: cleanShopIds } }),
      User.deleteMany({
        _id: { $in: [ownerUserId, adminUserId, managerUserId, cashierUserId, staffUserId] },
      }),
    ]);

    // Create Shops
    await Promise.all([
      Shop.create({
        _id: shopId,
        name: 'Stock Receiving Main Shop',
        slug: `recv-main-${Date.now()}`,
        currency: 'INR',
        status: 'active',
      }),
      Shop.create({
        _id: otherShopId,
        name: 'Stock Receiving Other Shop',
        slug: `recv-other-${Date.now()}`,
        currency: 'INR',
        status: 'active',
      }),
    ]);

    // Create Users
    await User.create([
      {
        _id: ownerUserId,
        fullName: 'Receiving Owner',
        email: `recv-owner-${Date.now()}@test.com`,
        passwordHash: 'dummy',
        status: 'active',
      },
      {
        _id: adminUserId,
        fullName: 'Receiving Admin',
        email: `recv-admin-${Date.now()}@test.com`,
        passwordHash: 'dummy',
        status: 'active',
      },
      {
        _id: managerUserId,
        fullName: 'Receiving Manager',
        email: `recv-mgr-${Date.now()}@test.com`,
        passwordHash: 'dummy',
        status: 'active',
      },
      {
        _id: cashierUserId,
        fullName: 'Receiving Cashier',
        email: `recv-cashier-${Date.now()}@test.com`,
        passwordHash: 'dummy',
        status: 'active',
      },
      {
        _id: staffUserId,
        fullName: 'Receiving Staff',
        email: `recv-staff-${Date.now()}@test.com`,
        passwordHash: 'dummy',
        status: 'active',
      },
    ]);

    // Create Shop Memberships
    await Promise.all([
      ShopMembership.create({ userId: ownerUserId, shopId, role: 'owner', status: 'active' }),
      ShopMembership.create({ userId: adminUserId, shopId, role: 'admin', status: 'active' }),
      ShopMembership.create({ userId: managerUserId, shopId, role: 'manager', status: 'active' }),
      ShopMembership.create({ userId: cashierUserId, shopId, role: 'cashier', status: 'active' }),
      ShopMembership.create({ userId: staffUserId, shopId, role: 'staff', status: 'active' }),
    ]);

    // JWT Tokens
    ownerToken = jwt.sign({ sub: ownerUserId }, jwtSecret, { expiresIn: '1h' });
    adminToken = jwt.sign({ sub: adminUserId }, jwtSecret, { expiresIn: '1h' });
    managerToken = jwt.sign({ sub: managerUserId }, jwtSecret, { expiresIn: '1h' });
    cashierToken = jwt.sign({ sub: cashierUserId }, jwtSecret, { expiresIn: '1h' });
    staffToken = jwt.sign({ sub: staffUserId }, jwtSecret, { expiresIn: '1h' });

    // Create Supplier
    const sup = await SupplierService.createSupplier(shopId, ownerUserId, {
      name: 'Kerala Tech Wholesalers',
      phone: '+919988776655',
    });
    activeSupplierId = sup._id.toHexString();

    // Create Standalone Product & Inventory
    const prod1 = await Product.create({
      shopId,
      name: 'USB-C Fast Charger 25W',
      sku: 'CHG-USBC-25W',
      unit: 'pcs',
      costPrice: 200,
      sellingPrice: 500,
      taxRate: 0,
      hasVariants: false,
      variants: [],
      status: 'active',
      lowStockThreshold: 5,
      createdBy: ownerUserId,
      updatedBy: ownerUserId,
    });
    standaloneProductId = prod1._id.toHexString();

    await Inventory.create({
      shopId,
      productId: prod1._id,
      variantId: null,
      quantityOnHand: 0,
      reservedQuantity: 0,
      updatedBy: ownerUserId,
    });

    // Create Variant Product & Inventories
    const vAId = new mongoose.Types.ObjectId();
    const vBId = new mongoose.Types.ObjectId();
    variantAId = vAId.toHexString();
    variantBId = vBId.toHexString();

    const prod2 = await Product.create({
      shopId,
      name: 'Matte Silicon Phone Case',
      sku: 'CASE-MATTE',
      unit: 'pcs',
      costPrice: 80,
      sellingPrice: 200,
      taxRate: 0,
      hasVariants: true,
      variants: [
        {
          _id: vAId,
          name: 'Black',
          sku: 'CASE-MATTE-BLK',
          costPrice: 80,
          sellingPrice: 200,
          status: 'active',
          attributes: new Map([['Color', 'Black']]),
        },
        {
          _id: vBId,
          name: 'Navy Blue',
          sku: 'CASE-MATTE-BLU',
          costPrice: 80,
          sellingPrice: 200,
          status: 'active',
          attributes: new Map([['Color', 'Navy Blue']]),
        },
      ],
      status: 'active',
      lowStockThreshold: 5,
      createdBy: ownerUserId,
      updatedBy: ownerUserId,
    });
    variantProductId = prod2._id.toHexString();

    await Promise.all([
      Inventory.create({
        shopId,
        productId: prod2._id,
        variantId: vAId,
        quantityOnHand: 0,
        reservedQuantity: 0,
        updatedBy: ownerUserId,
      }),
      Inventory.create({
        shopId,
        productId: prod2._id,
        variantId: vBId,
        quantityOnHand: 0,
        reservedQuantity: 0,
        updatedBy: ownerUserId,
      }),
    ]);
  }, 60000);

  afterAll(async () => {
    if (mongoose.connection.readyState === 1) {
      const cleanShopIds = [shopId, otherShopId];
      await Promise.all([
        Purchase.deleteMany({ shopId: { $in: cleanShopIds } }),
        PurchaseReceipt.deleteMany({ shopId: { $in: cleanShopIds } }),
        Supplier.deleteMany({ shopId: { $in: cleanShopIds } }),
        Product.deleteMany({ shopId: { $in: cleanShopIds } }),
        Inventory.deleteMany({ shopId: { $in: cleanShopIds } }),
        StockMovement.deleteMany({ shopId: { $in: cleanShopIds } }),
        ShopMembership.deleteMany({ shopId: { $in: cleanShopIds } }),
        Shop.deleteMany({ _id: { $in: cleanShopIds } }),
        User.deleteMany({
          _id: { $in: [ownerUserId, adminUserId, managerUserId, cashierUserId, staffUserId] },
        }),
      ]);
    }
  });

  describe('1. Full Receiving & Stock Movement Ledger', () => {
    it('1.1 should fully receive a confirmed purchase and atomically update inventory and movements', async () => {
      // 1. Create and confirm purchase for 20 chargers
      const draft = await PurchaseService.createPurchase(shopId, ownerUserId, {
        supplierId: activeSupplierId,
        invoiceNumber: 'INV-FULL-01',
        items: [
          {
            productId: standaloneProductId,
            orderedQuantity: 20,
            unitCostPaise: 20000,
          },
        ],
      });
      const pId = draft._id.toHexString();
      await PurchaseService.confirmPurchase(shopId, pId, ownerUserId);

      // Verify opening inventory is 0
      const invBefore = await Inventory.findOne({
        shopId,
        productId: standaloneProductId,
        variantId: null,
      }).select('+quantityOnHand');
      expect(invBefore?.quantityOnHand).toBe(0);

      // 2. Full receiving request
      const idempotencyKey = randomUUID();
      const purchaseItemId = draft.items[0]._id.toHexString();

      const res = await request(app)
        .post(`/api/v1/shops/${shopId}/purchases/${pId}/receive`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          idempotencyKey,
          items: [{ purchaseItemId, quantity: 20 }],
          notes: 'Full shipment received via courier',
        });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.purchase.status).toBe('received');
      expect(res.body.data.receipt.items[0].quantity).toBe(20);
      expect(res.body.data.isIdempotentReplay).toBe(false);

      // 3. Verify Inventory
      const invAfter = await Inventory.findOne({
        shopId,
        productId: standaloneProductId,
        variantId: null,
      }).select('+quantityOnHand');
      expect(invAfter?.quantityOnHand).toBe(20);

      // 4. Verify StockMovement
      const movement = await StockMovement.findOne({
        shopId,
        productId: standaloneProductId,
        type: 'purchase',
      }).sort({ createdAt: -1 });

      expect(movement).toBeDefined();
      expect(movement?.quantity).toBe(20);
      expect(movement?.quantityBefore).toBe(0);
      expect(movement?.quantityAfter).toBe(20);
      expect(movement?.reference).toBe('INV-FULL-01');
      expect(movement?.performedBy.toHexString()).toBe(ownerUserId);

      // 5. Verify Purchase Line Item State
      const freshPurchase = await Purchase.findById(pId);
      expect(freshPurchase?.status).toBe('received');
      expect(freshPurchase?.items[0].receivedQuantity).toBe(20);
    });
  });

  describe('2. Partial & Sequential Receiving', () => {
    it('2.1 should support partial receiving and transition to partially_received', async () => {
      // Create purchase of 50 chargers
      const draft = await PurchaseService.createPurchase(shopId, ownerUserId, {
        supplierId: activeSupplierId,
        invoiceNumber: 'INV-PARTIAL-01',
        items: [
          {
            productId: standaloneProductId,
            orderedQuantity: 50,
            unitCostPaise: 20000,
          },
        ],
      });
      const pId = draft._id.toHexString();
      await PurchaseService.confirmPurchase(shopId, pId, ownerUserId);
      const purchaseItemId = draft.items[0]._id.toHexString();

      const invBefore = await Inventory.findOne({
        shopId,
        productId: standaloneProductId,
        variantId: null,
      }).select('+quantityOnHand');
      const startQty = invBefore!.quantityOnHand;

      // First partial receipt: 15 chargers
      const res1 = await request(app)
        .post(`/api/v1/shops/${shopId}/purchases/${pId}/receive`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          idempotencyKey: randomUUID(),
          items: [{ purchaseItemId, quantity: 15 }],
        });

      expect(res1.status).toBe(200);
      expect(res1.body.data.purchase.status).toBe('partially_received');
      expect(res1.body.data.purchase.items[0].receivedQuantity).toBe(15);

      const invAfter1 = await Inventory.findOne({
        shopId,
        productId: standaloneProductId,
        variantId: null,
      }).select('+quantityOnHand');
      expect(invAfter1?.quantityOnHand).toBe(startQty + 15);

      // Second partial receipt: 25 chargers (total now 40 of 50)
      const res2 = await request(app)
        .post(`/api/v1/shops/${shopId}/purchases/${pId}/receive`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          idempotencyKey: randomUUID(),
          items: [{ purchaseItemId, quantity: 25 }],
        });

      expect(res2.status).toBe(200);
      expect(res2.body.data.purchase.status).toBe('partially_received');
      expect(res2.body.data.purchase.items[0].receivedQuantity).toBe(40);

      // Final receipt: remaining 10 chargers -> status must transition to 'received'
      const res3 = await request(app)
        .post(`/api/v1/shops/${shopId}/purchases/${pId}/receive`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          idempotencyKey: randomUUID(),
          items: [{ purchaseItemId, quantity: 10 }],
        });

      expect(res3.status).toBe(200);
      expect(res3.body.data.purchase.status).toBe('received');
      expect(res3.body.data.purchase.items[0].receivedQuantity).toBe(50);

      const invFinal = await Inventory.findOne({
        shopId,
        productId: standaloneProductId,
        variantId: null,
      }).select('+quantityOnHand');
      expect(invFinal?.quantityOnHand).toBe(startQty + 50);
    });
  });

  describe('3. Multi-Product & Variant-Specific Receiving', () => {
    it('3.1 should receive multiple line items with variants in a single request and update only targeted variants', async () => {
      // Create purchase with Variant A and Variant B
      const draft = await PurchaseService.createPurchase(shopId, ownerUserId, {
        supplierId: activeSupplierId,
        items: [
          {
            productId: variantProductId,
            variantId: variantAId,
            orderedQuantity: 15,
            unitCostPaise: 8000,
          },
          {
            productId: variantProductId,
            variantId: variantBId,
            orderedQuantity: 25,
            unitCostPaise: 8000,
          },
        ],
      });
      const pId = draft._id.toHexString();
      await PurchaseService.confirmPurchase(shopId, pId, ownerUserId);

      const itemA = draft.items.find((i) => i.variantId?.toHexString() === variantAId)!;
      const itemB = draft.items.find((i) => i.variantId?.toHexString() === variantBId)!;

      // Receive 10 units of Variant A and 20 units of Variant B in ONE atomic request
      const res = await request(app)
        .post(`/api/v1/shops/${shopId}/purchases/${pId}/receive`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          idempotencyKey: randomUUID(),
          items: [
            { purchaseItemId: itemA._id.toHexString(), quantity: 10 },
            { purchaseItemId: itemB._id.toHexString(), quantity: 20 },
          ],
        });

      expect(res.status).toBe(200);
      expect(res.body.data.purchase.status).toBe('partially_received');

      // Verify Variant A inventory = 10
      const invA = await Inventory.findOne({
        shopId,
        productId: variantProductId,
        variantId: variantAId,
      }).select('+quantityOnHand');
      expect(invA?.quantityOnHand).toBe(10);

      // Verify Variant B inventory = 20
      const invB = await Inventory.findOne({
        shopId,
        productId: variantProductId,
        variantId: variantBId,
      }).select('+quantityOnHand');
      expect(invB?.quantityOnHand).toBe(20);

      // Verify 2 StockMovements were created
      const movements = await StockMovement.find({
        shopId,
        productId: variantProductId,
        type: 'purchase',
      });
      expect(movements).toHaveLength(2);
    });

    it('3.2 should receive multiple distinct products (standalone and variant) in a single receipt', async () => {
      const draft = await PurchaseService.createPurchase(shopId, ownerUserId, {
        supplierId: activeSupplierId,
        items: [
          {
            productId: standaloneProductId,
            orderedQuantity: 8,
            unitCostPaise: 20000,
          },
          {
            productId: variantProductId,
            variantId: variantAId,
            orderedQuantity: 12,
            unitCostPaise: 8000,
          },
        ],
      });
      const pId = draft._id.toHexString();
      await PurchaseService.confirmPurchase(shopId, pId, ownerUserId);

      const standaloneItem = draft.items.find((i) => i.productId.toHexString() === standaloneProductId)!;
      const variantItem = draft.items.find((i) => i.variantId?.toHexString() === variantAId)!;

      const res = await request(app)
        .post(`/api/v1/shops/${shopId}/purchases/${pId}/receive`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          idempotencyKey: randomUUID(),
          items: [
            { purchaseItemId: standaloneItem._id.toHexString(), quantity: 8 },
            { purchaseItemId: variantItem._id.toHexString(), quantity: 12 },
          ],
        });

      expect(res.status).toBe(200);
      expect(res.body.data.purchase.status).toBe('received');
      expect(res.body.data.receipt.items).toHaveLength(2);
    });
  });

  describe('4. Idempotency Protections', () => {
    it('4.1 should return identical committed result when retried with the same idempotencyKey and same payload without increasing stock', async () => {
      const draft = await PurchaseService.createPurchase(shopId, ownerUserId, {
        supplierId: activeSupplierId,
        items: [
          {
            productId: standaloneProductId,
            orderedQuantity: 10,
            unitCostPaise: 20000,
          },
        ],
      });
      const pId = draft._id.toHexString();
      await PurchaseService.confirmPurchase(shopId, pId, ownerUserId);
      const purchaseItemId = draft.items[0]._id.toHexString();

      const invBefore = await Inventory.findOne({
        shopId,
        productId: standaloneProductId,
        variantId: null,
      }).select('+quantityOnHand');
      const startQty = invBefore!.quantityOnHand;

      const idempotencyKey = randomUUID();
      const payload = {
        idempotencyKey,
        items: [{ purchaseItemId, quantity: 5 }],
      };

      // Request 1: Original execution
      const res1 = await request(app)
        .post(`/api/v1/shops/${shopId}/purchases/${pId}/receive`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send(payload);

      expect(res1.status).toBe(200);
      expect(res1.body.data.isIdempotentReplay).toBe(false);

      // Verify stock incremented by 5
      const invAfter1 = await Inventory.findOne({
        shopId,
        productId: standaloneProductId,
        variantId: null,
      }).select('+quantityOnHand');
      expect(invAfter1?.quantityOnHand).toBe(startQty + 5);

      // Request 2: Idempotent retry with exact same key and payload
      const res2 = await request(app)
        .post(`/api/v1/shops/${shopId}/purchases/${pId}/receive`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send(payload);

      expect(res2.status).toBe(200);
      expect(res2.body.data.isIdempotentReplay).toBe(true);
      expect(res2.body.data.receipt._id).toBe(res1.body.data.receipt._id);

      // CRITICAL INVARIANT: Inventory MUST NOT increment a second time!
      const invAfter2 = await Inventory.findOne({
        shopId,
        productId: standaloneProductId,
        variantId: null,
      }).select('+quantityOnHand');
      expect(invAfter2?.quantityOnHand).toBe(startQty + 5);
    });

    it('4.2 should return HTTP 409 Conflict when reusing an idempotencyKey with a different payload', async () => {
      const draft = await PurchaseService.createPurchase(shopId, ownerUserId, {
        supplierId: activeSupplierId,
        items: [
          {
            productId: standaloneProductId,
            orderedQuantity: 10,
            unitCostPaise: 20000,
          },
        ],
      });
      const pId = draft._id.toHexString();
      await PurchaseService.confirmPurchase(shopId, pId, ownerUserId);
      const purchaseItemId = draft.items[0]._id.toHexString();

      const sharedKey = randomUUID();

      // Original request with quantity 3
      await request(app)
        .post(`/api/v1/shops/${shopId}/purchases/${pId}/receive`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          idempotencyKey: sharedKey,
          items: [{ purchaseItemId, quantity: 3 }],
        });

      // Mismatched request: same idempotencyKey, but quantity 7!
      const mismatchRes = await request(app)
        .post(`/api/v1/shops/${shopId}/purchases/${pId}/receive`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          idempotencyKey: sharedKey,
          items: [{ purchaseItemId, quantity: 7 }],
        });

      expect(mismatchRes.status).toBe(409);
      expect(mismatchRes.body.success).toBe(false);
      expect(mismatchRes.body.error).toContain('differing payload');
    });

    it('4.3 should handle concurrent duplicate requests safely via E11000 duplicate-key race recovery', async () => {
      const draft = await PurchaseService.createPurchase(shopId, ownerUserId, {
        supplierId: activeSupplierId,
        items: [
          {
            productId: standaloneProductId,
            orderedQuantity: 10,
            unitCostPaise: 20000,
          },
        ],
      });
      const pId = draft._id.toHexString();
      await PurchaseService.confirmPurchase(shopId, pId, ownerUserId);
      const purchaseItemId = draft.items[0]._id.toHexString();

      const invBefore = await Inventory.findOne({
        shopId,
        productId: standaloneProductId,
        variantId: null,
      }).select('+quantityOnHand');
      const startQty = invBefore!.quantityOnHand;

      const sharedKey = randomUUID();
      const payload = {
        idempotencyKey: sharedKey,
        items: [{ purchaseItemId, quantity: 4 }],
      };

      // Launch both requests simultaneously
      const [resA, resB] = await Promise.all([
        request(app)
          .post(`/api/v1/shops/${shopId}/purchases/${pId}/receive`)
          .set('Authorization', `Bearer ${ownerToken}`)
          .send(payload),
        request(app)
          .post(`/api/v1/shops/${shopId}/purchases/${pId}/receive`)
          .set('Authorization', `Bearer ${ownerToken}`)
          .send(payload),
      ]);

      // Both should return HTTP 200 successfully (one original, one replay)
      expect(resA.status).toBe(200);
      expect(resB.status).toBe(200);

      // Verify exactly ONE receipt document exists
      const receipts = await PurchaseReceipt.find({ shopId, idempotencyKey: sharedKey });
      expect(receipts).toHaveLength(1);

      // Inventory incremented by exactly 4 (never 8)
      const invAfter = await Inventory.findOne({
        shopId,
        productId: standaloneProductId,
        variantId: null,
      }).select('+quantityOnHand');
      expect(invAfter?.quantityOnHand).toBe(startQty + 4);
    });

    it('4.4 should return original receipt and preserve original notes without payload mismatch when retrying with different notes', async () => {
      const draft = await PurchaseService.createPurchase(shopId, ownerUserId, {
        supplierId: activeSupplierId,
        items: [
          {
            productId: standaloneProductId,
            orderedQuantity: 10,
            unitCostPaise: 20000,
          },
        ],
      });
      const pId = draft._id.toHexString();
      await PurchaseService.confirmPurchase(shopId, pId, ownerUserId);
      const purchaseItemId = draft.items[0]._id.toHexString();

      const invBefore = await Inventory.findOne({
        shopId,
        productId: standaloneProductId,
        variantId: null,
      }).select('+quantityOnHand');
      const startQty = invBefore!.quantityOnHand;

      const idempotencyKey = randomUUID();

      // Request 1: Original receipt with initial notes
      const res1 = await request(app)
        .post(`/api/v1/shops/${shopId}/purchases/${pId}/receive`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          idempotencyKey,
          items: [{ purchaseItemId, quantity: 3 }],
          notes: 'Original note: Courier box 1 received in good condition',
        });

      expect(res1.status).toBe(200);
      expect(res1.body.data.isIdempotentReplay).toBe(false);
      expect(res1.body.data.receipt.notes).toBe('Original note: Courier box 1 received in good condition');

      // Request 2: Retry with exact same items but DIFFERENT notes
      const res2 = await request(app)
        .post(`/api/v1/shops/${shopId}/purchases/${pId}/receive`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          idempotencyKey,
          items: [{ purchaseItemId, quantity: 3 }],
          notes: 'Retry attempt note: Different note from network retry',
        });

      expect(res2.status).toBe(200);
      expect(res2.body.data.isIdempotentReplay).toBe(true);
      expect(res2.body.data.receipt._id).toBe(res1.body.data.receipt._id);
      // Critical check: Original notes remain preserved and are NOT overwritten
      expect(res2.body.data.receipt.notes).toBe('Original note: Courier box 1 received in good condition');

      // Stock was incremented exactly once (startQty + 3)
      const invAfter = await Inventory.findOne({
        shopId,
        productId: standaloneProductId,
        variantId: null,
      }).select('+quantityOnHand');
      expect(invAfter?.quantityOnHand).toBe(startQty + 3);
    });

    it('4.5 should safely recover from E11000 race when MongoDB omits keyPattern (relying on message or keyValue)', async () => {
      const draft = await PurchaseService.createPurchase(shopId, ownerUserId, {
        supplierId: activeSupplierId,
        items: [
          {
            productId: standaloneProductId,
            orderedQuantity: 10,
            unitCostPaise: 20000,
          },
        ],
      });
      const pId = draft._id.toHexString();
      await PurchaseService.confirmPurchase(shopId, pId, ownerUserId);
      const purchaseItemId = draft.items[0]._id.toHexString();

      const invBefore = await Inventory.findOne({
        shopId,
        productId: standaloneProductId,
        variantId: null,
      }).select('+quantityOnHand');
      const startQty = invBefore!.quantityOnHand;

      const idempotencyKey = randomUUID();
      const payload = {
        idempotencyKey,
        items: [{ purchaseItemId, quantity: 2 }],
      };

      // 1. Commit the winning request (Request A) so its receipt and stock exist in DB
      const res1 = await request(app)
        .post(`/api/v1/shops/${shopId}/purchases/${pId}/receive`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send(payload);
      expect(res1.status).toBe(200);
      expect(res1.body.data.isIdempotentReplay).toBe(false);

      // Verify stock was incremented by 2
      const invAfterRes1 = await Inventory.findOne({
        shopId,
        productId: standaloneProductId,
        variantId: null,
      }).select('+quantityOnHand');
      expect(invAfterRes1?.quantityOnHand).toBe(startQty + 2);

      // Verify exactly 1 stock movement exists for this purchase so far
      const movementsBefore = await StockMovement.find({
        shopId,
        reference: `PUR-${pId}`,
        type: 'purchase',
      });
      expect(movementsBefore).toHaveLength(1);

      // 2. Simulate concurrent race for Request B:
      // In a true race, Request B started before Request A committed, so:
      // - Initial fast-path findOne check returns null
      // - In-transaction findOne check returns null
      // - Request B executes mutations inside transaction
      // - PurchaseReceipt.create throws E11000 with keyPattern omitted
      // - Transaction aborts & rolls back
      // - Catch block executes recovery findOne (Call 3+), which queries real DB, locates Request A's receipt, and returns replay!
      let findOneCount = 0;
      const originalFindOne = PurchaseReceipt.findOne.bind(PurchaseReceipt);

      const findSpy = vi.spyOn(PurchaseReceipt, 'findOne').mockImplementation((...args: any[]) => {
        findOneCount++;
        if (findOneCount <= 2) {
          // Calls 1 & 2: Simulate receipt not yet visible/committed during pre-checks
          const mockQuery: any = {
            populate: vi.fn().mockReturnThis(),
            session: vi.fn().mockReturnThis(),
            then: (resolve: any) => Promise.resolve(null).then(resolve),
            catch: (reject: any) => Promise.resolve(null).catch(reject),
          };
          return mockQuery;
        }
        // Call 3 (catch block recovery lookup): invoke real findOne to query MongoDB
        return originalFindOne(...args);
      });

      const e11000Error: any = new Error(
        `E11000 duplicate key error collection: purchaseReceipts index: shopId_1_idempotencyKey_1 dup key: { shopId: ObjectId('${shopId}'), idempotencyKey: "${idempotencyKey}" }`
      );
      e11000Error.code = 11000;
      e11000Error.keyPattern = undefined; // Crucial: MongoDB omitted keyPattern
      e11000Error.keyValue = { shopId, idempotencyKey };

      const createSpy = vi.spyOn(PurchaseReceipt, 'create').mockRejectedValueOnce(e11000Error);

      try {
        const res2 = await request(app)
          .post(`/api/v1/shops/${shopId}/purchases/${pId}/receive`)
          .set('Authorization', `Bearer ${ownerToken}`)
          .send(payload);

        // Assert mocked E11000 branch was genuinely executed
        expect(createSpy).toHaveBeenCalledTimes(1);
        expect(findOneCount).toBeGreaterThanOrEqual(3);

        // Assert response is a valid idempotent replay
        expect(res2.status).toBe(200);
        expect(res2.body.data.isIdempotentReplay).toBe(true);
        expect(res2.body.data.receipt._id).toBe(res1.body.data.receipt._id);

        // Assert inventory is NOT duplicated (still startQty + 2, NOT + 4)
        const invFinal = await Inventory.findOne({
          shopId,
          productId: standaloneProductId,
          variantId: null,
        }).select('+quantityOnHand');
        expect(invFinal?.quantityOnHand).toBe(startQty + 2);

        // Assert StockMovements are NOT duplicated (still exactly 1 for this purchase)
        const movementsFinal = await StockMovement.find({
          shopId,
          reference: `PUR-${pId}`,
          type: 'purchase',
        });
        expect(movementsFinal).toHaveLength(1);
      } finally {
        createSpy.mockRestore();
        findSpy.mockRestore();
      }
    });

    it('4.6 should rethrow and NOT treat unrelated unique index violation as an idempotency replay', async () => {
      const draft = await PurchaseService.createPurchase(shopId, ownerUserId, {
        supplierId: activeSupplierId,
        items: [
          {
            productId: standaloneProductId,
            orderedQuantity: 10,
            unitCostPaise: 20000,
          },
        ],
      });
      const pId = draft._id.toHexString();
      await PurchaseService.confirmPurchase(shopId, pId, ownerUserId);
      const purchaseItemId = draft.items[0]._id.toHexString();

      const idempotencyKey = randomUUID();

      // Mock PurchaseReceipt.create to throw an E11000 for an unrelated index (e.g. sku_1)
      const unrelatedError: any = new Error(
        'E11000 duplicate key error collection: products index: sku_1 dup key: { sku: "DUPLICATE-SKU" }'
      );
      unrelatedError.code = 11000;
      unrelatedError.keyPattern = { sku: 1 };

      const spy = vi.spyOn(PurchaseReceipt, 'create').mockRejectedValueOnce(unrelatedError);

      try {
        const res = await request(app)
          .post(`/api/v1/shops/${shopId}/purchases/${pId}/receive`)
          .set('Authorization', `Bearer ${ownerToken}`)
          .send({
            idempotencyKey,
            items: [{ purchaseItemId, quantity: 2 }],
          });

        expect(spy).toHaveBeenCalledTimes(1);
        // Must NOT be 200 (not treated as replay); falls through to unhandled 500
        expect(res.status).toBe(500);
      } finally {
        spy.mockRestore();
      }
    });

    it('4.7 should return HTTP 409 Conflict when E11000 occurs on idempotency key but no committed receipt exists in DB', async () => {
      const draft = await PurchaseService.createPurchase(shopId, ownerUserId, {
        supplierId: activeSupplierId,
        items: [
          {
            productId: standaloneProductId,
            orderedQuantity: 10,
            unitCostPaise: 20000,
          },
        ],
      });
      const pId = draft._id.toHexString();
      await PurchaseService.confirmPurchase(shopId, pId, ownerUserId);
      const purchaseItemId = draft.items[0]._id.toHexString();

      const idempotencyKey = randomUUID();

      // Mock PurchaseReceipt.create to throw E11000 on idempotencyKey
      const e11000Error: any = new Error(
        `E11000 duplicate key error collection: purchaseReceipts index: shopId_1_idempotencyKey_1 dup key: { idempotencyKey: "${idempotencyKey}" }`
      );
      e11000Error.code = 11000;
      e11000Error.keyPattern = { idempotencyKey: 1 };

      const spy = vi.spyOn(PurchaseReceipt, 'create').mockRejectedValueOnce(e11000Error);

      try {
        const res = await request(app)
          .post(`/api/v1/shops/${shopId}/purchases/${pId}/receive`)
          .set('Authorization', `Bearer ${ownerToken}`)
          .send({
            idempotencyKey,
            items: [{ purchaseItemId, quantity: 2 }],
          });

        expect(spy).toHaveBeenCalledTimes(1);
        expect(res.status).toBe(409);
        expect(res.body.success).toBe(false);
        expect(res.body.error).toContain('conflict');
      } finally {
        spy.mockRestore();
      }
    });
  });

  describe('5. Concurrency & Over-Receiving Protection', () => {
    it('5.1 should reject over-receiving when requested quantity exceeds remaining quantity (409 Conflict)', async () => {
      const draft = await PurchaseService.createPurchase(shopId, ownerUserId, {
        supplierId: activeSupplierId,
        items: [
          {
            productId: standaloneProductId,
            orderedQuantity: 10,
            unitCostPaise: 20000,
          },
        ],
      });
      const pId = draft._id.toHexString();
      await PurchaseService.confirmPurchase(shopId, pId, ownerUserId);
      const purchaseItemId = draft.items[0]._id.toHexString();

      // Receive 8 units
      await request(app)
        .post(`/api/v1/shops/${shopId}/purchases/${pId}/receive`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          idempotencyKey: randomUUID(),
          items: [{ purchaseItemId, quantity: 8 }],
        });

      // Attempt to receive 5 units when only 2 remain!
      const excessRes = await request(app)
        .post(`/api/v1/shops/${shopId}/purchases/${pId}/receive`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          idempotencyKey: randomUUID(),
          items: [{ purchaseItemId, quantity: 5 }],
        });

      expect(excessRes.status).toBe(409);
      expect(excessRes.body.success).toBe(false);
      expect(excessRes.body.error).toContain('exceeds remaining quantity');
    });

    it('5.2 should safely serialize concurrent requests against limited remaining quantity (no over-receiving)', async () => {
      // Ordered 50, remaining 10
      const draft = await PurchaseService.createPurchase(shopId, ownerUserId, {
        supplierId: activeSupplierId,
        items: [
          {
            productId: standaloneProductId,
            orderedQuantity: 50,
            unitCostPaise: 20000,
          },
        ],
      });
      const pId = draft._id.toHexString();
      await PurchaseService.confirmPurchase(shopId, pId, ownerUserId);
      const purchaseItemId = draft.items[0]._id.toHexString();

      // Receive 40
      await request(app)
        .post(`/api/v1/shops/${shopId}/purchases/${pId}/receive`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          idempotencyKey: randomUUID(),
          items: [{ purchaseItemId, quantity: 40 }],
        });

      // Launch TWO concurrent requests each trying to receive 10 (different idempotency keys)
      const [res1, res2] = await Promise.all([
        request(app)
          .post(`/api/v1/shops/${shopId}/purchases/${pId}/receive`)
          .set('Authorization', `Bearer ${ownerToken}`)
          .send({
            idempotencyKey: randomUUID(),
            items: [{ purchaseItemId, quantity: 10 }],
          }),
        request(app)
          .post(`/api/v1/shops/${shopId}/purchases/${pId}/receive`)
          .set('Authorization', `Bearer ${ownerToken}`)
          .send({
            idempotencyKey: randomUUID(),
            items: [{ purchaseItemId, quantity: 10 }],
          }),
      ]);

      const statuses = [res1.status, res2.status].sort();
      // Exactly one succeeds (200), and the second fails with 409 Conflict (NEVER 500)
      expect(statuses).toEqual([200, 409]);

      // CRITICAL INVARIANT: Total received quantity MUST BE exactly 50 (NEVER 60)
      const freshPurchase = await Purchase.findById(pId);
      expect(freshPurchase?.items[0].receivedQuantity).toBe(50);
      expect(freshPurchase?.status).toBe('received');
    });

    it('5.3 should reject receiving with unknown/non-existent purchaseItemId (422 Unprocessable Entity)', async () => {
      const draft = await PurchaseService.createPurchase(shopId, ownerUserId, {
        supplierId: activeSupplierId,
        items: [
          {
            productId: standaloneProductId,
            orderedQuantity: 5,
            unitCostPaise: 20000,
          },
        ],
      });
      const pId = draft._id.toHexString();
      await PurchaseService.confirmPurchase(shopId, pId, ownerUserId);

      const fakeItemId = new mongoose.Types.ObjectId().toHexString();

      const res = await request(app)
        .post(`/api/v1/shops/${shopId}/purchases/${pId}/receive`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          idempotencyKey: randomUUID(),
          items: [{ purchaseItemId: fakeItemId, quantity: 2 }],
        });

      expect(res.status).toBe(422);
      expect(res.body.success).toBe(false);
      expect(res.body.error).toContain('not found on this purchase');
    });
  });

  describe('6. Lifecycle & Status Transition Safeguards', () => {
    it('6.1 should reject receiving an unconfirmed (draft) purchase (409 Conflict)', async () => {
      const draft = await PurchaseService.createPurchase(shopId, ownerUserId, {
        supplierId: activeSupplierId,
        items: [
          {
            productId: standaloneProductId,
            orderedQuantity: 5,
            unitCostPaise: 20000,
          },
        ],
      });
      const pId = draft._id.toHexString();

      const res = await request(app)
        .post(`/api/v1/shops/${shopId}/purchases/${pId}/receive`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          idempotencyKey: randomUUID(),
          items: [{ purchaseItemId: draft.items[0]._id.toHexString(), quantity: 5 }],
        });

      expect(res.status).toBe(409);
      expect(res.body.success).toBe(false);
      expect(res.body.error).toContain('Cannot receive stock for a draft purchase');
    });

    it('6.2 should reject receiving a cancelled purchase (409 Conflict)', async () => {
      const draft = await PurchaseService.createPurchase(shopId, ownerUserId, {
        supplierId: activeSupplierId,
        items: [
          {
            productId: standaloneProductId,
            orderedQuantity: 5,
            unitCostPaise: 20000,
          },
        ],
      });
      const pId = draft._id.toHexString();
      await PurchaseService.cancelPurchase(shopId, pId, ownerUserId, 'owner');

      const res = await request(app)
        .post(`/api/v1/shops/${shopId}/purchases/${pId}/receive`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          idempotencyKey: randomUUID(),
          items: [{ purchaseItemId: draft.items[0]._id.toHexString(), quantity: 5 }],
        });

      expect(res.status).toBe(409);
      expect(res.body.success).toBe(false);
      expect(res.body.error).toContain('Cannot receive stock for a cancelled purchase');
    });

    it('6.3 should reject receiving an already fully received purchase (409 Conflict)', async () => {
      const draft = await PurchaseService.createPurchase(shopId, ownerUserId, {
        supplierId: activeSupplierId,
        items: [
          {
            productId: standaloneProductId,
            orderedQuantity: 5,
            unitCostPaise: 20000,
          },
        ],
      });
      const pId = draft._id.toHexString();
      await PurchaseService.confirmPurchase(shopId, pId, ownerUserId);

      // Fully receive
      await request(app)
        .post(`/api/v1/shops/${shopId}/purchases/${pId}/receive`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          idempotencyKey: randomUUID(),
          items: [{ purchaseItemId: draft.items[0]._id.toHexString(), quantity: 5 }],
        });

      // Try receiving again with new key
      const res = await request(app)
        .post(`/api/v1/shops/${shopId}/purchases/${pId}/receive`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          idempotencyKey: randomUUID(),
          items: [{ purchaseItemId: draft.items[0]._id.toHexString(), quantity: 1 }],
        });

      expect(res.status).toBe(409);
      expect(res.body.success).toBe(false);
      expect(res.body.error).toContain('already been fully received');
    });

    it('6.4 should allow receiving without payment (payment and receiving remain logically independent)', async () => {
      const draft = await PurchaseService.createPurchase(shopId, ownerUserId, {
        supplierId: activeSupplierId,
        items: [
          {
            productId: standaloneProductId,
            orderedQuantity: 5,
            unitCostPaise: 20000,
          },
        ],
      });
      const pId = draft._id.toHexString();
      await PurchaseService.confirmPurchase(shopId, pId, ownerUserId);

      // Receive without paying
      const res = await request(app)
        .post(`/api/v1/shops/${shopId}/purchases/${pId}/receive`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          idempotencyKey: randomUUID(),
          items: [{ purchaseItemId: draft.items[0]._id.toHexString(), quantity: 5 }],
        });

      expect(res.status).toBe(200);
      expect(res.body.data.purchase.status).toBe('received');
      // Payment status remains unpaid
      expect(res.body.data.purchase.payment.status).toBe('unpaid');
      expect(res.body.data.purchase.payment.paidAmountPaise).toBe(0);
    });

    it('6.5 should reject receiving if a product is archived before receiving (422 Unprocessable Entity)', async () => {
      // Create a temporary product and archive it
      const tempProd = await Product.create({
        shopId,
        name: 'Temporary Discontinued Cable',
        sku: 'CBL-TEMP-DISC',
        unit: 'pcs',
        costPrice: 50,
        sellingPrice: 100,
        hasVariants: false,
        variants: [],
        status: 'active',
        lowStockThreshold: 2,
        createdBy: ownerUserId,
        updatedBy: ownerUserId,
      });

      await Inventory.create({
        shopId,
        productId: tempProd._id,
        variantId: null,
        quantityOnHand: 0,
        reservedQuantity: 0,
        updatedBy: ownerUserId,
      });

      const draft = await PurchaseService.createPurchase(shopId, ownerUserId, {
        supplierId: activeSupplierId,
        items: [
          {
            productId: tempProd._id.toHexString(),
            orderedQuantity: 5,
            unitCostPaise: 5000,
          },
        ],
      });
      const pId = draft._id.toHexString();
      await PurchaseService.confirmPurchase(shopId, pId, ownerUserId);

      // Now archive the product
      tempProd.status = 'archived';
      await tempProd.save();

      // Attempt receive
      const res = await request(app)
        .post(`/api/v1/shops/${shopId}/purchases/${pId}/receive`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          idempotencyKey: randomUUID(),
          items: [{ purchaseItemId: draft.items[0]._id.toHexString(), quantity: 5 }],
        });

      expect(res.status).toBe(422);
      expect(res.body.success).toBe(false);
      expect(res.body.error).toContain('archived');
    });
  });

  describe('7. RBAC & Tenant Isolation', () => {
    it('7.1 should allow Owner, Admin, and Manager to receive stock', async () => {
      for (const token of [ownerToken, adminToken, managerToken]) {
        const draft = await PurchaseService.createPurchase(shopId, ownerUserId, {
          supplierId: activeSupplierId,
          items: [
            {
              productId: standaloneProductId,
              orderedQuantity: 2,
              unitCostPaise: 20000,
            },
          ],
        });
        const pId = draft._id.toHexString();
        await PurchaseService.confirmPurchase(shopId, pId, ownerUserId);

        const res = await request(app)
          .post(`/api/v1/shops/${shopId}/purchases/${pId}/receive`)
          .set('Authorization', `Bearer ${token}`)
          .send({
            idempotencyKey: randomUUID(),
            items: [{ purchaseItemId: draft.items[0]._id.toHexString(), quantity: 2 }],
          });

        expect(res.status).toBe(200);
      }
    });

    it('7.2 should reject Cashier and Staff with 403 Forbidden', async () => {
      for (const token of [cashierToken, staffToken]) {
        const draft = await PurchaseService.createPurchase(shopId, ownerUserId, {
          supplierId: activeSupplierId,
          items: [
            {
              productId: standaloneProductId,
              orderedQuantity: 2,
              unitCostPaise: 20000,
            },
          ],
        });
        const pId = draft._id.toHexString();
        await PurchaseService.confirmPurchase(shopId, pId, ownerUserId);

        const res = await request(app)
          .post(`/api/v1/shops/${shopId}/purchases/${pId}/receive`)
          .set('Authorization', `Bearer ${token}`)
          .send({
            idempotencyKey: randomUUID(),
            items: [{ purchaseItemId: draft.items[0]._id.toHexString(), quantity: 2 }],
          });

        expect(res.status).toBe(403);
      }
    });

    it('7.3 should reject cross-shop receiving (Shop A cannot receive for Shop B)', async () => {
      const draft = await PurchaseService.createPurchase(shopId, ownerUserId, {
        supplierId: activeSupplierId,
        items: [
          {
            productId: standaloneProductId,
            orderedQuantity: 2,
            unitCostPaise: 20000,
          },
        ],
      });
      const pId = draft._id.toHexString();
      await PurchaseService.confirmPurchase(shopId, pId, ownerUserId);

      // Attempt receiving using otherShopId in URL
      const res = await request(app)
        .post(`/api/v1/shops/${otherShopId}/purchases/${pId}/receive`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          idempotencyKey: randomUUID(),
          items: [{ purchaseItemId: draft.items[0]._id.toHexString(), quantity: 2 }],
        });

      // Tenant middleware rejects because owner is not member of otherShopId (403) or 404
      expect([403, 404]).toContain(res.status);
    });
  });

  describe('8. Multi-Document Transaction Rollback', () => {
    it('8.1 should atomically roll back all writes if stock movement creation fails', async () => {
      const draft = await PurchaseService.createPurchase(shopId, ownerUserId, {
        supplierId: activeSupplierId,
        items: [
          {
            productId: standaloneProductId,
            orderedQuantity: 10,
            unitCostPaise: 20000,
          },
        ],
      });
      const pId = draft._id.toHexString();
      await PurchaseService.confirmPurchase(shopId, pId, ownerUserId);

      const invBefore = await Inventory.findOne({
        shopId,
        productId: standaloneProductId,
        variantId: null,
      }).select('+quantityOnHand');
      const startQty = invBefore!.quantityOnHand;

      // Mock StockMovement.create to throw inside the transaction
      const spy = vi.spyOn(StockMovement, 'create').mockRejectedValueOnce(new Error('Simulated StockMovement failure'));

      const idempotencyKey = randomUUID();
      try {
        await expect(
          PurchaseService.receivePurchase(shopId, pId, ownerUserId, {
            idempotencyKey,
            items: [{ purchaseItemId: draft.items[0]._id.toHexString(), quantity: 5 }],
          })
        ).rejects.toThrow('Simulated StockMovement failure');

        expect(spy).toHaveBeenCalledTimes(1);

        // 1. Inventory was NOT increased
        const invAfter = await Inventory.findOne({
          shopId,
          productId: standaloneProductId,
          variantId: null,
        }).select('+quantityOnHand');
        expect(invAfter?.quantityOnHand).toBe(startQty);

        // 2. Purchase line item receivedQuantity remains 0
        const freshPurchase = await Purchase.findById(pId);
        expect(freshPurchase?.items[0].receivedQuantity).toBe(0);
        expect(freshPurchase?.status).toBe('confirmed');

        // 3. Receipt was NOT committed
        const receipt = await PurchaseReceipt.findOne({ shopId, idempotencyKey });
        expect(receipt).toBeNull();
      } finally {
        spy.mockRestore();
      }
    });

    it('8.2 should atomically roll back all writes if inventory update fails', async () => {
      const draft = await PurchaseService.createPurchase(shopId, ownerUserId, {
        supplierId: activeSupplierId,
        items: [
          {
            productId: standaloneProductId,
            orderedQuantity: 10,
            unitCostPaise: 20000,
          },
        ],
      });
      const pId = draft._id.toHexString();
      await PurchaseService.confirmPurchase(shopId, pId, ownerUserId);

      // Mock Inventory.findOneAndUpdate to return null (simulating concurrent collision or unexpected error)
      const spy = vi.spyOn(Inventory, 'findOneAndUpdate').mockResolvedValueOnce(null as any);

      const idempotencyKey = randomUUID();
      try {
        await expect(
          PurchaseService.receivePurchase(shopId, pId, ownerUserId, {
            idempotencyKey,
            items: [{ purchaseItemId: draft.items[0]._id.toHexString(), quantity: 5 }],
          })
        ).rejects.toThrow(/concurrently/i);

        expect(spy).toHaveBeenCalledTimes(1);

        // Verify purchase remains confirmed and receivedQuantity is 0
        const freshPurchase = await Purchase.findById(pId);
        expect(freshPurchase?.items[0].receivedQuantity).toBe(0);
        expect(freshPurchase?.status).toBe('confirmed');

        // Verify no receipt committed
        const receipt = await PurchaseReceipt.findOne({ shopId, idempotencyKey });
        expect(receipt).toBeNull();
      } finally {
        spy.mockRestore();
      }
    });
  });

  describe('9. Invariant Verification: No Stock Increase During Draft, Confirm, or Pay', () => {
    it('9.1 should never increase inventory during createPurchase, confirmPurchase, or recordPayment', async () => {
      const invBefore = await Inventory.findOne({
        shopId,
        productId: standaloneProductId,
        variantId: null,
      }).select('+quantityOnHand');
      const startQty = invBefore!.quantityOnHand;

      // 1. Create draft
      const draft = await PurchaseService.createPurchase(shopId, ownerUserId, {
        supplierId: activeSupplierId,
        items: [
          {
            productId: standaloneProductId,
            orderedQuantity: 30,
            unitCostPaise: 20000,
          },
        ],
      });
      const pId = draft._id.toHexString();

      let invCheck = await Inventory.findOne({ shopId, productId: standaloneProductId, variantId: null }).select('+quantityOnHand');
      expect(invCheck?.quantityOnHand).toBe(startQty);

      // 2. Confirm draft
      await PurchaseService.confirmPurchase(shopId, pId, ownerUserId);
      invCheck = await Inventory.findOne({ shopId, productId: standaloneProductId, variantId: null }).select('+quantityOnHand');
      expect(invCheck?.quantityOnHand).toBe(startQty);

      // 3. Record full payment
      await PurchaseService.recordPayment(shopId, pId, ownerUserId, { method: 'bank_transfer' });
      invCheck = await Inventory.findOne({ shopId, productId: standaloneProductId, variantId: null }).select('+quantityOnHand');
      expect(invCheck?.quantityOnHand).toBe(startQty); // Stock MUST still be untouched!
    });

    it('9.2 should preserve financial totals, tax, and item prices across receiving operations', async () => {
      const draft = await PurchaseService.createPurchase(shopId, ownerUserId, {
        supplierId: activeSupplierId,
        taxMode: 'exclusive',
        items: [
          {
            productId: standaloneProductId,
            orderedQuantity: 10,
            unitCostPaise: 15000,
            taxRatePct: 18,
            discountPaise: 1000,
          },
        ],
      });
      const pId = draft._id.toHexString();
      await PurchaseService.confirmPurchase(shopId, pId, ownerUserId);

      const originalSubtotal = draft.subtotalPaise;
      const originalTax = draft.totalTaxPaise;
      const originalGrandTotal = draft.grandTotalPaise;
      const originalLineUnitCost = draft.items[0].unitCostPaise;

      // Partially receive
      await request(app)
        .post(`/api/v1/shops/${shopId}/purchases/${pId}/receive`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          idempotencyKey: randomUUID(),
          items: [{ purchaseItemId: draft.items[0]._id.toHexString(), quantity: 5 }],
        });

      const partiallyReceived = await Purchase.findById(pId);
      expect(partiallyReceived?.subtotalPaise).toBe(originalSubtotal);
      expect(partiallyReceived?.totalTaxPaise).toBe(originalTax);
      expect(partiallyReceived?.grandTotalPaise).toBe(originalGrandTotal);
      expect(partiallyReceived?.items[0].unitCostPaise).toBe(originalLineUnitCost);

      // Fully receive remainder
      await request(app)
        .post(`/api/v1/shops/${shopId}/purchases/${pId}/receive`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          idempotencyKey: randomUUID(),
          items: [{ purchaseItemId: draft.items[0]._id.toHexString(), quantity: 5 }],
        });

      const fullyReceived = await Purchase.findById(pId);
      expect(fullyReceived?.subtotalPaise).toBe(originalSubtotal);
      expect(fullyReceived?.totalTaxPaise).toBe(originalTax);
      expect(fullyReceived?.grandTotalPaise).toBe(originalGrandTotal);
      expect(fullyReceived?.items[0].unitCostPaise).toBe(originalLineUnitCost);
    });
  });

  describe('10. GET /receipts Endpoint', () => {
    it('10.1 should list all receipts for a purchase', async () => {
      const draft = await PurchaseService.createPurchase(shopId, ownerUserId, {
        supplierId: activeSupplierId,
        items: [
          {
            productId: standaloneProductId,
            orderedQuantity: 10,
            unitCostPaise: 20000,
          },
        ],
      });
      const pId = draft._id.toHexString();
      await PurchaseService.confirmPurchase(shopId, pId, ownerUserId);

      // Record 2 receipts
      const key1 = randomUUID();
      const key2 = randomUUID();
      await request(app)
        .post(`/api/v1/shops/${shopId}/purchases/${pId}/receive`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          idempotencyKey: key1,
          items: [{ purchaseItemId: draft.items[0]._id.toHexString(), quantity: 3 }],
        });

      await request(app)
        .post(`/api/v1/shops/${shopId}/purchases/${pId}/receive`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          idempotencyKey: key2,
          items: [{ purchaseItemId: draft.items[0]._id.toHexString(), quantity: 4 }],
        });

      const res = await request(app)
        .get(`/api/v1/shops/${shopId}/purchases/${pId}/receipts`)
        .set('Authorization', `Bearer ${ownerToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data).toHaveLength(2);
      expect(res.body.data[0].receivedBy).toBeDefined();
      const keys = res.body.data.map((r: { idempotencyKey?: string }) => r.idempotencyKey);
      expect(keys).toContain(key1);
      expect(keys).toContain(key2);
    });
  });

  describe('11. Transaction Conflict & Error Mapping Safeguards', () => {
    it('11.1 should map MongoServerError code 112 (WriteConflict) to HTTP 409 Conflict', async () => {
      const draft = await PurchaseService.createPurchase(shopId, ownerUserId, {
        supplierId: activeSupplierId,
        items: [
          {
            productId: standaloneProductId,
            orderedQuantity: 10,
            unitCostPaise: 20000,
          },
        ],
      });
      const pId = draft._id.toHexString();
      await PurchaseService.confirmPurchase(shopId, pId, ownerUserId);
      const purchaseItemId = draft.items[0]._id.toHexString();

      // Mock PurchaseReceipt.create to throw a WriteConflict error
      const writeConflictError: any = new Error('WriteConflict error: transaction aborted due to write conflict');
      writeConflictError.name = 'MongoServerError';
      writeConflictError.code = 112;
      writeConflictError.codeName = 'WriteConflict';

      const spy = vi.spyOn(PurchaseReceipt, 'create').mockRejectedValueOnce(writeConflictError);

      try {
        const res = await request(app)
          .post(`/api/v1/shops/${shopId}/purchases/${pId}/receive`)
          .set('Authorization', `Bearer ${ownerToken}`)
          .send({
            idempotencyKey: randomUUID(),
            items: [{ purchaseItemId, quantity: 2 }],
          });

        expect(spy).toHaveBeenCalledTimes(1);
        expect(res.status).toBe(409);
        expect(res.body.success).toBe(false);
        expect(res.body.error).toContain('concurrent');
      } finally {
        spy.mockRestore();
      }
    });

    it('11.2 should map TransientTransactionError to HTTP 409 Conflict when retries are exhausted', async () => {
      const draft = await PurchaseService.createPurchase(shopId, ownerUserId, {
        supplierId: activeSupplierId,
        items: [
          {
            productId: standaloneProductId,
            orderedQuantity: 10,
            unitCostPaise: 20000,
          },
        ],
      });
      const pId = draft._id.toHexString();
      await PurchaseService.confirmPurchase(shopId, pId, ownerUserId);
      const purchaseItemId = draft.items[0]._id.toHexString();

      // Mock to throw TransientTransactionError
      const transientError: any = new Error('Transaction was aborted due to transient conflict');
      transientError.name = 'MongoServerError';
      transientError.errorLabels = ['TransientTransactionError'];
      transientError.hasErrorLabel = (label: string) => label === 'TransientTransactionError';

      const spy = vi.spyOn(PurchaseReceipt, 'create').mockRejectedValueOnce(transientError);

      try {
        const res = await request(app)
          .post(`/api/v1/shops/${shopId}/purchases/${pId}/receive`)
          .set('Authorization', `Bearer ${ownerToken}`)
          .send({
            idempotencyKey: randomUUID(),
            items: [{ purchaseItemId, quantity: 2 }],
          });

        expect(spy).toHaveBeenCalledTimes(1);
        expect(res.status).toBe(409);
        expect(res.body.success).toBe(false);
        expect(res.body.error).toContain('concurrent');
      } finally {
        spy.mockRestore();
      }
    });

    it('11.3 should map Mongoose VersionError to HTTP 409 Conflict', async () => {
      const draft = await PurchaseService.createPurchase(shopId, ownerUserId, {
        supplierId: activeSupplierId,
        items: [
          {
            productId: standaloneProductId,
            orderedQuantity: 10,
            unitCostPaise: 20000,
          },
        ],
      });
      const pId = draft._id.toHexString();
      await PurchaseService.confirmPurchase(shopId, pId, ownerUserId);
      const purchaseItemId = draft.items[0]._id.toHexString();

      // Mock to throw VersionError
      const versionError: any = new Error('No matching document found for id version');
      versionError.name = 'VersionError';

      const spy = vi.spyOn(PurchaseReceipt, 'create').mockRejectedValueOnce(versionError);

      try {
        const res = await request(app)
          .post(`/api/v1/shops/${shopId}/purchases/${pId}/receive`)
          .set('Authorization', `Bearer ${ownerToken}`)
          .send({
            idempotencyKey: randomUUID(),
            items: [{ purchaseItemId, quantity: 2 }],
          });

        expect(spy).toHaveBeenCalledTimes(1);
        expect(res.status).toBe(409);
        expect(res.body.success).toBe(false);
        expect(res.body.error).toContain('concurrent');
      } finally {
        spy.mockRestore();
      }
    });

    it('11.4 should preserve HTTP 500 for unrelated database errors (not converting to 409)', async () => {
      const draft = await PurchaseService.createPurchase(shopId, ownerUserId, {
        supplierId: activeSupplierId,
        items: [
          {
            productId: standaloneProductId,
            orderedQuantity: 10,
            unitCostPaise: 20000,
          },
        ],
      });
      const pId = draft._id.toHexString();
      await PurchaseService.confirmPurchase(shopId, pId, ownerUserId);
      const purchaseItemId = draft.items[0]._id.toHexString();

      // Mock to throw unrelated error
      const unrelatedError: any = new Error('Database server reached max socket connections');
      unrelatedError.name = 'MongoNetworkError';
      unrelatedError.code = 99999;

      const spy = vi.spyOn(PurchaseReceipt, 'create').mockRejectedValueOnce(unrelatedError);

      try {
        const res = await request(app)
          .post(`/api/v1/shops/${shopId}/purchases/${pId}/receive`)
          .set('Authorization', `Bearer ${ownerToken}`)
          .send({
            idempotencyKey: randomUUID(),
            items: [{ purchaseItemId, quantity: 2 }],
          });

        expect(spy).toHaveBeenCalledTimes(1);
        // Unrelated database error MUST result in 500, never 409!
        expect(res.status).toBe(500);
      } finally {
        spy.mockRestore();
      }
    });

    it('11.5 should verify that concurrent receiving requests under burst load never cause over-receiving', async () => {
      const draft = await PurchaseService.createPurchase(shopId, ownerUserId, {
        supplierId: activeSupplierId,
        items: [
          {
            productId: standaloneProductId,
            orderedQuantity: 20,
            unitCostPaise: 20000,
          },
        ],
      });
      const pId = draft._id.toHexString();
      await PurchaseService.confirmPurchase(shopId, pId, ownerUserId);
      const purchaseItemId = draft.items[0]._id.toHexString();

      const invBefore = await Inventory.findOne({
        shopId,
        productId: standaloneProductId,
        variantId: null,
      }).select('+quantityOnHand');
      const startQty = invBefore!.quantityOnHand;

      // Launch 5 concurrent requests, each asking to receive 10 units (total attempted = 50, but ordered = 20)
      const burstRequests = Array.from({ length: 5 }, () =>
        request(app)
          .post(`/api/v1/shops/${shopId}/purchases/${pId}/receive`)
          .set('Authorization', `Bearer ${ownerToken}`)
          .send({
            idempotencyKey: randomUUID(),
            items: [{ purchaseItemId, quantity: 10 }],
          })
      );

      const responses = await Promise.all(burstRequests);
      const statusCodes = responses.map((r) => r.status);

      // All responses must be either 200 (success) or 409 (conflict)
      for (const status of statusCodes) {
        expect([200, 409]).toContain(status);
      }

      // Exactly two requests should have succeeded (2 x 10 = 20)
      const successCount = statusCodes.filter((s) => s === 200).length;
      expect(successCount).toBe(2);

      // Fresh purchase check: receivedQuantity MUST NOT exceed 20
      const freshPurchase = await Purchase.findById(pId);
      expect(freshPurchase?.items[0].receivedQuantity).toBe(20);
      expect(freshPurchase?.status).toBe('received');

      // Inventory check: stock increased by exactly 20 (never 30, 40, or 50)
      const invAfter = await Inventory.findOne({
        shopId,
        productId: standaloneProductId,
        variantId: null,
      }).select('+quantityOnHand');
      expect(invAfter?.quantityOnHand).toBe(startQty + 20);
    });
  });
});
