import 'dotenv/config';
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';
import request from 'supertest';
import mongoose from 'mongoose';
import express from 'express';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import helmet from 'helmet';
import jwt from 'jsonwebtoken';

import apiRouter from '../routes/index.js';
import { notFoundHandler, errorHandler } from '../middleware/error.middleware.js';
import * as storageService from '../services/storage.service.js';
import { setS3Client } from '../config/r2.js';
import { Purchase } from '../models/purchase.model.js';
import { Product } from '../models/product.model.js';
import { Inventory } from '../models/inventory.model.js';
import { Shop } from '../models/shop.model.js';
import { ShopMembership } from '../models/shop-membership.model.js';
import { User } from '../models/user.model.js';
import {
  detectFileSignature,
  validateAttachment,
  MAX_ATTACHMENTS_PER_PURCHASE,
} from '../validators/attachment.validator.js';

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

describeSuite('Purchase Secure Attachments (Cloudflare R2 - Phase 4D)', () => {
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

  let testProductId: string;

  // Sample valid test file buffers
  const validJpegBuffer = Buffer.concat([
    Buffer.from([0xff, 0xd8, 0xff, 0xe0]),
    Buffer.alloc(100, 0x01),
  ]);
  const validPngBuffer = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    Buffer.alloc(100, 0x02),
  ]);
  const validWebpBuffer = Buffer.concat([
    Buffer.from('RIFF'),
    Buffer.alloc(4, 0),
    Buffer.from('WEBP'),
    Buffer.alloc(100, 0x03),
  ]);
  const validPdfBuffer = Buffer.from(
    '%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\nstartxref\n9\n%%EOF'
  );

  // Sample invalid test file buffers
  const executableMzBuffer = Buffer.concat([
    Buffer.from([0x4d, 0x5a, 0x90, 0x00]),
    Buffer.alloc(100, 0x04),
  ]);
  const elfBuffer = Buffer.concat([
    Buffer.from([0x7f, 0x45, 0x4c, 0x46]),
    Buffer.alloc(100, 0x05),
  ]);
  const scriptBuffer = Buffer.from('#!/bin/bash\necho "hack"');
  const svgBuffer = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><text>evil</text></svg>');
  const htmlBuffer = Buffer.from('<!DOCTYPE html><html><body><script>alert(1)</script></body></html>');

  beforeAll(async () => {
    if (!TEST_URI) return;
    await mongoose.connect(TEST_URI);

    app = createApp();
    const jwtSecret = process.env.JWT_ACCESS_SECRET!;

    const cleanShopIds = [shopId, otherShopId];
    await Promise.all([
      Purchase.deleteMany({ shopId: { $in: cleanShopIds } }),
      Product.deleteMany({ shopId: { $in: cleanShopIds } }),
      Inventory.deleteMany({ shopId: { $in: cleanShopIds } }),
      ShopMembership.deleteMany({ shopId: { $in: cleanShopIds } }),
      Shop.deleteMany({ _id: { $in: cleanShopIds } }),
      User.deleteMany({
        _id: { $in: [ownerUserId, adminUserId, managerUserId, cashierUserId, staffUserId] },
      }),
    ]);

    await Promise.all([
      Shop.create({
        _id: shopId,
        name: 'Attachments Shop',
        slug: `att-shop-${Date.now()}`,
        currency: 'INR',
        status: 'active',
      }),
      Shop.create({
        _id: otherShopId,
        name: 'Other Shop',
        slug: `other-shop-${Date.now()}`,
        currency: 'INR',
        status: 'active',
      }),
    ]);

    await User.create([
      { _id: ownerUserId, fullName: 'Att Owner', email: `att-owner-${Date.now()}@test.com`, passwordHash: 'dummy', status: 'active' },
      { _id: adminUserId, fullName: 'Att Admin', email: `att-admin-${Date.now()}@test.com`, passwordHash: 'dummy', status: 'active' },
      { _id: managerUserId, fullName: 'Att Mgr', email: `att-mgr-${Date.now()}@test.com`, passwordHash: 'dummy', status: 'active' },
      { _id: cashierUserId, fullName: 'Att Cashier', email: `att-cashier-${Date.now()}@test.com`, passwordHash: 'dummy', status: 'active' },
      { _id: staffUserId, fullName: 'Att Staff', email: `att-staff-${Date.now()}@test.com`, passwordHash: 'dummy', status: 'active' },
    ]);

    await ShopMembership.create([
      { shopId, userId: ownerUserId, role: 'owner', status: 'active' },
      { shopId, userId: adminUserId, role: 'admin', status: 'active' },
      { shopId, userId: managerUserId, role: 'manager', status: 'active' },
      { shopId, userId: cashierUserId, role: 'cashier', status: 'active' },
      { shopId, userId: staffUserId, role: 'staff', status: 'active' },
    ]);

    ownerToken = jwt.sign({ sub: ownerUserId }, jwtSecret, { expiresIn: '1h' });
    adminToken = jwt.sign({ sub: adminUserId }, jwtSecret, { expiresIn: '1h' });
    managerToken = jwt.sign({ sub: managerUserId }, jwtSecret, { expiresIn: '1h' });
    cashierToken = jwt.sign({ sub: cashierUserId }, jwtSecret, { expiresIn: '1h' });
    staffToken = jwt.sign({ sub: staffUserId }, jwtSecret, { expiresIn: '1h' });

    const testProd = await Product.create({
      shopId,
      name: 'Attachment Test Product',
      sku: `SKU-ATT-${Date.now()}`,
      unit: 'pcs',
      costPrice: 300,
      sellingPrice: 500,
      taxRate: 0,
      hasVariants: false,
      variants: [],
      status: 'active',
      lowStockThreshold: 5,
      createdBy: ownerUserId,
      updatedBy: ownerUserId,
    });
    testProductId = testProd._id.toHexString();

    await Inventory.create({
      shopId,
      productId: testProd._id,
      variantId: null,
      quantityOnHand: 50,
      reservedQuantity: 0,
      updatedBy: ownerUserId,
    });
  });

  afterAll(async () => {
    if (!TEST_URI) return;
    const cleanShopIds = [shopId, otherShopId];
    await Promise.all([
      Purchase.deleteMany({ shopId: { $in: cleanShopIds } }),
      Product.deleteMany({ shopId: { $in: cleanShopIds } }),
      Inventory.deleteMany({ shopId: { $in: cleanShopIds } }),
      ShopMembership.deleteMany({ shopId: { $in: cleanShopIds } }),
      Shop.deleteMany({ _id: { $in: cleanShopIds } }),
      User.deleteMany({
        _id: { $in: [ownerUserId, adminUserId, managerUserId, cashierUserId, staffUserId] },
      }),
    ]);
    await mongoose.disconnect();
  });

  beforeEach(() => {
    vi.restoreAllMocks();

    // Default mock implementations for Cloudflare R2 storage service
    vi.spyOn(storageService, 'uploadObject').mockResolvedValue(undefined);
    vi.spyOn(storageService, 'deleteObject').mockResolvedValue(undefined);
    vi.spyOn(storageService, 'getPresignedDownloadUrl').mockImplementation(
      async (params) =>
        `https://pub-r2.test/${encodeURIComponent(params.key)}?X-Amz-Expires=${
          params.expiresInSeconds || 60
        }`
    );
  });

  // Helper to create a test purchase
  async function createTestPurchase(status: 'draft' | 'confirmed' | 'partially_received' | 'received' | 'cancelled' = 'draft') {
    return Purchase.create({
      shopId,
      supplierId: null,
      purchaseDate: new Date(),
      taxMode: 'exclusive',
      status,
      items: [
        {
          _id: new mongoose.Types.ObjectId(),
          productId: new mongoose.Types.ObjectId(testProductId),
          variantId: null,
          productName: 'Attachment Test Product',
          sku: 'SKU-ATT',
          orderedQuantity: 10,
          receivedQuantity: status === 'received' ? 10 : status === 'partially_received' ? 5 : 0,
          unitCostPaise: 30000,
          taxRatePct: 0,
          discountPaise: 0,
          lineSubtotalPaise: 300000,
          lineTaxPaise: 0,
          lineTotalPaise: 300000,
        },
      ],
      payment: {
        status: 'unpaid',
        paidAmountPaise: 0,
      },
      subtotalPaise: 300000,
      totalDiscountPaise: 0,
      totalTaxPaise: 0,
      grandTotalPaise: 300000,
      attachments: [],
      createdBy: new mongoose.Types.ObjectId(ownerUserId),
      updatedBy: new mongoose.Types.ObjectId(ownerUserId),
    });
  }

  // =========================================================================
  // SECTION 1: Unit Validation & Magic Byte Security
  // =========================================================================
  describe('1. File Type & Magic Byte Validation', () => {
    it('1.1 should correctly detect JPEG magic bytes (FF D8 FF)', () => {
      expect(detectFileSignature(validJpegBuffer)).toBe('image/jpeg');
    });

    it('1.2 should correctly detect PNG magic bytes', () => {
      expect(detectFileSignature(validPngBuffer)).toBe('image/png');
    });

    it('1.3 should correctly detect WebP magic bytes (RIFF ... WEBP)', () => {
      expect(detectFileSignature(validWebpBuffer)).toBe('image/webp');
    });

    it('1.4 should correctly detect PDF magic bytes and %%EOF marker', () => {
      expect(detectFileSignature(validPdfBuffer)).toBe('application/pdf');
    });

    it('1.5 should reject Windows PE executables (MZ)', () => {
      expect(detectFileSignature(executableMzBuffer)).toBeNull();
    });

    it('1.6 should reject Linux ELF binaries', () => {
      expect(detectFileSignature(elfBuffer)).toBeNull();
    });

    it('1.7 should reject shell scripts (#!)', () => {
      expect(detectFileSignature(scriptBuffer)).toBeNull();
    });

    it('1.8 should reject SVG documents', () => {
      expect(detectFileSignature(svgBuffer)).toBeNull();
    });

    it('1.9 should reject HTML documents and scripts', () => {
      expect(detectFileSignature(htmlBuffer)).toBeNull();
    });

    it('1.10 should throw MIME_TYPE_MISMATCH when declared MIME does not match magic bytes', () => {
      const fakeFile = {
        buffer: validJpegBuffer,
        mimetype: 'image/png',
        originalname: 'fake.png',
      } as Express.Multer.File;

      expect(() => validateAttachment(fakeFile)).toThrow('MIME_TYPE_MISMATCH');
    });

    it('1.11 should throw INVALID_FILE_SIGNATURE when buffer has unrecognized header', () => {
      const fakeFile = {
        buffer: Buffer.from('NOT_A_VALID_HEADER_FOR_ANY_FILE'),
        mimetype: 'application/pdf',
        originalname: 'doc.pdf',
      } as Express.Multer.File;

      expect(() => validateAttachment(fakeFile)).toThrow('INVALID_FILE_SIGNATURE');
    });

    it('1.12 should throw EMPTY_FILE when buffer length is 0', () => {
      const fakeFile = {
        buffer: Buffer.alloc(0),
        mimetype: 'image/jpeg',
        originalname: 'empty.jpg',
      } as Express.Multer.File;

      expect(() => validateAttachment(fakeFile)).toThrow('EMPTY_FILE');
    });
  });

  // =========================================================================
  // SECTION 2: Storage Service Presigned URLs and R2 Commands
  // =========================================================================
  describe('2. Storage Service Integration', () => {
    it('2.1 should execute uploadObject and call S3Client.send with PutObjectCommand', async () => {
      (storageService.uploadObject as any).mockRestore();
      let sentCommand: any = null;
      setS3Client({
        send: vi.fn(async (cmd) => {
          sentCommand = cmd;
          return {};
        }),
      } as any);

      await storageService.uploadObject({
        key: 'test/path/file.pdf',
        buffer: validPdfBuffer,
        contentType: 'application/pdf',
        metadata: { shopId: 's1' },
      });

      expect(sentCommand).toBeDefined();
      expect(sentCommand.input.Key).toBe('test/path/file.pdf');
      expect(sentCommand.input.ContentType).toBe('application/pdf');

      // Reset client to null so lazy init or mock can be used
      setS3Client(null);
    });

    it('2.2 should execute deleteObject and call S3Client.send with DeleteObjectCommand', async () => {
      (storageService.deleteObject as any).mockRestore();
      let deletedKey = '';
      setS3Client({
        send: vi.fn(async (cmd) => {
          deletedKey = cmd.input.Key;
          return {};
        }),
      } as any);

      await storageService.deleteObject('test/path/file.pdf');
      expect(deletedKey).toBe('test/path/file.pdf');
      setS3Client(null);
    });
  });

  // =========================================================================
  // SECTION 3: HTTP Attachment Upload API
  // =========================================================================
  describe('3. POST /purchases/:purchaseId/attachments - Uploads', () => {
    it('3.1 should upload a valid PDF invoice to a draft purchase successfully (201)', async () => {
      const purchase = await createTestPurchase('draft');

      const res = await request(app)
        .post(`/api/v1/shops/${shopId}/purchases/${purchase._id}/attachments`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .field('category', 'invoice')
        .attach('file', validPdfBuffer, 'invoice_nov2026.pdf');

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data).toBeDefined();
      expect(res.body.data.id).toBeDefined();
      expect(res.body.data.originalName).toBe('invoice_nov2026.pdf');
      expect(res.body.data.contentType).toBe('application/pdf');
      expect(res.body.data.category).toBe('invoice');
      expect(res.body.data.status).toBe('active');
      expect(res.body.data.uploadedBy).toBe(ownerUserId);

      // Verify that internal R2 storage key is NOT exposed to client
      expect(res.body.data.key).toBeUndefined();

      // Verify uploadObject was called with private key convention
      expect(storageService.uploadObject).toHaveBeenCalledWith(
        expect.objectContaining({
          key: expect.stringMatching(
            new RegExp(`^shops/${shopId}/purchases/${purchase._id}/attachments/[a-f0-9-]+\\.pdf$`)
          ),
          contentType: 'application/pdf',
        })
      );

      // Verify MongoDB persistence
      const updatedPurchase = await Purchase.findById(purchase._id);
      expect(updatedPurchase?.attachments).toHaveLength(1);
      expect(updatedPurchase?.attachments[0].originalName).toBe('invoice_nov2026.pdf');
      expect(updatedPurchase?.attachments[0].category).toBe('invoice');
    });

    it('3.2 should upload a valid JPEG bill to a confirmed purchase', async () => {
      const purchase = await createTestPurchase('confirmed');

      const res = await request(app)
        .post(`/api/v1/shops/${shopId}/purchases/${purchase._id}/attachments`)
        .set('Authorization', `Bearer ${managerToken}`)
        .attach('file', validJpegBuffer, 'supplier_bill.jpg');

      expect(res.status).toBe(201);
      expect(res.body.data.contentType).toBe('image/jpeg');
      expect(res.body.data.category).toBe('bill'); // default category
    });

    it('3.3 should upload a valid PNG delivery document to a received purchase', async () => {
      const purchase = await createTestPurchase('received');

      const res = await request(app)
        .post(`/api/v1/shops/${shopId}/purchases/${purchase._id}/attachments`)
        .set('Authorization', `Bearer ${adminToken}`)
        .field('category', 'delivery_document')
        .attach('file', validPngBuffer, 'delivery_receipt.png');

      expect(res.status).toBe(201);
      expect(res.body.data.contentType).toBe('image/png');
      expect(res.body.data.category).toBe('delivery_document');
    });

    it('3.4 should upload a valid WebP document to a partially_received purchase', async () => {
      const purchase = await createTestPurchase('partially_received');

      const res = await request(app)
        .post(`/api/v1/shops/${shopId}/purchases/${purchase._id}/attachments`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .field('category', 'other')
        .attach('file', validWebpBuffer, 'document.webp');

      expect(res.status).toBe(201);
      expect(res.body.data.contentType).toBe('image/webp');
      expect(res.body.data.category).toBe('other');
    });

    it('3.5 should reject upload to a cancelled purchase with HTTP 409', async () => {
      const purchase = await createTestPurchase('cancelled');

      const res = await request(app)
        .post(`/api/v1/shops/${shopId}/purchases/${purchase._id}/attachments`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .attach('file', validPdfBuffer, 'invoice.pdf');

      expect(res.status).toBe(409);
      expect(res.body.success).toBe(false);
      expect(res.body.error).toMatch(/cancelled/i);
    });

    it('3.6 should reject executable binary (MZ) upload with HTTP 422', async () => {
      const purchase = await createTestPurchase('draft');

      const res = await request(app)
        .post(`/api/v1/shops/${shopId}/purchases/${purchase._id}/attachments`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .attach('file', executableMzBuffer, 'invoice.exe');

      expect(res.status).toBe(422);
      expect(res.body.success).toBe(false);
    });

    it('3.7 should reject SVG file disguised as PNG with HTTP 422', async () => {
      const purchase = await createTestPurchase('draft');

      const res = await request(app)
        .post(`/api/v1/shops/${shopId}/purchases/${purchase._id}/attachments`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .attach('file', svgBuffer, 'invoice.png');

      expect(res.status).toBe(422);
      expect(res.body.success).toBe(false);
    });

    it('3.8 should reject HTML disguised as PDF with HTTP 422', async () => {
      const purchase = await createTestPurchase('draft');

      const res = await request(app)
        .post(`/api/v1/shops/${shopId}/purchases/${purchase._id}/attachments`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .attach('file', htmlBuffer, 'bill.pdf');

      expect(res.status).toBe(422);
      expect(res.body.success).toBe(false);
    });

    it('3.9 should reject MIME mismatch (declared PDF but content is JPEG) with HTTP 422', async () => {
      const purchase = await createTestPurchase('draft');

      const res = await request(app)
        .post(`/api/v1/shops/${shopId}/purchases/${purchase._id}/attachments`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .attach('file', validJpegBuffer, 'bill.pdf'); // declared application/pdf by supertest from .pdf extension

      expect(res.status).toBe(422);
      expect(res.body.success).toBe(false);
    });

    it('3.10 should reject request without a file with HTTP 422', async () => {
      const purchase = await createTestPurchase('draft');

      const res = await request(app)
        .post(`/api/v1/shops/${shopId}/purchases/${purchase._id}/attachments`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .field('category', 'invoice');

      expect(res.status).toBe(422);
      expect(res.body.success).toBe(false);
      expect(res.body.error).toMatch(/file must be provided/i);
    });

    it('3.11 should reject unexpected form field name with HTTP 422', async () => {
      const purchase = await createTestPurchase('draft');

      const res = await request(app)
        .post(`/api/v1/shops/${shopId}/purchases/${purchase._id}/attachments`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .attach('wrongField', validPdfBuffer, 'invoice.pdf');

      expect(res.status).toBe(422);
      expect(res.body.success).toBe(false);
      expect(res.body.error).toMatch(/Unexpected field/i);
    });

    it('3.12 should enforce maximum 10 attachments per purchase (11th upload returns HTTP 409)', async () => {
      const purchase = await createTestPurchase('draft');

      // Prepopulate 10 attachments
      for (let i = 0; i < MAX_ATTACHMENTS_PER_PURCHASE; i++) {
        purchase.attachments.push({
          _id: new mongoose.Types.ObjectId(),
          key: `shops/${shopId}/purchases/${purchase._id}/attachments/test-${i}.pdf`,
          originalName: `test-${i}.pdf`,
          contentType: 'application/pdf',
          sizeBytes: 1024,
          category: 'bill',
          status: 'active',
          uploadedBy: new mongoose.Types.ObjectId(ownerUserId),
          uploadedAt: new Date(),
        } as any);
      }
      await purchase.save();

      // Attempt 11th upload
      const res = await request(app)
        .post(`/api/v1/shops/${shopId}/purchases/${purchase._id}/attachments`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .attach('file', validPdfBuffer, '11th_file.pdf');

      expect(res.status).toBe(409);
      expect(res.body.success).toBe(false);
      expect(res.body.error).toMatch(/Maximum attachment limit of 10 reached/i);
    });

    it('3.13 should reject upload with HTTP 409 ATTACHMENT_CAPACITY_BLOCKED before calling R2 when physical array is blocked by pending deletions (9 active + 1 deleting)', async () => {
      const purchase = await createTestPurchase('draft');

      // 9 active attachments
      for (let i = 0; i < 9; i++) {
        purchase.attachments.push({
          _id: new mongoose.Types.ObjectId(),
          key: `shops/${shopId}/purchases/${purchase._id}/attachments/active-${i}.pdf`,
          originalName: `active-${i}.pdf`,
          contentType: 'application/pdf',
          sizeBytes: 1024,
          category: 'bill',
          status: 'active',
          uploadedBy: new mongoose.Types.ObjectId(ownerUserId),
          uploadedAt: new Date(),
        } as any);
      }
      // 1 deleting attachment (total array length = 10)
      purchase.attachments.push({
        _id: new mongoose.Types.ObjectId(),
        key: `shops/${shopId}/purchases/${purchase._id}/attachments/deleting-0.pdf`,
        originalName: 'deleting-0.pdf',
        contentType: 'application/pdf',
        sizeBytes: 1024,
        category: 'bill',
        status: 'deleting',
        uploadedBy: new mongoose.Types.ObjectId(ownerUserId),
        uploadedAt: new Date(),
        deletedAt: new Date(),
      } as any);
      await purchase.save();

      const uploadSpy = vi.spyOn(storageService, 'uploadObject');

      const res = await request(app)
        .post(`/api/v1/shops/${shopId}/purchases/${purchase._id}/attachments`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .attach('file', validPdfBuffer, 'blocked_upload.pdf');

      expect(res.status).toBe(409);
      expect(res.body.success).toBe(false);
      expect(res.body.error).toMatch(/temporarily blocked by pending deletions/i);

      // Verify R2 upload was NOT dispatched when capacity is already blocked
      expect(uploadSpy).not.toHaveBeenCalled();
    });

    it('3.14 should restore upload capacity after retrying and finalizing the deleting attachment', async () => {
      const purchase = await createTestPurchase('draft');
      const deletingAttId = new mongoose.Types.ObjectId();
      const deletingKey = `shops/${shopId}/purchases/${purchase._id}/attachments/deleting-retried.pdf`;

      for (let i = 0; i < 9; i++) {
        purchase.attachments.push({
          _id: new mongoose.Types.ObjectId(),
          key: `shops/${shopId}/purchases/${purchase._id}/attachments/active-${i}.pdf`,
          originalName: `active-${i}.pdf`,
          contentType: 'application/pdf',
          sizeBytes: 1024,
          category: 'bill',
          status: 'active',
          uploadedBy: new mongoose.Types.ObjectId(ownerUserId),
          uploadedAt: new Date(),
        } as any);
      }
      purchase.attachments.push({
        _id: deletingAttId,
        key: deletingKey,
        originalName: 'deleting-retried.pdf',
        contentType: 'application/pdf',
        sizeBytes: 1024,
        category: 'bill',
        status: 'deleting',
        uploadedBy: new mongoose.Types.ObjectId(ownerUserId),
        uploadedAt: new Date(),
        deletedAt: new Date(),
      } as any);
      await purchase.save();

      // 1. Retry deletion of the deleting attachment
      const deleteRes = await request(app)
        .delete(`/api/v1/shops/${shopId}/purchases/${purchase._id}/attachments/${deletingAttId}`)
        .set('Authorization', `Bearer ${ownerToken}`);

      expect(deleteRes.status).toBe(200);
      expect(deleteRes.body.success).toBe(true);

      // Verify array size is now 9
      const recheckedPurchase = await Purchase.findById(purchase._id);
      expect(recheckedPurchase?.attachments).toHaveLength(9);

      // 2. Now upload the 10th attachment successfully
      const uploadRes = await request(app)
        .post(`/api/v1/shops/${shopId}/purchases/${purchase._id}/attachments`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .attach('file', validPdfBuffer, 'tenth_attachment.pdf');

      expect(uploadRes.status).toBe(201);
      expect(uploadRes.body.success).toBe(true);

      // Verify purchase now has exactly 10 active attachments
      const finalPurchase = await Purchase.findById(purchase._id);
      expect(finalPurchase?.attachments).toHaveLength(10);
      expect(finalPurchase?.attachments.every((a) => a.status === 'active')).toBe(true);

      // 3. Attempting an 11th upload must now be rejected
      const eleventhRes = await request(app)
        .post(`/api/v1/shops/${shopId}/purchases/${purchase._id}/attachments`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .attach('file', validPdfBuffer, 'eleventh_attachment.pdf');

      expect(eleventhRes.status).toBe(409);
      expect(eleventhRes.body.error).toMatch(/Maximum attachment limit of 10 reached/i);
    });

    it('3.15 should execute compensating R2 deleteObject if MongoDB persistence fails after upload', async () => {
      const purchase = await createTestPurchase('draft');

      // Pre-fill 9 attachments
      for (let i = 0; i < 9; i++) {
        purchase.attachments.push({
          _id: new mongoose.Types.ObjectId(),
          key: `shops/${shopId}/purchases/${purchase._id}/attachments/test-${i}.pdf`,
          originalName: `test-${i}.pdf`,
          contentType: 'application/pdf',
          sizeBytes: 1024,
          category: 'bill',
          status: 'active',
          uploadedBy: new mongoose.Types.ObjectId(ownerUserId),
          uploadedAt: new Date(),
        } as any);
      }
      await purchase.save();

      // Simulate concurrent race: between check and update, another process adds the 10th attachment
      const origFindOneAndUpdate = Purchase.findOneAndUpdate.bind(Purchase);
      vi.spyOn(Purchase, 'findOneAndUpdate').mockImplementationOnce(async (...args: any[]) => {
        // Concurrently insert 10th attachment into DB so condition 'attachments.9': { $exists: false } fails
        await Purchase.updateOne(
          { _id: purchase._id },
          {
            $push: {
              attachments: {
                _id: new mongoose.Types.ObjectId(),
                key: `shops/${shopId}/purchases/${purchase._id}/attachments/concurrent.pdf`,
                originalName: 'concurrent.pdf',
                contentType: 'application/pdf',
                sizeBytes: 1024,
                category: 'bill',
                status: 'active',
                uploadedBy: new mongoose.Types.ObjectId(ownerUserId),
                uploadedAt: new Date(),
              },
            },
          }
        );
        return origFindOneAndUpdate(...args);
      });

      const res = await request(app)
        .post(`/api/v1/shops/${shopId}/purchases/${purchase._id}/attachments`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .attach('file', validPdfBuffer, 'racing_upload.pdf');

      expect(res.status).toBe(409);
      expect(res.body.error).toMatch(/Maximum attachment limit of 10 reached/i);

      // Verify compensating deletion was invoked
      expect(storageService.deleteObject).toHaveBeenCalledWith(
        expect.stringMatching(new RegExp(`^shops/${shopId}/purchases/${purchase._id}/attachments/`))
      );
    });

    it('3.16 should serialize concurrent uploads competing for the final slot so active attachments never exceed 10', async () => {
      const purchase = await createTestPurchase('draft');

      // Pre-fill 9 active attachments
      for (let i = 0; i < 9; i++) {
        purchase.attachments.push({
          _id: new mongoose.Types.ObjectId(),
          key: `shops/${shopId}/purchases/${purchase._id}/attachments/active-${i}.pdf`,
          originalName: `active-${i}.pdf`,
          contentType: 'application/pdf',
          sizeBytes: 1024,
          category: 'bill',
          status: 'active',
          uploadedBy: new mongoose.Types.ObjectId(ownerUserId),
          uploadedAt: new Date(),
        } as any);
      }
      await purchase.save();

      // Launch two concurrent uploads for the 10th slot
      const [res1, res2] = await Promise.all([
        request(app)
          .post(`/api/v1/shops/${shopId}/purchases/${purchase._id}/attachments`)
          .set('Authorization', `Bearer ${ownerToken}`)
          .attach('file', validPdfBuffer, 'racing_a.pdf'),
        request(app)
          .post(`/api/v1/shops/${shopId}/purchases/${purchase._id}/attachments`)
          .set('Authorization', `Bearer ${adminToken}`)
          .attach('file', validPdfBuffer, 'racing_b.pdf'),
      ]);

      const statuses = [res1.status, res2.status].sort();
      expect(statuses).toEqual([201, 409]);

      // Exactly 10 active attachments in DB
      const afterPurchase = await Purchase.findById(purchase._id);
      expect(afterPurchase?.attachments).toHaveLength(10);
      expect(afterPurchase?.attachments.every((a) => a.status === 'active')).toBe(true);
    });
  });

  // =========================================================================
  // SECTION 4: List Attachments API
  // =========================================================================
  describe('4. GET /purchases/:purchaseId/attachments - Listing', () => {
    it('4.1 should return an empty list when purchase has no attachments', async () => {
      const purchase = await createTestPurchase('draft');

      const res = await request(app)
        .get(`/api/v1/shops/${shopId}/purchases/${purchase._id}/attachments`)
        .set('Authorization', `Bearer ${ownerToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data).toEqual([]);
    });

    it('4.2 should list active attachments and omit private storage keys', async () => {
      const purchase = await createTestPurchase('confirmed');
      const attId = new mongoose.Types.ObjectId();

      purchase.attachments.push({
        _id: attId,
        key: `shops/${shopId}/purchases/${purchase._id}/attachments/secret-key.pdf`,
        originalName: 'supplier_invoice.pdf',
        contentType: 'application/pdf',
        sizeBytes: 2048,
        category: 'invoice',
        status: 'active',
        uploadedBy: new mongoose.Types.ObjectId(ownerUserId),
        uploadedAt: new Date(),
      } as any);
      await purchase.save();

      const res = await request(app)
        .get(`/api/v1/shops/${shopId}/purchases/${purchase._id}/attachments`)
        .set('Authorization', `Bearer ${managerToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data).toHaveLength(1);
      expect(res.body.data[0].id).toBe(attId.toHexString());
      expect(res.body.data[0].originalName).toBe('supplier_invoice.pdf');
      expect(res.body.data[0].category).toBe('invoice');
      expect(res.body.data[0].key).toBeUndefined(); // internal key omitted
    });

    it('4.3 should exclude attachments with status "deleting" from listing', async () => {
      const purchase = await createTestPurchase('draft');
      const activeId = new mongoose.Types.ObjectId();
      const deletingId = new mongoose.Types.ObjectId();

      purchase.attachments.push(
        {
          _id: activeId,
          key: `shops/${shopId}/purchases/${purchase._id}/attachments/active.pdf`,
          originalName: 'active.pdf',
          contentType: 'application/pdf',
          sizeBytes: 1024,
          category: 'bill',
          status: 'active',
          uploadedBy: new mongoose.Types.ObjectId(ownerUserId),
          uploadedAt: new Date(),
        } as any,
        {
          _id: deletingId,
          key: `shops/${shopId}/purchases/${purchase._id}/attachments/deleting.pdf`,
          originalName: 'deleting.pdf',
          contentType: 'application/pdf',
          sizeBytes: 1024,
          category: 'bill',
          status: 'deleting',
          uploadedBy: new mongoose.Types.ObjectId(ownerUserId),
          uploadedAt: new Date(),
          deletedAt: new Date(),
        } as any
      );
      await purchase.save();

      const res = await request(app)
        .get(`/api/v1/shops/${shopId}/purchases/${purchase._id}/attachments`)
        .set('Authorization', `Bearer ${ownerToken}`);

      expect(res.status).toBe(200);
      expect(res.body.data).toHaveLength(1);
      expect(res.body.data[0].id).toBe(activeId.toHexString());
    });

    it('4.4 should return 404 if purchase not found', async () => {
      const fakeId = new mongoose.Types.ObjectId().toHexString();
      const res = await request(app)
        .get(`/api/v1/shops/${shopId}/purchases/${fakeId}/attachments`)
        .set('Authorization', `Bearer ${ownerToken}`);

      expect(res.status).toBe(404);
      expect(res.body.success).toBe(false);
    });

    it('4.5 should return 404 when querying purchase belonging to another shop', async () => {
      const otherPurchase = await Purchase.create({
        shopId: otherShopId,
        supplierId: null,
        purchaseDate: new Date(),
        taxMode: 'exclusive',
        status: 'draft',
        items: [],
        payment: { status: 'unpaid', paidAmountPaise: 0 },
        subtotalPaise: 0,
        totalDiscountPaise: 0,
        totalTaxPaise: 0,
        grandTotalPaise: 0,
        attachments: [],
        createdBy: new mongoose.Types.ObjectId(ownerUserId),
        updatedBy: new mongoose.Types.ObjectId(ownerUserId),
      });

      const res = await request(app)
        .get(`/api/v1/shops/${shopId}/purchases/${otherPurchase._id}/attachments`)
        .set('Authorization', `Bearer ${ownerToken}`);

      expect(res.status).toBe(404);
    });
  });

  // =========================================================================
  // SECTION 5: Presigned Download URL API
  // =========================================================================
  describe('5. GET /purchases/:purchaseId/attachments/:attachmentId/download', () => {
    it('5.1 should generate a 60-second presigned download URL for active attachment', async () => {
      const purchase = await createTestPurchase('draft');
      const attId = new mongoose.Types.ObjectId();

      purchase.attachments.push({
        _id: attId,
        key: `shops/${shopId}/purchases/${purchase._id}/attachments/bill123.pdf`,
        originalName: 'tax_invoice_signed.pdf',
        contentType: 'application/pdf',
        sizeBytes: 4096,
        category: 'invoice',
        status: 'active',
        uploadedBy: new mongoose.Types.ObjectId(ownerUserId),
        uploadedAt: new Date(),
      } as any);
      await purchase.save();

      const res = await request(app)
        .get(
          `/api/v1/shops/${shopId}/purchases/${purchase._id}/attachments/${attId}/download`
        )
        .set('Authorization', `Bearer ${ownerToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.downloadUrl).toBeDefined();
      expect(res.body.data.downloadUrl).toContain('https://pub-r2.test/');
      expect(res.body.data.expiresInSeconds).toBe(60);
      expect(res.body.data.originalName).toBe('tax_invoice_signed.pdf');
      expect(res.body.data.contentType).toBe('application/pdf');

      expect(storageService.getPresignedDownloadUrl).toHaveBeenCalledWith(
        expect.objectContaining({
          key: `shops/${shopId}/purchases/${purchase._id}/attachments/bill123.pdf`,
          originalFileName: 'tax_invoice_signed.pdf',
          expiresInSeconds: 60,
        })
      );
    });

    it('5.2 should return 404 when downloading non-existent attachmentId', async () => {
      const purchase = await createTestPurchase('draft');
      const fakeAttId = new mongoose.Types.ObjectId();

      const res = await request(app)
        .get(
          `/api/v1/shops/${shopId}/purchases/${purchase._id}/attachments/${fakeAttId}/download`
        )
        .set('Authorization', `Bearer ${ownerToken}`);

      expect(res.status).toBe(404);
      expect(res.body.success).toBe(false);
      expect(res.body.error).toMatch(/attachment not found/i);
    });

    it('5.3 should return 404 when attachment status is "deleting"', async () => {
      const purchase = await createTestPurchase('draft');
      const attId = new mongoose.Types.ObjectId();

      purchase.attachments.push({
        _id: attId,
        key: `shops/${shopId}/purchases/${purchase._id}/attachments/deleted.pdf`,
        originalName: 'deleted.pdf',
        contentType: 'application/pdf',
        sizeBytes: 1024,
        category: 'bill',
        status: 'deleting',
        uploadedBy: new mongoose.Types.ObjectId(ownerUserId),
        uploadedAt: new Date(),
        deletedAt: new Date(),
      } as any);
      await purchase.save();

      const res = await request(app)
        .get(
          `/api/v1/shops/${shopId}/purchases/${purchase._id}/attachments/${attId}/download`
        )
        .set('Authorization', `Bearer ${ownerToken}`);

      expect(res.status).toBe(404);
      expect(res.body.success).toBe(false);
    });
  });

  // =========================================================================
  // SECTION 6: Two-Phase Safe Attachment Deletion
  // =========================================================================
  describe('6. DELETE /purchases/:purchaseId/attachments/:attachmentId - Deletion', () => {
    it('6.1 should successfully delete attachment through two-phase execution (soft mark -> R2 delete -> DB pull)', async () => {
      const purchase = await createTestPurchase('draft');
      const attId = new mongoose.Types.ObjectId();
      const r2Key = `shops/${shopId}/purchases/${purchase._id}/attachments/to_delete.pdf`;

      purchase.attachments.push({
        _id: attId,
        key: r2Key,
        originalName: 'to_delete.pdf',
        contentType: 'application/pdf',
        sizeBytes: 1024,
        category: 'bill',
        status: 'active',
        uploadedBy: new mongoose.Types.ObjectId(ownerUserId),
        uploadedAt: new Date(),
      } as any);
      await purchase.save();

      const res = await request(app)
        .delete(
          `/api/v1/shops/${shopId}/purchases/${purchase._id}/attachments/${attId}`
        )
        .set('Authorization', `Bearer ${managerToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.attachmentId).toBe(attId.toHexString());

      // Verify R2 deleteObject was called
      expect(storageService.deleteObject).toHaveBeenCalledWith(r2Key);

      // Verify attachment was completely pulled from DB
      const afterPurchase = await Purchase.findById(purchase._id);
      expect(afterPurchase?.attachments).toHaveLength(0);
    });

    it('6.2 should return 500 and retain attachment in "deleting" status if R2 deletion fails', async () => {
      const purchase = await createTestPurchase('draft');
      const attId = new mongoose.Types.ObjectId();
      const r2Key = `shops/${shopId}/purchases/${purchase._id}/attachments/r2_fail.pdf`;

      purchase.attachments.push({
        _id: attId,
        key: r2Key,
        originalName: 'r2_fail.pdf',
        contentType: 'application/pdf',
        sizeBytes: 1024,
        category: 'bill',
        status: 'active',
        uploadedBy: new mongoose.Types.ObjectId(ownerUserId),
        uploadedAt: new Date(),
      } as any);
      await purchase.save();

      // Simulate Cloudflare R2 outage
      vi.spyOn(storageService, 'deleteObject').mockRejectedValueOnce(
        new Error('R2 503 Service Unavailable')
      );

      const res = await request(app)
        .delete(
          `/api/v1/shops/${shopId}/purchases/${purchase._id}/attachments/${attId}`
        )
        .set('Authorization', `Bearer ${ownerToken}`);

      expect(res.status).toBe(500);
      expect(res.body.success).toBe(false);
      expect(res.body.error).toMatch(/failed to delete attachment from object storage/i);

      // Verify attachment metadata remains in DB marked as 'deleting' for reconciliation
      const afterPurchase = await Purchase.findById(purchase._id);
      expect(afterPurchase?.attachments).toHaveLength(1);
      expect(afterPurchase?.attachments[0].status).toBe('deleting');
      expect(afterPurchase?.attachments[0].deletedAt).toBeDefined();
    });

    it('6.3 should safely resume and complete deletion if attachment is already in "deleting" status on retry', async () => {
      const purchase = await createTestPurchase('draft');
      const attId = new mongoose.Types.ObjectId();
      const r2Key = `shops/${shopId}/purchases/${purchase._id}/attachments/recoverable.pdf`;

      // Simulates an attachment left in 'deleting' status after a previous failed attempt
      purchase.attachments.push({
        _id: attId,
        key: r2Key,
        originalName: 'recoverable.pdf',
        contentType: 'application/pdf',
        sizeBytes: 1024,
        category: 'bill',
        status: 'deleting',
        uploadedBy: new mongoose.Types.ObjectId(ownerUserId),
        uploadedAt: new Date(),
        deletedAt: new Date(),
      } as any);
      await purchase.save();

      const res = await request(app)
        .delete(
          `/api/v1/shops/${shopId}/purchases/${purchase._id}/attachments/${attId}`
        )
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.attachmentId).toBe(attId.toHexString());

      // Verify R2 deleteObject was called with server-controlled key
      expect(storageService.deleteObject).toHaveBeenCalledWith(r2Key);

      // Verify attachment was pulled from MongoDB
      const afterPurchase = await Purchase.findById(purchase._id);
      expect(afterPurchase?.attachments).toHaveLength(0);
    });

    it('6.4 should treat an already-absent R2 object (NoSuchKey / 404) as a valid cleanup outcome on retry', async () => {
      const purchase = await createTestPurchase('draft');
      const attId = new mongoose.Types.ObjectId();
      const r2Key = `shops/${shopId}/purchases/${purchase._id}/attachments/already_gone.pdf`;

      purchase.attachments.push({
        _id: attId,
        key: r2Key,
        originalName: 'already_gone.pdf',
        contentType: 'application/pdf',
        sizeBytes: 1024,
        category: 'bill',
        status: 'deleting',
        uploadedBy: new mongoose.Types.ObjectId(ownerUserId),
        uploadedAt: new Date(),
        deletedAt: new Date(),
      } as any);
      await purchase.save();

      // Mock R2 throwing NoSuchKey / 404 (e.g. object already removed from storage)
      const noSuchKeyErr = new Error('The specified key does not exist');
      (noSuchKeyErr as any).name = 'NoSuchKey';
      (noSuchKeyErr as any).$metadata = { httpStatusCode: 404 };
      vi.spyOn(storageService, 'deleteObject').mockRejectedValueOnce(noSuchKeyErr);

      const res = await request(app)
        .delete(
          `/api/v1/shops/${shopId}/purchases/${purchase._id}/attachments/${attId}`
        )
        .set('Authorization', `Bearer ${ownerToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);

      // Verify MongoDB record was cleaned up
      const afterPurchase = await Purchase.findById(purchase._id);
      expect(afterPurchase?.attachments).toHaveLength(0);
    });

    it('6.5 should retain "deleting" metadata if MongoDB $pull fails after R2 deletion, allowing a subsequent retry to succeed', async () => {
      const purchase = await createTestPurchase('draft');
      const attId = new mongoose.Types.ObjectId();
      const r2Key = `shops/${shopId}/purchases/${purchase._id}/attachments/pull_fail.pdf`;

      purchase.attachments.push({
        _id: attId,
        key: r2Key,
        originalName: 'pull_fail.pdf',
        contentType: 'application/pdf',
        sizeBytes: 1024,
        category: 'bill',
        status: 'active',
        uploadedBy: new mongoose.Types.ObjectId(ownerUserId),
        uploadedAt: new Date(),
      } as any);
      await purchase.save();

      // 1. First attempt: mock Purchase.updateOne ($pull) throwing a database error
      const origUpdateOne = Purchase.updateOne.bind(Purchase);
      vi.spyOn(Purchase, 'updateOne').mockRejectedValueOnce(
        new Error('MongoDB connection timeout during $pull')
      );

      const failRes = await request(app)
        .delete(
          `/api/v1/shops/${shopId}/purchases/${purchase._id}/attachments/${attId}`
        )
        .set('Authorization', `Bearer ${ownerToken}`);

      expect(failRes.status).toBe(500);

      // Verify attachment remains in DB with status 'deleting'
      const midPurchase = await Purchase.findById(purchase._id);
      expect(midPurchase?.attachments).toHaveLength(1);
      expect(midPurchase?.attachments[0].status).toBe('deleting');

      // 2. Retry attempt: now Purchase.updateOne succeeds
      const retryRes = await request(app)
        .delete(
          `/api/v1/shops/${shopId}/purchases/${purchase._id}/attachments/${attId}`
        )
        .set('Authorization', `Bearer ${ownerToken}`);

      expect(retryRes.status).toBe(200);
      expect(retryRes.body.success).toBe(true);

      // Verify final cleanup completed
      const afterPurchase = await Purchase.findById(purchase._id);
      expect(afterPurchase?.attachments).toHaveLength(0);
    });

    it('6.6 should safely handle two concurrent DELETE requests on the same active attachment without metadata corruption', async () => {
      const purchase = await createTestPurchase('draft');
      const attId = new mongoose.Types.ObjectId();
      const r2Key = `shops/${shopId}/purchases/${purchase._id}/attachments/concurrent_del.pdf`;

      purchase.attachments.push({
        _id: attId,
        key: r2Key,
        originalName: 'concurrent_del.pdf',
        contentType: 'application/pdf',
        sizeBytes: 1024,
        category: 'bill',
        status: 'active',
        uploadedBy: new mongoose.Types.ObjectId(ownerUserId),
        uploadedAt: new Date(),
      } as any);
      await purchase.save();

      // Fire 2 concurrent DELETE requests
      const [res1, res2] = await Promise.all([
        request(app)
          .delete(`/api/v1/shops/${shopId}/purchases/${purchase._id}/attachments/${attId}`)
          .set('Authorization', `Bearer ${ownerToken}`),
        request(app)
          .delete(`/api/v1/shops/${shopId}/purchases/${purchase._id}/attachments/${attId}`)
          .set('Authorization', `Bearer ${adminToken}`),
      ]);

      // Both requests complete with valid outcomes (200 success or one 200 and one 404 if serialized)
      const validStatuses = [res1.status, res2.status].every((s) => s === 200 || s === 404);
      expect(validStatuses).toBe(true);
      expect([res1.status, res2.status]).toContain(200);

      // Verify attachment was cleanly removed without corrupting other data
      const afterPurchase = await Purchase.findById(purchase._id);
      expect(afterPurchase?.attachments).toHaveLength(0);
    });

    it('6.7 should return 404 when retrying DELETE after another request has already completed cleanup', async () => {
      const purchase = await createTestPurchase('draft');
      const attId = new mongoose.Types.ObjectId();

      purchase.attachments.push({
        _id: attId,
        key: `shops/${shopId}/purchases/${purchase._id}/attachments/already_done.pdf`,
        originalName: 'already_done.pdf',
        contentType: 'application/pdf',
        sizeBytes: 1024,
        category: 'bill',
        status: 'active',
        uploadedBy: new mongoose.Types.ObjectId(ownerUserId),
        uploadedAt: new Date(),
      } as any);
      await purchase.save();

      // First request completes deletion
      const firstRes = await request(app)
        .delete(`/api/v1/shops/${shopId}/purchases/${purchase._id}/attachments/${attId}`)
        .set('Authorization', `Bearer ${ownerToken}`);
      expect(firstRes.status).toBe(200);

      // Second request after cleanup must return 404 Attachment not found
      const secondRes = await request(app)
        .delete(`/api/v1/shops/${shopId}/purchases/${purchase._id}/attachments/${attId}`)
        .set('Authorization', `Bearer ${ownerToken}`);

      expect(secondRes.status).toBe(404);
      expect(secondRes.body.error).toMatch(/attachment not found/i);
    });

    it('6.8 should reject deleting an attachment on a purchase belonging to another shop with HTTP 404', async () => {
      const otherPurchase = await Purchase.create({
        shopId: otherShopId,
        supplierId: null,
        purchaseDate: new Date(),
        taxMode: 'exclusive',
        status: 'draft',
        items: [],
        payment: { status: 'unpaid', paidAmountPaise: 0 },
        subtotalPaise: 0,
        totalDiscountPaise: 0,
        totalTaxPaise: 0,
        grandTotalPaise: 0,
        attachments: [
          {
            _id: new mongoose.Types.ObjectId(),
            key: 'shops/other/key.pdf',
            originalName: 'other.pdf',
            contentType: 'application/pdf',
            sizeBytes: 1024,
            category: 'bill',
            status: 'active',
            uploadedBy: new mongoose.Types.ObjectId(ownerUserId),
            uploadedAt: new Date(),
          },
        ],
        createdBy: new mongoose.Types.ObjectId(ownerUserId),
        updatedBy: new mongoose.Types.ObjectId(ownerUserId),
      });

      const otherAttId = otherPurchase.attachments[0]._id;

      // Attempt to delete via shopId (which does not own otherPurchase)
      const res = await request(app)
        .delete(`/api/v1/shops/${shopId}/purchases/${otherPurchase._id}/attachments/${otherAttId}`)
        .set('Authorization', `Bearer ${ownerToken}`);

      expect(res.status).toBe(404);
    });

    it('6.9 should return 404 when attempting to delete non-existent attachment', async () => {
      const purchase = await createTestPurchase('draft');
      const fakeAttId = new mongoose.Types.ObjectId();

      const res = await request(app)
        .delete(
          `/api/v1/shops/${shopId}/purchases/${purchase._id}/attachments/${fakeAttId}`
        )
        .set('Authorization', `Bearer ${ownerToken}`);

      expect(res.status).toBe(404);
      expect(res.body.success).toBe(false);
    });

    it('6.10 should treat explicit NoSuchKey by error code as successful cleanup on retry (E-01)', async () => {
      const purchase = await createTestPurchase('draft');
      const attId = new mongoose.Types.ObjectId();
      const r2Key = `shops/${shopId}/purchases/${purchase._id}/attachments/nosuchkey_code.pdf`;

      purchase.attachments.push({
        _id: attId,
        key: r2Key,
        originalName: 'nosuchkey_code.pdf',
        contentType: 'application/pdf',
        sizeBytes: 1024,
        category: 'bill',
        status: 'deleting',
        uploadedBy: new mongoose.Types.ObjectId(ownerUserId),
        uploadedAt: new Date(),
        deletedAt: new Date(),
      } as any);
      await purchase.save();

      const noSuchKeyErr = new Error('Key does not exist');
      (noSuchKeyErr as any).code = 'NoSuchKey';
      vi.spyOn(storageService, 'deleteObject').mockRejectedValueOnce(noSuchKeyErr);

      const res = await request(app)
        .delete(`/api/v1/shops/${shopId}/purchases/${purchase._id}/attachments/${attId}`)
        .set('Authorization', `Bearer ${ownerToken}`);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);

      const afterPurchase = await Purchase.findById(purchase._id);
      expect(afterPurchase?.attachments).toHaveLength(0);
    });

    it('6.11 should preserve "deleting" metadata and return 500 when R2 returns NoSuchBucket with HTTP 404 (E-01)', async () => {
      const purchase = await createTestPurchase('draft');
      const attId = new mongoose.Types.ObjectId();
      const r2Key = `shops/${shopId}/purchases/${purchase._id}/attachments/nobucket.pdf`;

      purchase.attachments.push({
        _id: attId,
        key: r2Key,
        originalName: 'nobucket.pdf',
        contentType: 'application/pdf',
        sizeBytes: 1024,
        category: 'bill',
        status: 'active',
        uploadedBy: new mongoose.Types.ObjectId(ownerUserId),
        uploadedAt: new Date(),
      } as any);
      await purchase.save();

      const noBucketErr = new Error('The specified bucket does not exist');
      (noBucketErr as any).name = 'NoSuchBucket';
      (noBucketErr as any).$metadata = { httpStatusCode: 404 };
      vi.spyOn(storageService, 'deleteObject').mockRejectedValueOnce(noBucketErr);

      const res = await request(app)
        .delete(`/api/v1/shops/${shopId}/purchases/${purchase._id}/attachments/${attId}`)
        .set('Authorization', `Bearer ${ownerToken}`);

      expect(res.status).toBe(500);
      expect(res.body.error).toMatch(/failed to delete attachment from object storage/i);

      // Verify attachment was NOT removed and status is 'deleting'
      const afterPurchase = await Purchase.findById(purchase._id);
      expect(afterPurchase?.attachments).toHaveLength(1);
      expect(afterPurchase?.attachments[0].status).toBe('deleting');
      expect(afterPurchase?.attachments[0]._id.toString()).toBe(attId.toString());
    });

    it('6.12 should preserve "deleting" metadata and return 500 when R2 returns unknown HTTP 404 (E-01)', async () => {
      const purchase = await createTestPurchase('draft');
      const attId = new mongoose.Types.ObjectId();
      const r2Key = `shops/${shopId}/purchases/${purchase._id}/attachments/unknown404.pdf`;

      purchase.attachments.push({
        _id: attId,
        key: r2Key,
        originalName: 'unknown404.pdf',
        contentType: 'application/pdf',
        sizeBytes: 1024,
        category: 'bill',
        status: 'active',
        uploadedBy: new mongoose.Types.ObjectId(ownerUserId),
        uploadedAt: new Date(),
      } as any);
      await purchase.save();

      const generic404Err = new Error('Unknown Resource Not Found');
      (generic404Err as any).name = 'HttpNotFound';
      (generic404Err as any).$metadata = { httpStatusCode: 404 };
      vi.spyOn(storageService, 'deleteObject').mockRejectedValueOnce(generic404Err);

      const res = await request(app)
        .delete(`/api/v1/shops/${shopId}/purchases/${purchase._id}/attachments/${attId}`)
        .set('Authorization', `Bearer ${ownerToken}`);

      expect(res.status).toBe(500);
      expect(res.body.error).toMatch(/failed to delete attachment from object storage/i);

      const afterPurchase = await Purchase.findById(purchase._id);
      expect(afterPurchase?.attachments).toHaveLength(1);
      expect(afterPurchase?.attachments[0].status).toBe('deleting');
    });

    it('6.13 should preserve "deleting" metadata and return 500 when R2 returns AccessDenied (HTTP 403) (E-01)', async () => {
      const purchase = await createTestPurchase('draft');
      const attId = new mongoose.Types.ObjectId();
      const r2Key = `shops/${shopId}/purchases/${purchase._id}/attachments/denied.pdf`;

      purchase.attachments.push({
        _id: attId,
        key: r2Key,
        originalName: 'denied.pdf',
        contentType: 'application/pdf',
        sizeBytes: 1024,
        category: 'bill',
        status: 'active',
        uploadedBy: new mongoose.Types.ObjectId(ownerUserId),
        uploadedAt: new Date(),
      } as any);
      await purchase.save();

      const accessDeniedErr = new Error('Access Denied');
      (accessDeniedErr as any).name = 'AccessDenied';
      (accessDeniedErr as any).$metadata = { httpStatusCode: 403 };
      vi.spyOn(storageService, 'deleteObject').mockRejectedValueOnce(accessDeniedErr);

      const res = await request(app)
        .delete(`/api/v1/shops/${shopId}/purchases/${purchase._id}/attachments/${attId}`)
        .set('Authorization', `Bearer ${ownerToken}`);

      expect(res.status).toBe(500);
      expect(res.body.error).toMatch(/failed to delete attachment from object storage/i);

      const afterPurchase = await Purchase.findById(purchase._id);
      expect(afterPurchase?.attachments).toHaveLength(1);
      expect(afterPurchase?.attachments[0].status).toBe('deleting');
    });

    it('6.14 should successfully complete cleanup on retry after a storage failure is resolved (E-01)', async () => {
      const purchase = await createTestPurchase('draft');
      const attId = new mongoose.Types.ObjectId();
      const r2Key = `shops/${shopId}/purchases/${purchase._id}/attachments/retry_success.pdf`;

      purchase.attachments.push({
        _id: attId,
        key: r2Key,
        originalName: 'retry_success.pdf',
        contentType: 'application/pdf',
        sizeBytes: 1024,
        category: 'bill',
        status: 'active',
        uploadedBy: new mongoose.Types.ObjectId(ownerUserId),
        uploadedAt: new Date(),
      } as any);
      await purchase.save();

      // First attempt: AccessDenied
      const accessDeniedErr = new Error('Access Denied');
      (accessDeniedErr as any).name = 'AccessDenied';
      vi.spyOn(storageService, 'deleteObject').mockRejectedValueOnce(accessDeniedErr);

      const failRes = await request(app)
        .delete(`/api/v1/shops/${shopId}/purchases/${purchase._id}/attachments/${attId}`)
        .set('Authorization', `Bearer ${ownerToken}`);
      expect(failRes.status).toBe(500);

      // Verify left in deleting
      const midPurchase = await Purchase.findById(purchase._id);
      expect(midPurchase?.attachments[0].status).toBe('deleting');

      // Second attempt (retry): R2 credentials/permissions restored, deleteObject succeeds
      const successRes = await request(app)
        .delete(`/api/v1/shops/${shopId}/purchases/${purchase._id}/attachments/${attId}`)
        .set('Authorization', `Bearer ${ownerToken}`);
      expect(successRes.status).toBe(200);
      expect(successRes.body.success).toBe(true);

      // Verify attachment successfully removed
      const finalPurchase = await Purchase.findById(purchase._id);
      expect(finalPurchase?.attachments).toHaveLength(0);
    });

    it('6.15 should leave unrelated attachments completely unchanged during failed and successful deletions (E-01)', async () => {
      const purchase = await createTestPurchase('draft');
      const targetAttId = new mongoose.Types.ObjectId();
      const otherAttId = new mongoose.Types.ObjectId();

      purchase.attachments.push(
        {
          _id: targetAttId,
          key: `shops/${shopId}/purchases/${purchase._id}/attachments/target.pdf`,
          originalName: 'target.pdf',
          contentType: 'application/pdf',
          sizeBytes: 2048,
          category: 'bill',
          status: 'active',
          uploadedBy: new mongoose.Types.ObjectId(ownerUserId),
          uploadedAt: new Date(),
        } as any,
        {
          _id: otherAttId,
          key: `shops/${shopId}/purchases/${purchase._id}/attachments/other_safe.pdf`,
          originalName: 'other_safe.pdf',
          contentType: 'application/pdf',
          sizeBytes: 4096,
          category: 'invoice',
          status: 'active',
          uploadedBy: new mongoose.Types.ObjectId(ownerUserId),
          uploadedAt: new Date(),
        } as any
      );
      await purchase.save();

      // 1. Target deletion fails due to network outage
      vi.spyOn(storageService, 'deleteObject').mockRejectedValueOnce(
        new Error('R2 504 Gateway Timeout')
      );

      const failRes = await request(app)
        .delete(`/api/v1/shops/${shopId}/purchases/${purchase._id}/attachments/${targetAttId}`)
        .set('Authorization', `Bearer ${ownerToken}`);
      expect(failRes.status).toBe(500);

      // Other attachment must be strictly untouched and active
      const midPurchase = await Purchase.findById(purchase._id);
      expect(midPurchase?.attachments).toHaveLength(2);
      const midOther = midPurchase?.attachments.find((a) => a._id.toString() === otherAttId.toString());
      expect(midOther?.status).toBe('active');
      expect(midOther?.originalName).toBe('other_safe.pdf');
      expect(midOther?.sizeBytes).toBe(4096);

      // 2. Retry target deletion successfully
      const successRes = await request(app)
        .delete(`/api/v1/shops/${shopId}/purchases/${purchase._id}/attachments/${targetAttId}`)
        .set('Authorization', `Bearer ${ownerToken}`);
      expect(successRes.status).toBe(200);

      // Other attachment must STILL be active and intact
      const finalPurchase = await Purchase.findById(purchase._id);
      expect(finalPurchase?.attachments).toHaveLength(1);
      expect(finalPurchase?.attachments[0]._id.toString()).toBe(otherAttId.toString());
      expect(finalPurchase?.attachments[0].status).toBe('active');
      expect(finalPurchase?.attachments[0].originalName).toBe('other_safe.pdf');
    });
  });

  // =========================================================================
  // SECTION 7: RBAC & Tenant Isolation
  // =========================================================================
  describe('7. Authorization & Tenant Security', () => {
    it('7.1 should allow Owner, Admin, and Manager to upload attachments (purchases:edit)', async () => {
      const p1 = await createTestPurchase('draft');
      const p2 = await createTestPurchase('draft');
      const p3 = await createTestPurchase('draft');

      const resOwner = await request(app)
        .post(`/api/v1/shops/${shopId}/purchases/${p1._id}/attachments`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .attach('file', validPdfBuffer, 'owner.pdf');
      expect(resOwner.status).toBe(201);

      const resAdmin = await request(app)
        .post(`/api/v1/shops/${shopId}/purchases/${p2._id}/attachments`)
        .set('Authorization', `Bearer ${adminToken}`)
        .attach('file', validPdfBuffer, 'admin.pdf');
      expect(resAdmin.status).toBe(201);

      const resMgr = await request(app)
        .post(`/api/v1/shops/${shopId}/purchases/${p3._id}/attachments`)
        .set('Authorization', `Bearer ${managerToken}`)
        .attach('file', validPdfBuffer, 'mgr.pdf');
      expect(resMgr.status).toBe(201);
    });

    it('7.2 should reject Cashier and Staff uploads with HTTP 403 Forbidden', async () => {
      const purchase = await createTestPurchase('draft');

      const resCashier = await request(app)
        .post(`/api/v1/shops/${shopId}/purchases/${purchase._id}/attachments`)
        .set('Authorization', `Bearer ${cashierToken}`)
        .attach('file', validPdfBuffer, 'cashier.pdf');
      expect(resCashier.status).toBe(403);

      const resStaff = await request(app)
        .post(`/api/v1/shops/${shopId}/purchases/${purchase._id}/attachments`)
        .set('Authorization', `Bearer ${staffToken}`)
        .attach('file', validPdfBuffer, 'staff.pdf');
      expect(resStaff.status).toBe(403);
    });

    it('7.3 should reject Cashier and Staff list/download/delete requests with HTTP 403 Forbidden', async () => {
      const purchase = await createTestPurchase('draft');
      const attId = new mongoose.Types.ObjectId();
      purchase.attachments.push({
        _id: attId,
        key: 'dummy',
        originalName: 'dummy.pdf',
        contentType: 'application/pdf',
        sizeBytes: 100,
        category: 'bill',
        status: 'active',
        uploadedBy: new mongoose.Types.ObjectId(ownerUserId),
        uploadedAt: new Date(),
      } as any);
      await purchase.save();

      // Cashier
      const resListCashier = await request(app)
        .get(`/api/v1/shops/${shopId}/purchases/${purchase._id}/attachments`)
        .set('Authorization', `Bearer ${cashierToken}`);
      expect(resListCashier.status).toBe(403);

      const resDownCashier = await request(app)
        .get(`/api/v1/shops/${shopId}/purchases/${purchase._id}/attachments/${attId}/download`)
        .set('Authorization', `Bearer ${cashierToken}`);
      expect(resDownCashier.status).toBe(403);

      const resDelCashier = await request(app)
        .delete(`/api/v1/shops/${shopId}/purchases/${purchase._id}/attachments/${attId}`)
        .set('Authorization', `Bearer ${cashierToken}`);
      expect(resDelCashier.status).toBe(403);

      // Staff
      const resListStaff = await request(app)
        .get(`/api/v1/shops/${shopId}/purchases/${purchase._id}/attachments`)
        .set('Authorization', `Bearer ${staffToken}`);
      expect(resListStaff.status).toBe(403);

      const resDownStaff = await request(app)
        .get(`/api/v1/shops/${shopId}/purchases/${purchase._id}/attachments/${attId}/download`)
        .set('Authorization', `Bearer ${staffToken}`);
      expect(resDownStaff.status).toBe(403);

      const resDelStaff = await request(app)
        .delete(`/api/v1/shops/${shopId}/purchases/${purchase._id}/attachments/${attId}`)
        .set('Authorization', `Bearer ${staffToken}`);
      expect(resDelStaff.status).toBe(403);
    });

    it('7.4 should reject unauthenticated requests with HTTP 401 Unauthorized', async () => {
      const purchase = await createTestPurchase('draft');

      const res = await request(app)
        .get(`/api/v1/shops/${shopId}/purchases/${purchase._id}/attachments`);

      expect(res.status).toBe(401);
    });
  });

  // =========================================================================
  // SECTION 8: Financial & Inventory Zero-Impact Verification
  // =========================================================================
  describe('8. Zero-Impact Verification on Financials & Inventory', () => {
    it('8.1 should verify that uploading and deleting attachments leaves financial totals and stock unchanged', async () => {
      const inventoryBefore = await Inventory.findOne({
        shopId,
        productId: testProductId,
      });
      const initialStock = inventoryBefore!.quantityOnHand;

      const purchase = await createTestPurchase('confirmed');
      const initialGrandTotal = purchase.grandTotalPaise;
      const initialSubtotal = purchase.subtotalPaise;
      const initialDiscount = purchase.totalDiscountPaise;
      const initialTax = purchase.totalTaxPaise;
      const initialStatus = purchase.status;

      // 1. Upload attachment
      const uploadRes = await request(app)
        .post(`/api/v1/shops/${shopId}/purchases/${purchase._id}/attachments`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .attach('file', validPdfBuffer, 'audit_check.pdf');

      expect(uploadRes.status).toBe(201);
      const attId = uploadRes.body.data.id;

      // Verify purchase financials after upload
      const pAfterUpload = await Purchase.findById(purchase._id);
      expect(pAfterUpload?.grandTotalPaise).toBe(initialGrandTotal);
      expect(pAfterUpload?.subtotalPaise).toBe(initialSubtotal);
      expect(pAfterUpload?.totalDiscountPaise).toBe(initialDiscount);
      expect(pAfterUpload?.totalTaxPaise).toBe(initialTax);
      expect(pAfterUpload?.status).toBe(initialStatus);

      // Verify inventory stock unchanged
      const invAfterUpload = await Inventory.findOne({ shopId, productId: testProductId });
      expect(invAfterUpload!.quantityOnHand).toBe(initialStock);

      // 2. Delete attachment
      const delRes = await request(app)
        .delete(`/api/v1/shops/${shopId}/purchases/${purchase._id}/attachments/${attId}`)
        .set('Authorization', `Bearer ${ownerToken}`);

      expect(delRes.status).toBe(200);

      // Verify purchase financials after delete
      const pAfterDelete = await Purchase.findById(purchase._id);
      expect(pAfterDelete?.grandTotalPaise).toBe(initialGrandTotal);
      expect(pAfterDelete?.subtotalPaise).toBe(initialSubtotal);
      expect(pAfterDelete?.totalDiscountPaise).toBe(initialDiscount);
      expect(pAfterDelete?.totalTaxPaise).toBe(initialTax);
      expect(pAfterDelete?.status).toBe(initialStatus);

      // Verify inventory stock still unchanged
      const invAfterDelete = await Inventory.findOne({ shopId, productId: testProductId });
      expect(invAfterDelete!.quantityOnHand).toBe(initialStock);
    });
  });
});
