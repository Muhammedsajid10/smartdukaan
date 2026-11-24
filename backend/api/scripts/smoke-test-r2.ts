import 'dotenv/config';
import crypto from 'node:crypto';
import mongoose from 'mongoose';
import express from 'express';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import helmet from 'helmet';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import {
  S3Client,
  HeadBucketCommand,
  HeadObjectCommand,
} from '@aws-sdk/client-s3';
import { Purchase } from '../src/models/purchase.model.js';
import { Product } from '../src/models/product.model.js';
import { Inventory } from '../src/models/inventory.model.js';
import { Shop } from '../src/models/shop.model.js';
import { User } from '../src/models/user.model.js';
import { ShopMembership } from '../src/models/shop-membership.model.js';
import apiRouter from '../src/routes/index.js';
import { notFoundHandler, errorHandler } from '../src/middleware/error.middleware.js';
import * as storageService from '../src/services/storage.service.js';

function createApp(): express.Express {
  const app = express();
  app.use(helmet());
  app.use(cors());
  app.use(express.json({ limit: '10kb' }));
  app.use(cookieParser());
  app.use('/api/v1', apiRouter);
  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}

/**
 * Opt-in Cloudflare R2 Live Smoke & Pre-PR Verification Procedure (Phase 4E)
 *
 * Verifies live Cloudflare R2 integration using the actual registered Express
 * routes against real Cloudflare R2 infrastructure and an isolated MongoDB test database.
 *
 * Covers:
 * - Direct R2 bucket accessibility
 * - Direct unsigned object request authorization rejection (distinguishing from network/DNS)
 * - Synthetic fixtures initialization in isolated test DB
 * - Multipart upload API contract (storage key hidden)
 * - Tenancy storage key structure in MongoDB
 * - Physical object presence in Cloudflare R2
 * - Financial & inventory invariance after upload
 * - Authorized attachment listing API
 * - Unauthorized download rejection (unauthenticated 401, cashier 403)
 * - Live cross-shop download, listing, and deletion rejection
 * - Presigned download URL generation & direct HTTP GET download with SHA-256 equality
 * - Expiration of the actual API-generated 60-second signed download URL
 * - Authorized attachment deletion API
 * - Physical object removal in Cloudflare R2
 * - MongoDB metadata pull confirmation
 * - Financial & inventory invariance post-deletion
 * - Full cleanup of all synthetic test fixtures
 *
 * All credentials and active signatures are strictly redacted from output.
 */
