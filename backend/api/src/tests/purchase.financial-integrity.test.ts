import 'dotenv/config';
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import request from 'supertest';
import mongoose from 'mongoose';
import express from 'express';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import helmet from 'helmet';
import jwt from 'jsonwebtoken';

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

describeSuite('Purchase Financial Integrity & Concurrency Tests (Phase 4B Fixes)', () => {
  let app: express.Express;
  const shopId = new mongoose.Types.ObjectId().toHexString();
  const ownerUserId = new mongoose.Types.ObjectId().toHexString();
  const managerUserId = new mongoose.Types.ObjectId().toHexString();

  let ownerToken: string;
  let activeSupplierId: string;
  let testProductId: string;

  beforeAll(async () => {
    if (!TEST_URI) return;
    await mongoose.connect(TEST_URI);

    app = createApp();
    const jwtSecret = process.env.JWT_ACCESS_SECRET!;

    // Clean test records
    await Promise.all([
      Purchase.deleteMany({ shopId }),
      PurchaseReceipt.deleteMany({ shopId }),
      Supplier.deleteMany({ shopId }),
      Product.deleteMany({ shopId }),
      Inventory.deleteMany({ shopId }),
      StockMovement.deleteMany({ shopId }),
      ShopMembership.deleteMany({ shopId }),
      Shop.deleteMany({ _id: shopId }),
      User.deleteMany({ _id: { $in: [ownerUserId, managerUserId] } }),
    ]);

    // Create Shop & Users
    await Promise.all([
      Shop.create({
        _id: shopId,
        name: 'Financial Integrity Shop',
        slug: `fi-shop-${Date.now()}`,
        currency: 'INR',
        status: 'active',
      }),
      User.create([
        {
          _id: ownerUserId,
          fullName: 'Shop Owner',
          email: `fi-owner-${Date.now()}@test.com`,
          passwordHash: 'dummyHash',
          status: 'active',
        },
        {
          _id: managerUserId,
          fullName: 'Shop Manager',
          email: `fi-mgr-${Date.now()}@test.com`,
          passwordHash: 'dummyHash',
          status: 'active',
        },
      ]),
    ]);

    // Create Memberships
    await Promise.all([
      ShopMembership.create({ userId: ownerUserId, shopId, role: 'owner', status: 'active' }),
      ShopMembership.create({ userId: managerUserId, shopId, role: 'manager', status: 'active' }),
    ]);

    // JWT token
    ownerToken = jwt.sign({ sub: ownerUserId }, jwtSecret, { expiresIn: '1h' });

    // Create active supplier
    const sup = await SupplierService.createSupplier(shopId, ownerUserId, {
      name: 'Kerala Mobile Spares',
      phone: '+919876543210',
    });
    activeSupplierId = sup._id.toHexString();

    // Create active product
    const prod = await Product.create({
      shopId,
      name: 'Tempered Screen Guard',
      sku: 'ACC-SCR-001',
      unit: 'pcs',
      costPrice: 50,
      sellingPrice: 150,
      taxRate: 0,
      hasVariants: false,
      variants: [],
      status: 'active',
      lowStockThreshold: 5,
      createdBy: ownerUserId,
      updatedBy: ownerUserId,
    });
    testProductId = prod._id.toHexString();
  }, 60000);

  afterAll(async () => {
    if (mongoose.connection.readyState === 1) {
      await Promise.all([
        Purchase.deleteMany({ shopId }),
        PurchaseReceipt.deleteMany({ shopId }),
        Supplier.deleteMany({ shopId }),
        Product.deleteMany({ shopId }),
        Inventory.deleteMany({ shopId }),
        StockMovement.deleteMany({ shopId }),
        ShopMembership.deleteMany({ shopId }),
        Shop.deleteMany({ _id: shopId }),
        User.deleteMany({ _id: { $in: [ownerUserId, managerUserId] } }),
      ]);
    }
  });

  describe('Fix F-01: Paid Draft Editing Prevention', () => {
    it('1.1 should reject editing an already-paid draft purchase (Service level: PURCHASE_CANNOT_BE_EDITED)', async () => {
      // Create draft with 1 item (grand total = 50,000 paise / ₹500.00)
      const draft = await PurchaseService.createPurchase(shopId, ownerUserId, {
        supplierId: activeSupplierId,
        items: [
          {
            productId: testProductId,
            orderedQuantity: 10,
            unitCostPaise: 5000,
            taxRatePct: 0,
            discountPaise: 0,
          },
        ],
      });

      // Pay the draft
      await PurchaseService.recordPayment(shopId, draft._id.toHexString(), ownerUserId, {
        method: 'upi',
        paymentReference: 'UPI/REF/001',
      });

      // Attempt to edit draft items
      await expect(
        PurchaseService.updatePurchase(shopId, draft._id.toHexString(), ownerUserId, {
          notes: 'Attempting to change notes after payment',
        })
      ).rejects.toThrow(/Cannot edit a purchase for which payment has already been recorded/i);
    });

    it('1.2 should return HTTP 409 Conflict when attempting to edit a paid draft via API', async () => {
      // Create draft
      const createRes = await request(app)
        .post(`/api/v1/shops/${shopId}/purchases`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          supplierId: activeSupplierId,
          items: [
            {
              productId: testProductId,
              orderedQuantity: 5,
              unitCostPaise: 4000,
            },
          ],
        });
      const purchaseId = createRes.body.data._id;

      // Pay draft
      await request(app)
        .post(`/api/v1/shops/${shopId}/purchases/${purchaseId}/pay`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ method: 'cash' });

      // Attempt edit
      const editRes = await request(app)
        .patch(`/api/v1/shops/${shopId}/purchases/${purchaseId}`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          invoiceNumber: 'INV-POST-PAY-ILLEGAL',
        });

      expect(editRes.status).toBe(409);
      expect(editRes.body.success).toBe(false);
      expect(editRes.body.error).toContain('Cannot edit a purchase for which payment has already been recorded');
    });
  });

  describe('Fix F-02: Paid Purchase Cancellation Prevention', () => {
    it('2.1 should reject cancelling an already-paid draft purchase (Service level: CANNOT_CANCEL_PAID_PURCHASE)', async () => {
      const draft = await PurchaseService.createPurchase(shopId, ownerUserId, {
        supplierId: activeSupplierId,
        items: [
          {
            productId: testProductId,
            orderedQuantity: 10,
            unitCostPaise: 5000,
          },
        ],
      });

      await PurchaseService.recordPayment(shopId, draft._id.toHexString(), ownerUserId, {
        method: 'cash',
      });

      await expect(
        PurchaseService.cancelPurchase(shopId, draft._id.toHexString(), ownerUserId, 'owner')
      ).rejects.toThrow(/Cannot cancel a purchase for which payment has already been recorded/i);
    });

    it('2.2 should reject cancelling an already-paid confirmed purchase (Service level: CANNOT_CANCEL_PAID_PURCHASE)', async () => {
      const draft = await PurchaseService.createPurchase(shopId, ownerUserId, {
        supplierId: activeSupplierId,
        items: [
          {
            productId: testProductId,
            orderedQuantity: 10,
            unitCostPaise: 5000,
          },
        ],
      });

      await PurchaseService.confirmPurchase(shopId, draft._id.toHexString(), ownerUserId);

      await PurchaseService.recordPayment(shopId, draft._id.toHexString(), ownerUserId, {
        method: 'bank_transfer',
      });

      await expect(
        PurchaseService.cancelPurchase(shopId, draft._id.toHexString(), ownerUserId, 'owner')
      ).rejects.toThrow(/Cannot cancel a purchase for which payment has already been recorded/i);
    });

    it('2.3 should return HTTP 409 Conflict when attempting to cancel a paid purchase via API', async () => {
      const createRes = await request(app)
        .post(`/api/v1/shops/${shopId}/purchases`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          supplierId: activeSupplierId,
          items: [
            {
              productId: testProductId,
              orderedQuantity: 8,
              unitCostPaise: 5000,
            },
          ],
        });
      const purchaseId = createRes.body.data._id;

      await request(app)
        .post(`/api/v1/shops/${shopId}/purchases/${purchaseId}/pay`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ method: 'upi' });

      const cancelRes = await request(app)
        .post(`/api/v1/shops/${shopId}/purchases/${purchaseId}/cancel`)
        .set('Authorization', `Bearer ${ownerToken}`);

      expect(cancelRes.status).toBe(409);
      expect(cancelRes.body.success).toBe(false);
      expect(cancelRes.body.error).toContain('Cannot cancel a purchase for which payment has already been recorded');
    });
  });

  describe('Fix F-03: Empty & Zero-Total Draft Payment Rejection', () => {
    it('3.1 should reject payment on an empty purchase draft with no items (Service level: PURCHASE_HAS_NO_ITEMS)', async () => {
      const emptyDraft = await PurchaseService.createPurchase(shopId, ownerUserId, {
        items: [],
      });

      await expect(
        PurchaseService.recordPayment(shopId, emptyDraft._id.toHexString(), ownerUserId, {
          method: 'cash',
        })
      ).rejects.toThrow(/Cannot record payment for a purchase with no line items/i);
    });

    it('3.2 should return HTTP 422 when attempting to pay an empty draft via API', async () => {
      const createRes = await request(app)
        .post(`/api/v1/shops/${shopId}/purchases`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ items: [] });
      const purchaseId = createRes.body.data._id;

      const payRes = await request(app)
        .post(`/api/v1/shops/${shopId}/purchases/${purchaseId}/pay`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ method: 'cash' });

      expect(payRes.status).toBe(422);
      expect(payRes.body.success).toBe(false);
      expect(payRes.body.error).toContain('Cannot record payment for a purchase with no line items');
    });

    it('3.3 should reject payment if grand total is zero (100% discount)', async () => {
      // 1 unit @ 5,000 paise with 5,000 paise discount = grandTotal 0
      const freeDraft = await PurchaseService.createPurchase(shopId, ownerUserId, {
        supplierId: activeSupplierId,
        items: [
          {
            productId: testProductId,
            orderedQuantity: 1,
            unitCostPaise: 5000,
            taxRatePct: 0,
            discountPaise: 5000,
          },
        ],
      });

      expect(freeDraft.grandTotalPaise).toBe(0);

      await expect(
        PurchaseService.recordPayment(shopId, freeDraft._id.toHexString(), ownerUserId, {
          method: 'cash',
        })
      ).rejects.toThrow(/zero or negative total amount/i);
    });
  });

  describe('Fix F-04: Concurrency & Race Condition Verification', () => {
    it('4.1 should handle concurrent edit versus payment safely: no inconsistent totals', async () => {
      const draft = await PurchaseService.createPurchase(shopId, ownerUserId, {
        supplierId: activeSupplierId,
        items: [
          {
            productId: testProductId,
            orderedQuantity: 10,
            unitCostPaise: 5000, // ₹500.00
          },
        ],
      });
      const pId = draft._id.toHexString();

      // Launch edit (increasing to ₹1,000.00) and payment simultaneously
      const results = await Promise.allSettled([
        PurchaseService.updatePurchase(shopId, pId, ownerUserId, {
          items: [
            {
              productId: testProductId,
              orderedQuantity: 20,
              unitCostPaise: 5000, // ₹1,000.00
            },
          ],
        }),
        PurchaseService.recordPayment(shopId, pId, ownerUserId, { method: 'upi' }),
      ]);

      const fresh = await Purchase.findById(pId);
      expect(fresh).toBeDefined();

      if (fresh?.payment.status === 'paid') {
        // If payment recorded, paidAmountPaise MUST equal grandTotalPaise exactly!
        expect(fresh.payment.paidAmountPaise).toBe(fresh.grandTotalPaise);
      }
    });

    it('4.2 should handle concurrent cancel versus payment safely: never allows cancelled AND paid', async () => {
      const draft = await PurchaseService.createPurchase(shopId, ownerUserId, {
        supplierId: activeSupplierId,
        items: [
          {
            productId: testProductId,
            orderedQuantity: 10,
            unitCostPaise: 5000,
          },
        ],
      });
      const pId = draft._id.toHexString();

      // Launch cancel and payment simultaneously
      await Promise.allSettled([
        PurchaseService.cancelPurchase(shopId, pId, ownerUserId, 'owner'),
        PurchaseService.recordPayment(shopId, pId, ownerUserId, { method: 'cash' }),
      ]);

      const fresh = await Purchase.findById(pId);
      expect(fresh).toBeDefined();

      // CRITICAL INVARIANT: A purchase can NEVER be both cancelled AND paid
      const isCancelledAndPaid = fresh?.status === 'cancelled' && fresh?.payment.status === 'paid';
      expect(isCancelledAndPaid).toBe(false);
    });

    interface FinancialSideEffectSnapshot {
      receiptCount: number;
      stockMovementCount: number;
      quantityOnHand: number;
      reservedQuantity: number;
      availableQuantity: number;
    }

    interface PurchaseLifecycleFixture {
      productId: string;
      draftId: string;
      initialGrandTotalPaise: number;
      initialReceivedQuantities: number[];
      baselineSideEffects: FinancialSideEffectSnapshot;
    }

    async function captureFinancialSideEffects(
      productId: string,
      purchaseId: string
    ): Promise<FinancialSideEffectSnapshot> {
      const inventory = await Inventory.findOne({
        shopId,
        productId,
        variantId: null,
      }).select('+quantityOnHand +reservedQuantity');
      expect(inventory).not.toBeNull();

      const [receiptCount, stockMovementCount] = await Promise.all([
        PurchaseReceipt.countDocuments({ shopId, purchaseId }),
        StockMovement.countDocuments({ shopId, productId }),
      ]);

      return {
        receiptCount,
        stockMovementCount,
        quantityOnHand: inventory!.quantityOnHand,
        reservedQuantity: inventory!.reservedQuantity,
        availableQuantity: inventory!.quantityOnHand - inventory!.reservedQuantity,
      };
    }

    async function createPurchaseLifecycleFixture(
      label: string
    ): Promise<PurchaseLifecycleFixture> {
      const product = await Product.create({
        shopId,
        name: `Tempered Screen Guard F-04 ${label}`,
        sku: `ACC-SCR-F04-${label}`,
        unit: 'pcs',
        costPrice: 50,
        sellingPrice: 150,
        taxRate: 0,
        hasVariants: false,
        variants: [],
        status: 'active',
        lowStockThreshold: 5,
        createdBy: ownerUserId,
        updatedBy: ownerUserId,
      });
      const productId = product._id.toHexString();

      await Inventory.create({
        shopId,
        productId,
        variantId: null,
        quantityOnHand: 17,
        reservedQuantity: 4,
        updatedBy: ownerUserId,
      });

      const draft = await PurchaseService.createPurchase(shopId, ownerUserId, {
        supplierId: activeSupplierId,
        taxMode: 'exclusive',
        items: [
          {
            productId,
            orderedQuantity: 5,
            unitCostPaise: 5000,
            taxRatePct: 0,
            discountPaise: 0,
          },
        ],
      });
      const draftId = draft._id.toHexString();
      const baselineSideEffects = await captureFinancialSideEffects(productId, draftId);
      expect(baselineSideEffects).toMatchObject({
        receiptCount: 0,
        stockMovementCount: 0,
        quantityOnHand: 17,
        reservedQuantity: 4,
        availableQuantity: 13,
      });

      return {
        productId,
        draftId,
        initialGrandTotalPaise: draft.grandTotalPaise,
        initialReceivedQuantities: Array.from(draft.items, (item) => item.receivedQuantity),
        baselineSideEffects,
      };
    }

    async function expectCancelledWithoutFinancialOrStockSideEffects(
      fixture: PurchaseLifecycleFixture
    ): Promise<void> {
      const fresh = await Purchase.findById(fixture.draftId);
      expect(fresh).not.toBeNull();
      expect(fresh!.status).toBe('cancelled');
      expect(fresh!.payment.status).toBe('unpaid');
      expect(fresh!.payment.paidAmountPaise).toBe(0);
      expect(fresh!.payment.method).toBeUndefined();
      expect(fresh!.payment.paymentDate).toBeUndefined();
      expect(fresh!.payment.paymentReference).toBeUndefined();
      expect(fresh!.payment.recordedBy).toBeUndefined();
      expect(fresh!.payment.recordedAt).toBeUndefined();
      expect(fresh!.grandTotalPaise).toBe(fixture.initialGrandTotalPaise);
      expect(Array.from(fresh!.items, (item) => item.receivedQuantity)).toEqual(
        fixture.initialReceivedQuantities
      );

      const afterSideEffects = await captureFinancialSideEffects(
        fixture.productId,
        fixture.draftId
      );
      expect(afterSideEffects).toEqual(fixture.baselineSideEffects);
      expect(afterSideEffects.receiptCount).toBe(0);
      expect(afterSideEffects.stockMovementCount).toBe(0);
    }

    it('4.3a should allow deterministic confirm-then-cancel and preserve financial and inventory invariants', async () => {
      const fixture = await createPurchaseLifecycleFixture('A');

      const confirmRes = await request(app)
        .post(`/api/v1/shops/${shopId}/purchases/${fixture.draftId}/confirm`)
        .set('Authorization', `Bearer ${ownerToken}`);
      expect(confirmRes.status).toBe(200);
      expect(confirmRes.body.success).toBe(true);
      expect(confirmRes.body.data.status).toBe('confirmed');

      const cancelRes = await request(app)
        .post(`/api/v1/shops/${shopId}/purchases/${fixture.draftId}/cancel`)
        .set('Authorization', `Bearer ${ownerToken}`);
      expect(cancelRes.status).toBe(200);
      expect(cancelRes.body.success).toBe(true);
      expect(cancelRes.body.data.status).toBe('cancelled');

      await expectCancelledWithoutFinancialOrStockSideEffects(fixture);
    });

    it('4.3b should allow deterministic cancel-then-confirm with confirm rejected as an existing 409 conflict', async () => {
      const fixture = await createPurchaseLifecycleFixture('B');

      const cancelRes = await request(app)
        .post(`/api/v1/shops/${shopId}/purchases/${fixture.draftId}/cancel`)
        .set('Authorization', `Bearer ${ownerToken}`);
      expect(cancelRes.status).toBe(200);
      expect(cancelRes.body.success).toBe(true);
      expect(cancelRes.body.data.status).toBe('cancelled');

      const confirmRes = await request(app)
        .post(`/api/v1/shops/${shopId}/purchases/${fixture.draftId}/confirm`)
        .set('Authorization', `Bearer ${ownerToken}`);
      expect(confirmRes.status).toBe(409);
      expect(confirmRes.body).toEqual({
        success: false,
        error: 'Only draft purchases can be confirmed',
      });

      await expectCancelledWithoutFinancialOrStockSideEffects(fixture);
    });

    it('4.3c should preserve confirm-versus-cancel invariants under Promise.all without assuming an overlapping critical section', async () => {
      const fixture = await createPurchaseLifecycleFixture('C');

      const [confirmRes, cancelRes] = await Promise.all([
        request(app)
          .post(`/api/v1/shops/${shopId}/purchases/${fixture.draftId}/confirm`)
          .set('Authorization', `Bearer ${ownerToken}`),
        request(app)
          .post(`/api/v1/shops/${shopId}/purchases/${fixture.draftId}/cancel`)
          .set('Authorization', `Bearer ${ownerToken}`),
      ]);

      expect(cancelRes.status).toBe(200);
      expect(cancelRes.body.success).toBe(true);
      expect(cancelRes.body.data.status).toBe('cancelled');

      if (confirmRes.status === 200) {
        expect(confirmRes.body.success).toBe(true);
        expect(confirmRes.body.data.status).toBe('confirmed');
      } else {
        expect(confirmRes.status).toBe(409);
        expect(confirmRes.body.success).toBe(false);
        expect([
          'Only draft purchases can be confirmed',
          'Cannot confirm a cancelled purchase',
        ]).toContain(confirmRes.body.error);
        expect(confirmRes.body.data).toBeUndefined();
      }

      await expectCancelledWithoutFinancialOrStockSideEffects(fixture);
    });

    it('4.4 should handle duplicate payment requests: exactly one succeeds, second returns 409', async () => {
      const draft = await PurchaseService.createPurchase(shopId, ownerUserId, {
        supplierId: activeSupplierId,
        items: [
          {
            productId: testProductId,
            orderedQuantity: 5,
            unitCostPaise: 5000,
          },
        ],
      });
      const pId = draft._id.toHexString();

      // Launch duplicate payments simultaneously
      const [pay1, pay2] = await Promise.all([
        request(app)
          .post(`/api/v1/shops/${shopId}/purchases/${pId}/pay`)
          .set('Authorization', `Bearer ${ownerToken}`)
          .send({ method: 'cash' }),
        request(app)
          .post(`/api/v1/shops/${shopId}/purchases/${pId}/pay`)
          .set('Authorization', `Bearer ${ownerToken}`)
          .send({ method: 'cash' }),
      ]);

      const statuses = [pay1.status, pay2.status].sort();
      expect(statuses).toEqual([200, 409]);
    });

    it('4.5 should deterministically reject payment if grandTotalPaise changes between read and write (OCC)', async () => {
      // 1. Create draft with initial grandTotalPaise = 100000 (10 units @ 10,000 paise = ₹1,000.00)
      const draft = await PurchaseService.createPurchase(shopId, ownerUserId, {
        supplierId: activeSupplierId,
        items: [
          {
            productId: testProductId,
            orderedQuantity: 10,
            unitCostPaise: 10000,
          },
        ],
      });
      const pId = draft._id.toHexString();
      expect(draft.grandTotalPaise).toBe(100000);

      // 2. Intercept findOne in recordPayment to force an edit commit in MongoDB
      // immediately after the initial read, before findOneAndUpdate runs.
      let intercepted = false;
      const originalFindOne = Purchase.findOne.bind(Purchase);

      const spy = vi.spyOn(Purchase, 'findOne').mockImplementation(function (this: any, ...args: any[]) {
        const query = originalFindOne.apply(this, args);
        if (!intercepted) {
          intercepted = true;
          const origThen = query.then.bind(query);
          query.then = function (onFulfilled: any, onRejected: any) {
            return origThen(async (result: any) => {
              if (result && result._id.toHexString() === pId) {
                // Mutate the document in MongoDB immediately after read!
                await Purchase.collection.updateOne(
                  { _id: new mongoose.Types.ObjectId(pId) },
                  { $set: { grandTotalPaise: 200000, subtotalPaise: 200000 } }
                );
              }
              return onFulfilled ? onFulfilled(result) : result;
            }, onRejected);
          };
        }
        return query;
      });

      try {
        // 3. Attempt payment: read saw 100000, but updateOne committed 200000 before write
        await expect(
          PurchaseService.recordPayment(shopId, pId, ownerUserId, {
            method: 'upi',
            paymentReference: 'UPI/OCC/TEST',
          })
        ).rejects.toThrow(/purchase total was modified concurrently/i);

        // 4. Verify MongoDB state: payment was NOT recorded with stale amount!
        const fresh = await Purchase.findById(pId);
        expect(fresh).toBeDefined();
        expect(fresh?.grandTotalPaise).toBe(200000);
        expect(fresh?.payment.status).toBe('unpaid');
        expect(fresh?.payment.paidAmountPaise).toBe(0); // NEVER recorded 100000!
      } finally {
        spy.mockRestore();
      }

      // 5. Verify that client can now re-try payment with the fresh total, and it succeeds
      const retryPayment = await PurchaseService.recordPayment(shopId, pId, ownerUserId, {
        method: 'upi',
        paymentReference: 'UPI/OCC/RETRY',
      });
      expect(retryPayment.payment.status).toBe('paid');
      expect(retryPayment.payment.paidAmountPaise).toBe(200000); // Correctly paid the new total!
      expect(retryPayment.grandTotalPaise).toBe(200000);
    });
  });
});
