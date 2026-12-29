import 'dotenv/config';
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';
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
import * as storageService from '../services/storage.service.js';
import { serializePurchaseResponse } from '../utils/purchase-response.js';
import { Purchase } from '../models/purchase.model.js';
import { PurchaseReceipt } from '../models/purchase-receipt.model.js';
import { StockMovement } from '../models/stock-movement.model.js';
import { Product } from '../models/product.model.js';
import { Inventory } from '../models/inventory.model.js';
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

const validPdfBuffer = Buffer.from(
  '%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\nstartxref\n9\n%%EOF'
);

describe('purchase response serialization unit', () => {
  it('strips attachment keys from plain objects without mutating the source', () => {
    const plainPurchase = {
      _id: 'purchase-1',
      status: 'draft',
      attachments: [
        {
          _id: 'attachment-1',
          key: 'shops/shop-1/purchases/purchase-1/attachments/private.pdf',
          originalName: 'invoice.pdf',
          contentType: 'application/pdf',
          sizeBytes: 123,
          category: 'invoice',
          status: 'active',
        },
      ],
    };

    const result = serializePurchaseResponse(plainPurchase) as any;

    expect(result).not.toBe(plainPurchase);
    expect(result.attachments[0]).not.toBe(plainPurchase.attachments[0]);
    expect(result.attachments[0]).not.toHaveProperty('key');
    expect(result.attachments[0].originalName).toBe('invoice.pdf');
    expect(result.attachments[0].contentType).toBe('application/pdf');
    expect(plainPurchase.attachments[0].key).toBe(
      'shops/shop-1/purchases/purchase-1/attachments/private.pdf'
    );
  });

  it('strips attachment keys from documents that expose toObject', () => {
    const attachment = {
      _id: 'attachment-1',
      key: 'shops/shop-1/purchases/purchase-1/attachments/private.pdf',
      originalName: 'invoice.pdf',
      contentType: 'application/pdf',
      sizeBytes: 123,
    };
    const document = {
      data: {
        _id: 'purchase-1',
        attachments: [attachment],
      },
      toObject() {
        return this.data;
      },
    };

    const result = serializePurchaseResponse(document) as any;

    expect(result.attachments[0]).not.toHaveProperty('key');
    expect(result.attachments[0].originalName).toBe('invoice.pdf');
    expect(attachment.key).toBe(
      'shops/shop-1/purchases/purchase-1/attachments/private.pdf'
    );
  });

  it('sanitizes list and receive result shapes, including nested purchases', () => {
    const makePurchase = () => ({
      _id: 'purchase-1',
      attachments: [
        {
          _id: 'attachment-1',
          key: 'shops/shop-1/purchases/purchase-1/attachments/private.pdf',
          originalName: 'invoice.pdf',
        },
      ],
    });

    const listPurchase = makePurchase();
    const listResult = serializePurchaseResponse({
      purchases: [listPurchase],
      total: 1,
      page: 1,
      limit: 50,
      totalPages: 1,
    }) as any;

    expect(listResult.total).toBe(1);
    expect(listResult.page).toBe(1);
    expect(listResult.purchases[0].attachments[0]).not.toHaveProperty('key');
    expect(listResult.purchases[0].attachments[0].originalName).toBe('invoice.pdf');
    expect(listPurchase.attachments[0].key).toBe(
      'shops/shop-1/purchases/purchase-1/attachments/private.pdf'
    );

    const receivePurchase = makePurchase();
    const receipt = { _id: 'receipt-1', idempotencyKey: 'key-1' };
    const receiveResult = serializePurchaseResponse({
      receipt,
      purchase: receivePurchase,
      isIdempotentReplay: true,
    }) as any;

    expect(receiveResult.receipt).toBe(receipt);
    expect(receiveResult.isIdempotentReplay).toBe(true);
    expect(receiveResult.purchase.attachments[0]).not.toHaveProperty('key');
    expect(receiveResult.purchase.attachments[0].originalName).toBe('invoice.pdf');
    expect(receivePurchase.attachments[0].key).toBe(
      'shops/shop-1/purchases/purchase-1/attachments/private.pdf'
    );
  });
});

const TEST_URI = process.env.MONGODB_TEST_URI;
const describeSuite = TEST_URI ? describe : describe.skip;