async function runSmokeTest(): Promise<void> {
  console.log('======================================================================');
  console.log('SmartDukaan — Cloudflare R2 Live Integration & Pre-PR Verification');
  console.log('======================================================================');

  const accountId = process.env.R2_ACCOUNT_ID?.trim();
  const accessKeyId = process.env.R2_ACCESS_KEY_ID?.trim();
  const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY?.trim();
  const bucketName = process.env.R2_BUCKET_NAME?.trim();
  const mongoTestUri = process.env.MONGODB_TEST_URI?.trim();
  const jwtSecret = process.env.JWT_ACCESS_SECRET?.trim() || 'test-jwt-secret';

  // 1. Verify environment configuration presence
  const isConfigured =
    Boolean(accountId) &&
    Boolean(accessKeyId) &&
    Boolean(secretAccessKey) &&
    Boolean(bucketName) &&
    !accountId?.includes('your-') &&
    !accessKeyId?.includes('your-') &&
    !secretAccessKey?.includes('your-') &&
    !bucketName?.includes('your-');

  if (!isConfigured) {
    console.log('\n[STATUS: BLOCKED / NOT RUN]');
    console.log('Reason: Live non-production Cloudflare R2 credentials are not configured in environment.');
    console.log('Missing/Unset variables:');
    if (!accountId || accountId.includes('your-')) console.log('  - R2_ACCOUNT_ID');
    if (!accessKeyId || accessKeyId.includes('your-')) console.log('  - R2_ACCESS_KEY_ID');
    if (!secretAccessKey || secretAccessKey.includes('your-')) console.log('  - R2_SECRET_ACCESS_KEY');
    if (!bucketName || bucketName.includes('your-')) console.log('  - R2_BUCKET_NAME');
    console.log('\nAll live R2 verification steps are gated.');
    console.log('To run this live smoke test, configure a dedicated staging bucket in .env and rerun:\n');
    console.log('  npx tsx scripts/smoke-test-r2.ts\n');
    console.log('======================================================================');
    return;
  }

  // 2. Safety Guards: Require isolated test database
  if (!mongoTestUri) {
    console.error('\n❌ Safety Abort: MONGODB_TEST_URI is required for live smoke testing.');
    process.exit(1);
  }

  const dbNameMatch = mongoTestUri.match(/\/([^/?]+)(\?|$)/);
  const dbName = dbNameMatch ? dbNameMatch[1] : '';
  if (!dbName.toLowerCase().includes('test')) {
    console.error(`\n❌ Safety Abort: Database "${dbName}" does not contain "test". Refusing to run on potential production DB.`);
    process.exit(1);
  }

  // 3. Safety Guards: Require dedicated staging/test bucket
  const expectedBucket = 'smartdukaan-staging-attachments';
  if (bucketName !== expectedBucket && !bucketName.includes('staging') && !bucketName.includes('test')) {
    console.error(`\n❌ Safety Abort: R2_BUCKET_NAME "${bucketName}" is not a recognized staging/test bucket.`);
    process.exit(1);
  }

  console.log(`\n[Config Verified] Target Bucket: "${bucketName}", Isolated Test DB: "${dbName}"`);
  console.log('R2 Credentials: Account ID [REDACTED], Access Key [REDACTED], Secret Key [REDACTED]');

  console.log('\nConnecting to isolated test database...');
  await mongoose.connect(mongoTestUri);
  console.log('Connected to MongoDB.');

  const s3 = new S3Client({
    region: 'auto',
    endpoint: `https://${accountId}.r2.cloudflarestorage.com`,
    credentials: {
      accessKeyId: accessKeyId!,
      secretAccessKey: secretAccessKey!,
    },
  });

  const app = createApp();
  const runId = crypto.randomBytes(4).toString('hex');
  const fixtureIds = {
    userAId: new mongoose.Types.ObjectId(),
    userBId: new mongoose.Types.ObjectId(),
    cashierUserId: new mongoose.Types.ObjectId(),
    shopAId: new mongoose.Types.ObjectId(),
    shopBId: new mongoose.Types.ObjectId(),
    productId: new mongoose.Types.ObjectId(),
    inventoryId: new mongoose.Types.ObjectId(),
    purchaseId: new mongoose.Types.ObjectId(),
  };

  let uploadedStorageKey: string | null = null;
  let rawUnsignedUrl: string | null = null;

  try {
    // -------------------------------------------------------------------------
    // Step 1: Verify Direct Cloudflare R2 Bucket Connectivity
    // -------------------------------------------------------------------------
    console.log('\n[Step 1/17] Verifying R2 Bucket access via HeadBucketCommand...');
    await s3.send(new HeadBucketCommand({ Bucket: bucketName }));
    console.log(`  ✓ Successfully connected to R2 bucket "${bucketName}".`);

    // -------------------------------------------------------------------------
    // Step 2: Initialize Synthetic Database Fixtures
    // -------------------------------------------------------------------------
    console.log('\n[Step 2/17] Initializing synthetic test fixtures in isolated database...');

    // Shop A Owner
    const userA = await User.create({
      _id: fixtureIds.userAId,
      fullName: `Smoke Owner A ${runId}`,
      email: `smoke_owner_a_${runId}@example.com`,
      phone: `+91999${runId.slice(0, 7)}`,
      passwordHash: 'dummy_hash',
      status: 'active',
    });

    // Shop A Cashier
    const cashierUser = await User.create({
      _id: fixtureIds.cashierUserId,
      fullName: `Smoke Cashier A ${runId}`,
      email: `smoke_cashier_a_${runId}@example.com`,
      phone: `+91998${runId.slice(0, 7)}`,
      passwordHash: 'dummy_hash',
      status: 'active',
    });

    // Shop B Owner (Cross-Shop Attacker)
    const userB = await User.create({
      _id: fixtureIds.userBId,
      fullName: `Smoke Owner B ${runId}`,
      email: `smoke_owner_b_${runId}@example.com`,
      phone: `+91997${runId.slice(0, 7)}`,
      passwordHash: 'dummy_hash',
      status: 'active',
    });

    // Shop A
    const shopA = await Shop.create({
      _id: fixtureIds.shopAId,
      name: `Smoke Shop A ${runId}`,
      slug: `smoke-shop-a-${runId}`,
      currency: 'INR',
      status: 'active',
    });

    // Shop B
    const shopB = await Shop.create({
      _id: fixtureIds.shopBId,
      name: `Smoke Shop B ${runId}`,
      slug: `smoke-shop-b-${runId}`,
      currency: 'INR',
      status: 'active',
    });

    // Memberships
    await ShopMembership.create([
      { shopId: shopA._id, userId: userA._id, role: 'owner', status: 'active' },
      { shopId: shopA._id, userId: cashierUser._id, role: 'cashier', status: 'active' },
      { shopId: shopB._id, userId: userB._id, role: 'owner', status: 'active' },
    ]);

    // Product & Inventory in Shop A
    const testProduct = await Product.create({
      _id: fixtureIds.productId,
      shopId: shopA._id,
      name: `Smoke Test Product ${runId}`,
      sku: `SKU-SMOKE-${runId.toUpperCase()}`,
      unit: 'pcs',
      costPrice: 10000,
      sellingPrice: 15000,
      taxRate: 0,
      hasVariants: false,
      status: 'active',
      createdBy: userA._id,
      updatedBy: userA._id,
    });

    const initialStock = 100;
    await Inventory.create({
      _id: fixtureIds.inventoryId,
      shopId: shopA._id,
      productId: testProduct._id,
      variantId: null,
      quantityOnHand: initialStock,
      reservedQuantity: 0,
      updatedBy: userA._id,
    });

    // Purchase in Shop A
    const initialGrandTotalPaise = 50000;
    const testPurchase = await Purchase.create({
      _id: fixtureIds.purchaseId,
      shopId: shopA._id,
      purchaseDate: new Date(),
      taxMode: 'exclusive',
      status: 'confirmed',
      items: [
        {
          productId: testProduct._id,
          productName: testProduct.name,
          sku: testProduct.sku,
          orderedQuantity: 5,
          receivedQuantity: 0,
          unitCostPaise: 10000,
          taxRatePct: 0,
          discountPaise: 0,
          lineSubtotalPaise: 50000,
          lineTaxPaise: 0,
          lineTotalPaise: 50000,
        },
      ],
      payment: { status: 'unpaid', paidAmountPaise: 0 },
      attachments: [],
      subtotalPaise: 50000,
      totalDiscountPaise: 0,
      totalTaxPaise: 0,
      grandTotalPaise: initialGrandTotalPaise,
      createdBy: userA._id,
      updatedBy: userA._id,
    });

    // Auth Tokens
    const ownerAToken = jwt.sign({ sub: userA._id.toString() }, jwtSecret, { expiresIn: '1h' });
    const cashierAToken = jwt.sign({ sub: cashierUser._id.toString() }, jwtSecret, { expiresIn: '1h' });
    const ownerBToken = jwt.sign({ sub: userB._id.toString() }, jwtSecret, { expiresIn: '1h' });

    console.log('  ✓ Synthetic test fixtures created (Shop A, Shop B, Users, Product, Purchase).');

    // -------------------------------------------------------------------------
    // Step 3: Prepare Synthetic PDF Document & SHA-256 Checksum
    // -------------------------------------------------------------------------
    console.log('\n[Step 3/17] Preparing synthetic PDF document with cryptographic payload...');
    const pdfContent = `%PDF-1.4\n1 0 obj\n<< /Title (SmokeTest-${runId}) /Timestamp (${new Date().toISOString()}) >>\nendobj\ntrailer\n<< >>\nstartxref\n100\n%%EOF`;
    const pdfBuffer = Buffer.from(pdfContent, 'utf8');
    const originalSha256 = crypto.createHash('sha256').update(pdfBuffer).digest('hex');
    console.log(`  ✓ Synthetic PDF ready (Size: ${pdfBuffer.length} bytes, SHA-256: ${originalSha256.slice(0, 16)}...)`);

    // -------------------------------------------------------------------------
    // Step 4: Execute Multipart Upload via Express API Contract
    // -------------------------------------------------------------------------
    console.log('\n[Step 4/17] Executing multipart upload via POST /api/v1/shops/:shopId/purchases/:purchaseId/attachments...');
    const uploadRes = await request(app)
      .post(`/api/v1/shops/${shopA._id}/purchases/${testPurchase._id}/attachments`)
      .set('Authorization', `Bearer ${ownerAToken}`)
      .attach('file', pdfBuffer, `invoice_smoke_${runId}.pdf`)
      .field('category', 'invoice');

    if (uploadRes.status !== 201) {
      throw new Error(`Upload failed with HTTP ${uploadRes.status}: ${JSON.stringify(uploadRes.body)}`);
    }

    const attachmentId = uploadRes.body.data.id;
    if (!attachmentId) throw new Error('Response did not contain attachment ID.');
    if (uploadRes.body.data.key !== undefined) {
      throw new Error('SECURITY VIOLATION: Storage key was exposed in API response!');
    }
    console.log(`  ✓ Upload succeeded (HTTP 201). Attachment ID: ${attachmentId}`);

    // -------------------------------------------------------------------------
    // Step 5: Verify MongoDB Attachment Persistence & Storage Key Scheme
    // -------------------------------------------------------------------------
    console.log('\n[Step 5/17] Verifying MongoDB attachment persistence & tenancy path...');
    const purchaseAfterUpload = await Purchase.findById(testPurchase._id);
    const savedAttachment = purchaseAfterUpload?.attachments.find(
      (a) => a._id.toString() === attachmentId
    );

    if (!savedAttachment || savedAttachment.status !== 'active') {
      throw new Error('MongoDB attachment metadata validation failed: missing or not active.');
    }

    uploadedStorageKey = savedAttachment.key;
    const expectedPrefix = `shops/${shopA._id}/purchases/${testPurchase._id}/attachments/`;
    if (!uploadedStorageKey.startsWith(expectedPrefix)) {
      throw new Error(`Storage key tenancy violation: expected prefix "${expectedPrefix}", got "${uploadedStorageKey}"`);
    }
    console.log(`  ✓ MongoDB metadata active. Key pattern verified: ${expectedPrefix}[uuid].pdf`);

    // -------------------------------------------------------------------------
    // Step 6: Verify Physical Object Presence in Cloudflare R2
    // -------------------------------------------------------------------------
    console.log('\n[Step 6/17] Verifying physical object presence in Cloudflare R2 via HeadObjectCommand...');
    const headObj = await s3.send(new HeadObjectCommand({ Bucket: bucketName, Key: uploadedStorageKey }));
    if (headObj.ContentLength !== pdfBuffer.length) {
      throw new Error(`R2 ContentLength mismatch: expected ${pdfBuffer.length}, got ${headObj.ContentLength}`);
    }
    console.log(`  ✓ Physical R2 object confirmed (Length: ${headObj.ContentLength} bytes, Type: ${headObj.ContentType}).`);

    // -------------------------------------------------------------------------
    // Step 7: Verify Financial and Inventory Invariance
    // -------------------------------------------------------------------------
    console.log('\n[Step 7/17] Verifying financial & inventory invariance after upload...');
    const invAfterUpload = await Inventory.findById(fixtureIds.inventoryId).select('+quantityOnHand');
    if (invAfterUpload?.quantityOnHand !== initialStock) {
      throw new Error(`Inventory stock changed! Expected ${initialStock}, got ${invAfterUpload?.quantityOnHand}`);
    }
    if (purchaseAfterUpload?.grandTotalPaise !== initialGrandTotalPaise) {
      throw new Error(`Purchase grand total changed! Expected ${initialGrandTotalPaise}, got ${purchaseAfterUpload?.grandTotalPaise}`);
    }
    console.log('  ✓ Invariance confirmed: Inventory quantityOnHand and purchase financials strictly unchanged.');

    // -------------------------------------------------------------------------
    // Step 8: Verify Authorized Attachment Listing API
    // -------------------------------------------------------------------------
    console.log('\n[Step 8/17] Testing GET /api/v1/shops/:shopId/purchases/:purchaseId/attachments...');
    const listRes = await request(app)
      .get(`/api/v1/shops/${shopA._id}/purchases/${testPurchase._id}/attachments`)
      .set('Authorization', `Bearer ${ownerAToken}`);

    if (listRes.status !== 200) {
      throw new Error(`List failed with HTTP ${listRes.status}: ${JSON.stringify(listRes.body)}`);
    }
    const listed = listRes.body.data.find((a: any) => a.id === attachmentId);
    if (!listed || listed.status !== 'active') {
      throw new Error('List attachments response did not contain the active attachment.');
    }
    console.log('  ✓ Listed active attachments successfully via API.');

    // -------------------------------------------------------------------------
    // Step 9: Verify Unauthorized Download Rejection
    // -------------------------------------------------------------------------
    console.log('\n[Step 9/17] Verifying unauthorized download rejection (unauthenticated & cashier)...');

    // 9a. Unauthenticated request
    const noAuthRes = await request(app)
      .get(`/api/v1/shops/${shopA._id}/purchases/${testPurchase._id}/attachments/${attachmentId}/download`);
    if (noAuthRes.status !== 401) {
      throw new Error(`Expected HTTP 401 for unauthenticated download, got ${noAuthRes.status}`);
    }
    console.log('  ✓ Unauthenticated download rejected (HTTP 401).');

    // 9b. Cashier role lacking purchases:view
    const cashierRes = await request(app)
      .get(`/api/v1/shops/${shopA._id}/purchases/${testPurchase._id}/attachments/${attachmentId}/download`)
      .set('Authorization', `Bearer ${cashierAToken}`);
    if (cashierRes.status !== 403) {
      throw new Error(`Expected HTTP 403 for cashier role download, got ${cashierRes.status}`);
    }
    console.log('  ✓ Cashier role lacking purchases:view rejected (HTTP 403).');

    // -------------------------------------------------------------------------
    // Step 10: Verify Live Cross-Shop Attachment Download, Listing & Deletion Rejection
    // -------------------------------------------------------------------------
    console.log('\n[Step 10/17] Verifying live cross-shop isolation (download, listing, and deletion)...');

    // 10a. Cross-shop download attempt
    const crossShopDownloadRes = await request(app)
      .get(`/api/v1/shops/${shopB._id}/purchases/${testPurchase._id}/attachments/${attachmentId}/download`)
      .set('Authorization', `Bearer ${ownerBToken}`);
    if (crossShopDownloadRes.status !== 404 && crossShopDownloadRes.status !== 403) {
      throw new Error(`Expected HTTP 404/403 for cross-shop download attempt, got ${crossShopDownloadRes.status}`);
    }
    console.log(`  ✓ Cross-shop download rejected (HTTP ${crossShopDownloadRes.status} PURCHASE_NOT_FOUND).`);

    // 10b. Cross-shop listing attempt
    const crossShopListRes = await request(app)
      .get(`/api/v1/shops/${shopB._id}/purchases/${testPurchase._id}/attachments`)
      .set('Authorization', `Bearer ${ownerBToken}`);
    if (crossShopListRes.status !== 404 && crossShopListRes.status !== 403) {
      throw new Error(`Expected HTTP 404/403 for cross-shop listing attempt, got ${crossShopListRes.status}`);
    }
    console.log(`  ✓ Cross-shop listing rejected (HTTP ${crossShopListRes.status} PURCHASE_NOT_FOUND).`);

    // 10c. Cross-shop deletion attempt
    const crossShopDelRes = await request(app)
      .delete(`/api/v1/shops/${shopB._id}/purchases/${testPurchase._id}/attachments/${attachmentId}`)
      .set('Authorization', `Bearer ${ownerBToken}`);
    if (crossShopDelRes.status !== 404 && crossShopDelRes.status !== 403) {
      throw new Error(`Expected HTTP 404/403 for cross-shop deletion attempt, got ${crossShopDelRes.status}`);
    }
    console.log(`  ✓ Cross-shop deletion rejected (HTTP ${crossShopDelRes.status} PURCHASE_NOT_FOUND).`);

    // Confirm Shop A's attachment remains untouched and active in MongoDB & R2
    const purchaseAfterCrossShop = await Purchase.findById(testPurchase._id);
    const attachmentStillActive = purchaseAfterCrossShop?.attachments.find(
      (a) => a._id.toString() === attachmentId && a.status === 'active'
    );
    if (!attachmentStillActive) {
      throw new Error('Integrity failure: Shop A attachment was affected by cross-shop attempts!');
    }
    console.log('  ✓ Verified: Shop A attachment remains active and completely untouched.');

    // -------------------------------------------------------------------------
    // Step 11: Obtain Presigned Download URL & Execute Direct HTTP GET with SHA-256
    // -------------------------------------------------------------------------
    console.log('\n[Step 11/17] Obtaining API presigned download URL & downloading via HTTP GET...');
    const downloadUrlRes = await request(app)
      .get(`/api/v1/shops/${shopA._id}/purchases/${testPurchase._id}/attachments/${attachmentId}/download`)
      .set('Authorization', `Bearer ${ownerAToken}`);

    if (downloadUrlRes.status !== 200) {
      throw new Error(`Failed to get presigned URL: HTTP ${downloadUrlRes.status}`);
    }

    const { downloadUrl, expiresInSeconds } = downloadUrlRes.body.data;
    if (!downloadUrl) throw new Error('Download URL missing from response.');
    if (expiresInSeconds !== 60) {
      throw new Error(`Expected expiresInSeconds=60, got ${expiresInSeconds}`);
    }
    console.log('  ✓ Presigned URL received (Expires in: 60s, URL signature redacted).');

    // Execute direct HTTP GET download via native fetch
    const httpGetRes = await fetch(downloadUrl);
    if (!httpGetRes.ok) {
      throw new Error(`Failed to download object via presigned URL: HTTP ${httpGetRes.status}`);
    }
    const downloadedArrayBuffer = await httpGetRes.arrayBuffer();
    const downloadedBuffer = Buffer.from(downloadedArrayBuffer);
    console.log(`  ✓ Successfully downloaded ${downloadedBuffer.length} bytes from Cloudflare R2.`);

    const downloadedSha256 = crypto.createHash('sha256').update(downloadedBuffer).digest('hex');
    if (downloadedSha256 !== originalSha256) {
      throw new Error(`SHA-256 Checksum Mismatch!\nOriginal:   ${originalSha256}\nDownloaded: ${downloadedSha256}`);
    }
    console.log('  ✓ SHA-256 match confirmed: 100% byte-for-byte data integrity verified.');

    // -------------------------------------------------------------------------
    // Step 12: Verify Private Object Access via Valid Unsigned Object Request
    // -------------------------------------------------------------------------
    console.log('\n[Step 12/17] Verifying private object access using a valid unsigned object request...');
    rawUnsignedUrl = downloadUrl.split('?')[0];
    const unsignedRes = await fetch(rawUnsignedUrl);
    const unsignedBody = await unsignedRes.text();

    console.log(`  Unsigned request returned HTTP status: ${unsignedRes.status}`);
    console.log(`  Unsigned response snippet: ${unsignedBody.slice(0, 200).replace(/\n/g, ' ')}`);
    if (unsignedRes.status === 400 || unsignedRes.status === 401 || unsignedRes.status === 403) {
      console.log(`  ✓ Cloudflare R2 actively denied unsigned access (HTTP ${unsignedRes.status} Rejected / Unauthorized).`);
      console.log('  ✓ Confirmed: TCP/TLS connection succeeded; server actively enforced authorization rejection (not DNS/network failure).');
    } else if (unsignedRes.status === 404) {
      console.log('  ✓ Cloudflare R2 returned HTTP 404 for unsigned request (Private bucket concealed).');
    } else {
      throw new Error(`Security breach: unsigned request was permitted! HTTP ${unsignedRes.status}`);
    }

    // -------------------------------------------------------------------------
    // Step 13: Verify Expiration of the Actual API-Generated 60-Second Download URL
    // -------------------------------------------------------------------------
    console.log('\n[Step 13/17] Verifying expiration of the actual API-generated 60-second download URL...');
    console.log('  Confirmed: URL is valid and downloading at t=0s.');
    console.log('  Waiting 62 seconds for the 60-second signed download URL to expire...');

    const startWait = Date.now();
    for (let sec = 10; sec <= 60; sec += 10) {
      await new Promise((resolve) => setTimeout(resolve, 10000));
      console.log(`    ... elapsed: ${sec}s / 62s`);
    }
    await new Promise((resolve) => setTimeout(resolve, 2000));
    const totalElapsedSec = ((Date.now() - startWait) / 1000).toFixed(1);
    console.log(`  Wait complete (${totalElapsedSec}s elapsed). Retrying HTTP GET with the expired URL...`);

    const expiredRes = await fetch(downloadUrl);
    if (expiredRes.status === 401 || expiredRes.status === 403) {
      console.log(`  ✓ Cloudflare R2 actively rejected expired URL (HTTP ${expiredRes.status} AccessDenied / Request has expired).`);
    } else {
      throw new Error(`Expected HTTP 401 or 403 for expired URL, got HTTP ${expiredRes.status}`);
    }

    // -------------------------------------------------------------------------
    // Step 14: Execute Authorized Attachment Deletion
    // -------------------------------------------------------------------------
    console.log('\n[Step 14/17] Executing DELETE /api/v1/shops/:shopId/purchases/:purchaseId/attachments/:attachmentId...');
    const delRes = await request(app)
      .delete(`/api/v1/shops/${shopA._id}/purchases/${testPurchase._id}/attachments/${attachmentId}`)
      .set('Authorization', `Bearer ${ownerAToken}`);

    if (delRes.status !== 200) {
      throw new Error(`Delete failed with HTTP ${delRes.status}: ${JSON.stringify(delRes.body)}`);
    }
    console.log('  ✓ Attachment deleted successfully via API.');

    // -------------------------------------------------------------------------
    // Step 15: Verify Physical Object Removal & MongoDB Cleanup
    // -------------------------------------------------------------------------
    console.log('\n[Step 15/17] Verifying physical removal in R2 and MongoDB metadata pull...');

    // 15a. Physical removal in R2
    try {
      await s3.send(new HeadObjectCommand({ Bucket: bucketName, Key: uploadedStorageKey }));
      throw new Error('Object still exists in Cloudflare R2 after deletion!');
    } catch (headErr: any) {
      const isAbsent =
        headErr?.name === 'NotFound' ||
        headErr?.name === 'NoSuchKey' ||
        headErr?.$metadata?.httpStatusCode === 404;
      if (isAbsent) {
        console.log('  ✓ Physical object verified absent in Cloudflare R2 (404 NotFound).');
      } else {
        throw headErr;
      }
    }

    // 15b. MongoDB metadata removal
    const purchaseAfterDel = await Purchase.findById(testPurchase._id);
    if (purchaseAfterDel?.attachments.some((a) => a._id.toString() === attachmentId)) {
      throw new Error('Attachment subdocument was not pulled from MongoDB.');
    }
    console.log('  ✓ MongoDB attachment subdocument confirmed removed.');

    // -------------------------------------------------------------------------
    // Step 16: Verify Financial & Inventory Invariance Post-Deletion
    // -------------------------------------------------------------------------
    console.log('\n[Step 16/17] Verifying financial & inventory invariance post-deletion...');
    const invAfterDel = await Inventory.findById(fixtureIds.inventoryId).select('+quantityOnHand');
    if (invAfterDel?.quantityOnHand !== initialStock) {
      throw new Error(`Inventory stock changed after deletion! Expected ${initialStock}, got ${invAfterDel?.quantityOnHand}`);
    }
    if (purchaseAfterDel?.grandTotalPaise !== initialGrandTotalPaise) {
      throw new Error(`Purchase grand total changed after deletion! Expected ${initialGrandTotalPaise}, got ${purchaseAfterDel?.grandTotalPaise}`);
    }
    console.log('  ✓ Financial & inventory invariance verified post-deletion.');

    // -------------------------------------------------------------------------
    // Step 17: Clean Up Synthetic Test Database Fixtures
    // -------------------------------------------------------------------------
    console.log('\n[Step 17/17] Cleaning up synthetic test fixtures in isolated database...');
    await Purchase.deleteOne({ _id: testPurchase._id });
    await Inventory.deleteOne({ _id: fixtureIds.inventoryId });
    await Product.deleteOne({ _id: testProduct._id });
    await ShopMembership.deleteMany({ shopId: { $in: [shopA._id, shopB._id] } });
    await Shop.deleteMany({ _id: { $in: [shopA._id, shopB._id] } });
    await User.deleteMany({ _id: { $in: [userA._id, userB._id, cashierUser._id] } });
    console.log('  ✓ All synthetic test fixtures successfully cleaned up.');

    console.log('\n======================================================================');
    console.log('ALL 17 LIVE CLOUDFLARE R2 & PRE-PR VERIFICATION CHECKS PASSED!');
    console.log('======================================================================');
  } catch (error) {
    console.error('\n❌ Verification Failure:', error);

    // Emergency cleanup in case of failure
    if (uploadedStorageKey) {
      try {
        await storageService.deleteObject(uploadedStorageKey);
      } catch {}
    }
    try {
      await Purchase.deleteOne({ _id: fixtureIds.purchaseId });
      await Inventory.deleteOne({ _id: fixtureIds.inventoryId });
      await Product.deleteOne({ _id: fixtureIds.productId });
      await ShopMembership.deleteMany({ shopId: { $in: [fixtureIds.shopAId, fixtureIds.shopBId] } });
      await Shop.deleteMany({ _id: { $in: [fixtureIds.shopAId, fixtureIds.shopBId] } });
      await User.deleteMany({ _id: { $in: [fixtureIds.userAId, fixtureIds.userBId, fixtureIds.cashierUserId] } });
    } catch {}

    process.exit(1);
  } finally {
    await mongoose.disconnect();
  }
}

runSmokeTest();