describeSuite('Purchase API response serialization (BUG-01)', () => {
  let app: express.Express;
  const shopId = new mongoose.Types.ObjectId().toHexString();
  const ownerUserId = new mongoose.Types.ObjectId().toHexString();
  let ownerToken: string;
  let testProductId: string;

  beforeAll(async () => {
    if (!TEST_URI) return;
    await mongoose.connect(TEST_URI);
    app = createApp();

    const jwtSecret = process.env.JWT_ACCESS_SECRET!;
    await Promise.all([
      Purchase.deleteMany({ shopId }),
      PurchaseReceipt.deleteMany({ shopId }),
      StockMovement.deleteMany({ shopId }),
      Product.deleteMany({ shopId }),
      Inventory.deleteMany({ shopId }),
      ShopMembership.deleteMany({ shopId }),
      Shop.deleteMany({ _id: shopId }),
      User.deleteMany({ _id: ownerUserId }),
    ]);

    await Shop.create({
      _id: shopId,
      name: 'Serialization Test Shop',
      slug: `serialization-shop-${Date.now()}`,
      currency: 'INR',
      status: 'active',
    });

    await User.create({
      _id: ownerUserId,
      fullName: 'Serialization Owner',
      email: `serialization-owner-${Date.now()}@test.com`,
      passwordHash: 'dummy',
      status: 'active',
    });

    await ShopMembership.create({
      shopId,
      userId: ownerUserId,
      role: 'owner',
      status: 'active',
    });

    const product = await Product.create({
      shopId,
      name: 'Serialization Test Product',
      sku: `SER-${Date.now()}`,
      unit: 'pcs',
      costPrice: 100,
      sellingPrice: 200,
      taxRate: 0,
      hasVariants: false,
      variants: [],
      status: 'active',
      lowStockThreshold: 5,
      createdBy: ownerUserId,
      updatedBy: ownerUserId,
    });
    testProductId = product._id.toHexString();

    await Inventory.create({
      shopId,
      productId: product._id,
      variantId: null,
      quantityOnHand: 0,
      reservedQuantity: 0,
      updatedBy: ownerUserId,
    });

    ownerToken = jwt.sign({ sub: ownerUserId }, jwtSecret, { expiresIn: '1h' });
  }, 60000);

  afterAll(async () => {
    if (!TEST_URI) return;
    await Promise.all([
      Purchase.deleteMany({ shopId }),
      PurchaseReceipt.deleteMany({ shopId }),
      StockMovement.deleteMany({ shopId }),
      Product.deleteMany({ shopId }),
      Inventory.deleteMany({ shopId }),
      ShopMembership.deleteMany({ shopId }),
      Shop.deleteMany({ _id: shopId }),
      User.deleteMany({ _id: ownerUserId }),
    ]);
    await mongoose.disconnect();
  });

  beforeEach(async () => {
    if (!TEST_URI) return;
    vi.restoreAllMocks();
    await Promise.all([
      Purchase.deleteMany({ shopId }),
      PurchaseReceipt.deleteMany({ shopId }),
      StockMovement.deleteMany({ shopId }),
    ]);
    await Inventory.updateOne(
      { shopId, productId: testProductId },
      { $set: { quantityOnHand: 0 } }
    );
    vi.spyOn(storageService, 'uploadObject').mockResolvedValue(undefined);
    vi.spyOn(storageService, 'deleteObject').mockResolvedValue(undefined);
    vi.spyOn(storageService, 'getPresignedDownloadUrl').mockImplementation(
      async (params) =>
        `https://pub-r2.test/${encodeURIComponent(params.key)}?X-Amz-Expires=${
          params.expiresInSeconds || 60
        }`
    );
  });

  async function createDraftPurchase(quantity = 5) {
    const res = await request(app)
      .post(`/api/v1/shops/${shopId}/purchases`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        invoiceNumber: `INV-${Date.now()}`,
        items: [
          {
            productId: testProductId,
            orderedQuantity: quantity,
            unitCostPaise: 1000,
          },
        ],
      });

    expect(res.status).toBe(201);
    return res.body.data;
  }

  async function uploadPurchasePdf(purchaseId: string) {
    const res = await request(app)
      .post(`/api/v1/shops/${shopId}/purchases/${purchaseId}/attachments`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .field('category', 'invoice')
      .attach('file', validPdfBuffer, 'invoice.pdf');

    expect(res.status).toBe(201);
    return res;
  }

  async function getStoredAttachment(purchaseId: string, attachmentId: string) {
    const stored = await Purchase.findById(purchaseId).lean();
    const attachment = stored?.attachments.find(
      (item) => item._id.toString() === attachmentId
    );
    expect(attachment?.key).toMatch(
      new RegExp(`^shops/${shopId}/purchases/${purchaseId}/attachments/`)
    );
    return attachment!;
  }

  function expectPublicAttachment(attachment: any, attachmentId: string) {
    expect(attachment).toBeDefined();
    expect(Object.prototype.hasOwnProperty.call(attachment, 'key')).toBe(false);
    expect(attachment._id).toBe(attachmentId);
    expect(attachment.originalName).toBe('invoice.pdf');
    expect(attachment.contentType).toBe('application/pdf');
    expect(attachment.sizeBytes).toBe(validPdfBuffer.length);
    expect(attachment.category).toBe('invoice');
    expect(attachment.status).toBe('active');
    expect(attachment.uploadedBy).toBe(ownerUserId);
    expect(attachment.uploadedAt).toBeDefined();
  }

  function expectNoStoredKey(body: unknown, storedKey: string) {
    expect(JSON.stringify(body)).not.toContain(storedKey);
  }

  it('preserves the create response contract', async () => {
    const res = await request(app)
      .post(`/api/v1/shops/${shopId}/purchases`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        invoiceNumber: 'INV-CREATE-CONTRACT',
        items: [
          {
            productId: testProductId,
            orderedQuantity: 3,
            unitCostPaise: 1000,
          },
        ],
      });

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.data.status).toBe('draft');
    expect(res.body.data.invoiceNumber).toBe('INV-CREATE-CONTRACT');
    expect(res.body.data.payment.status).toBe('unpaid');
    expect(res.body.data.grandTotalPaise).toBe(3000);
    expect(res.body.data.items).toHaveLength(1);
    expect(res.body.data.attachments).toEqual([]);
  });

  it('hides attachment keys in list and detail responses while preserving metadata', async () => {
    const purchase = await createDraftPurchase();
    const uploadRes = await uploadPurchasePdf(purchase._id);
    const attachmentId = uploadRes.body.data.id;
    const stored = await getStoredAttachment(purchase._id, attachmentId);

    const listRes = await request(app)
      .get(`/api/v1/shops/${shopId}/purchases`)
      .set('Authorization', `Bearer ${ownerToken}`);

    expect(listRes.status).toBe(200);
    expect(listRes.body.data.total).toBe(1);
    const listedPurchase = listRes.body.data.purchases.find(
      (item: any) => item._id === purchase._id
    );
    expect(listedPurchase).toBeDefined();
    expectPublicAttachment(listedPurchase.attachments[0], attachmentId);
    expectNoStoredKey(listRes.body, stored.key);

    const detailRes = await request(app)
      .get(`/api/v1/shops/${shopId}/purchases/${purchase._id}`)
      .set('Authorization', `Bearer ${ownerToken}`);

    expect(detailRes.status).toBe(200);
    expectPublicAttachment(detailRes.body.data.attachments[0], attachmentId);
    expectNoStoredKey(detailRes.body, stored.key);

    const reloaded = await getStoredAttachment(purchase._id, attachmentId);
    expect(reloaded.key).toBe(stored.key);
  });

  it('hides attachment keys in update, confirm, payment, and cancel responses', async () => {
    const updatePurchase = await createDraftPurchase();
    const updateUpload = await uploadPurchasePdf(updatePurchase._id);
    const updateAttachmentId = updateUpload.body.data.id;
    const updateStored = await getStoredAttachment(updatePurchase._id, updateAttachmentId);

    const updateRes = await request(app)
      .patch(`/api/v1/shops/${shopId}/purchases/${updatePurchase._id}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ notes: 'updated notes' });

    expect(updateRes.status).toBe(200);
    expect(updateRes.body.data.notes).toBe('updated notes');
    expectPublicAttachment(updateRes.body.data.attachments[0], updateAttachmentId);
    expectNoStoredKey(updateRes.body, updateStored.key);

    const confirmPurchase = await createDraftPurchase();
    const confirmUpload = await uploadPurchasePdf(confirmPurchase._id);
    const confirmAttachmentId = confirmUpload.body.data.id;
    const confirmStored = await getStoredAttachment(confirmPurchase._id, confirmAttachmentId);

    const confirmRes = await request(app)
      .post(`/api/v1/shops/${shopId}/purchases/${confirmPurchase._id}/confirm`)
      .set('Authorization', `Bearer ${ownerToken}`);

    expect(confirmRes.status).toBe(200);
    expect(confirmRes.body.data.status).toBe('confirmed');
    expectPublicAttachment(confirmRes.body.data.attachments[0], confirmAttachmentId);
    expectNoStoredKey(confirmRes.body, confirmStored.key);

    const paymentPurchase = await createDraftPurchase();
    const paymentUpload = await uploadPurchasePdf(paymentPurchase._id);
    const paymentAttachmentId = paymentUpload.body.data.id;
    const paymentStored = await getStoredAttachment(paymentPurchase._id, paymentAttachmentId);

    const paymentRes = await request(app)
      .post(`/api/v1/shops/${shopId}/purchases/${paymentPurchase._id}/pay`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ method: 'cash' });

    expect(paymentRes.status).toBe(200);
    expect(paymentRes.body.data.payment.status).toBe('paid');
    expectPublicAttachment(paymentRes.body.data.attachments[0], paymentAttachmentId);
    expectNoStoredKey(paymentRes.body, paymentStored.key);

    const cancelPurchase = await createDraftPurchase();
    const cancelUpload = await uploadPurchasePdf(cancelPurchase._id);
    const cancelAttachmentId = cancelUpload.body.data.id;
    const cancelStored = await getStoredAttachment(cancelPurchase._id, cancelAttachmentId);

    const cancelRes = await request(app)
      .post(`/api/v1/shops/${shopId}/purchases/${cancelPurchase._id}/cancel`)
      .set('Authorization', `Bearer ${ownerToken}`);

    expect(cancelRes.status).toBe(200);
    expect(cancelRes.body.data.status).toBe('cancelled');
    expectPublicAttachment(cancelRes.body.data.attachments[0], cancelAttachmentId);
    expectNoStoredKey(cancelRes.body, cancelStored.key);

    await getStoredAttachment(updatePurchase._id, updateAttachmentId);
    await getStoredAttachment(confirmPurchase._id, confirmAttachmentId);
    await getStoredAttachment(paymentPurchase._id, paymentAttachmentId);
    await getStoredAttachment(cancelPurchase._id, cancelAttachmentId);
  });

  it('hides nested attachment keys in receiving success and replay responses', async () => {
    const purchase = await createDraftPurchase(5);
    const uploadRes = await uploadPurchasePdf(purchase._id);
    const attachmentId = uploadRes.body.data.id;
    const stored = await getStoredAttachment(purchase._id, attachmentId);

    const confirmRes = await request(app)
      .post(`/api/v1/shops/${shopId}/purchases/${purchase._id}/confirm`)
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(confirmRes.status).toBe(200);

    const idempotencyKey = randomUUID();
    const receiveBody = {
      idempotencyKey,
      items: [
        {
          purchaseItemId: purchase.items[0]._id,
          quantity: 2,
        },
      ],
    };

    const receiveRes = await request(app)
      .post(`/api/v1/shops/${shopId}/purchases/${purchase._id}/receive`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send(receiveBody);

    expect(receiveRes.status).toBe(200);
    expect(receiveRes.body.data.isIdempotentReplay).toBe(false);
    expect(receiveRes.body.data.purchase.status).toBe('partially_received');
    expectPublicAttachment(receiveRes.body.data.purchase.attachments[0], attachmentId);
    expectNoStoredKey(receiveRes.body, stored.key);

    const replayRes = await request(app)
      .post(`/api/v1/shops/${shopId}/purchases/${purchase._id}/receive`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send(receiveBody);

    expect(replayRes.status).toBe(200);
    expect(replayRes.body.data.isIdempotentReplay).toBe(true);
    expectPublicAttachment(replayRes.body.data.purchase.attachments[0], attachmentId);
    expectNoStoredKey(replayRes.body, stored.key);

    const reloaded = await getStoredAttachment(purchase._id, attachmentId);
    expect(reloaded.key).toBe(stored.key);
  });

  it('keeps authorized upload, presigned download, and delete operations working with stored keys', async () => {
    const purchase = await createDraftPurchase();
    const uploadRes = await uploadPurchasePdf(purchase._id);
    const attachmentId = uploadRes.body.data.id;

    expect(uploadRes.body.data).not.toHaveProperty('key');
    expect(uploadRes.body.data.originalName).toBe('invoice.pdf');
    expect(uploadRes.body.data.contentType).toBe('application/pdf');
    expect(uploadRes.body.data.category).toBe('invoice');

    const stored = await getStoredAttachment(purchase._id, attachmentId);

    const downloadRes = await request(app)
      .get(
        `/api/v1/shops/${shopId}/purchases/${purchase._id}/attachments/${attachmentId}/download`
      )
      .set('Authorization', `Bearer ${ownerToken}`);

    expect(downloadRes.status).toBe(200);
    expect(downloadRes.body.data.downloadUrl).toContain('https://pub-r2.test/');
    expect(downloadRes.body.data.expiresInSeconds).toBe(60);
    expect(storageService.getPresignedDownloadUrl).toHaveBeenCalledWith(
      expect.objectContaining({
        key: stored.key,
        originalFileName: 'invoice.pdf',
        expiresInSeconds: 60,
      })
    );

    const deleteRes = await request(app)
      .delete(
        `/api/v1/shops/${shopId}/purchases/${purchase._id}/attachments/${attachmentId}`
      )
      .set('Authorization', `Bearer ${ownerToken}`);

    expect(deleteRes.status).toBe(200);
    expect(deleteRes.body.success).toBe(true);
    expect(deleteRes.body.data.attachmentId).toBe(attachmentId);
    expect(storageService.deleteObject).toHaveBeenCalledWith(stored.key);

    const reloaded = await Purchase.findById(purchase._id).lean();
    expect(reloaded?.attachments).toHaveLength(0);
  });
});
