import { describe, it, expect } from 'vitest';
import express from 'express';
import request from 'supertest';
import { openApiSpec } from '../docs/openapi.js';
import supplierRoutes from '../routes/supplier.routes.js';
import purchaseRoutes from '../routes/purchase.routes.js';

describe('OpenAPI Specification Verification (Phase 4E)', () => {
  it('1. should be a valid OpenAPI 3.0.3 specification with required metadata', () => {
    expect(openApiSpec.openapi).toBe('3.0.3');
    expect(openApiSpec.info).toBeDefined();
    expect(openApiSpec.info.title).toBe('SmartDukaan API');
    expect(openApiSpec.info.version).toBe('1.0.0');
    expect(openApiSpec.info.description).toContain('Phase 4: Purchase Management');
    expect(openApiSpec.info.description).toContain('Phase 4A: Supplier Management');
    expect(openApiSpec.info.description).toContain('Phase 4B: Purchase Lifecycle');
    expect(openApiSpec.info.description).toContain('Phase 4C: Two-Phase Stock Receiving');
    expect(openApiSpec.info.description).toContain('Phase 4D: Secure Cloudflare R2');
  });

  it('2. should contain all required Phase 4 documentation tags', () => {
    const tagNames = openApiSpec.tags.map((t: any) => t.name);
    expect(tagNames).toContain('Supplier Management');
    expect(tagNames).toContain('Purchase Management');
  });

  describe('3. Phase 4A: Supplier Management Endpoints', () => {
    const suppliersCollection = openApiSpec.paths['/shops/{shopId}/suppliers'];
    const supplierItem = openApiSpec.paths['/shops/{shopId}/suppliers/{supplierId}'];

    it('3.1 should document GET /shops/{shopId}/suppliers (List Suppliers)', () => {
      expect(suppliersCollection).toBeDefined();
      expect(suppliersCollection.get).toBeDefined();
      expect(suppliersCollection.get.tags).toContain('Supplier Management');
      expect(suppliersCollection.get.security).toEqual([{ BearerAuth: [] }]);
      expect(suppliersCollection.get.responses['200']).toBeDefined();
      expect(suppliersCollection.get.responses['401']).toBeDefined();
      expect(suppliersCollection.get.responses['403']).toBeDefined();
    });

    it('3.2 should document POST /shops/{shopId}/suppliers (Create Supplier)', () => {
      expect(suppliersCollection.post).toBeDefined();
      expect(suppliersCollection.post.tags).toContain('Supplier Management');
      expect(suppliersCollection.post.security).toEqual([{ BearerAuth: [] }]);
      expect(suppliersCollection.post.requestBody).toBeDefined();
      expect(suppliersCollection.post.responses['201']).toBeDefined();
      expect(suppliersCollection.post.responses['400']).toBeDefined();
    });

    it('3.3 should document GET /shops/{shopId}/suppliers/{supplierId} (Get Supplier)', () => {
      expect(supplierItem).toBeDefined();
      expect(supplierItem.get).toBeDefined();
      expect(supplierItem.get.tags).toContain('Supplier Management');
      expect(supplierItem.get.responses['200']).toBeDefined();
      expect(supplierItem.get.responses['404']).toBeDefined();
    });

    it('3.4 should document PATCH /shops/{shopId}/suppliers/{supplierId} (Update Supplier)', () => {
      expect(supplierItem.patch).toBeDefined();
      expect(supplierItem.patch.tags).toContain('Supplier Management');
      expect(supplierItem.patch.requestBody).toBeDefined();
      expect(supplierItem.patch.responses['200']).toBeDefined();
      expect(supplierItem.patch.responses['404']).toBeDefined();
    });

    it('3.5 should document DELETE /shops/{shopId}/suppliers/{supplierId} (Deactivate Supplier)', () => {
      expect(supplierItem.delete).toBeDefined();
      expect(supplierItem.delete.tags).toContain('Supplier Management');
      expect(supplierItem.delete.responses['200']).toBeDefined();
      expect(supplierItem.delete.responses['404']).toBeDefined();
    });
  });

  describe('4. Phase 4B: Purchase Lifecycle & Payments Endpoints', () => {
    const purchasesCollection = openApiSpec.paths['/shops/{shopId}/purchases'];
    const purchaseItem = openApiSpec.paths['/shops/{shopId}/purchases/{purchaseId}'];
    const confirmPath = openApiSpec.paths['/shops/{shopId}/purchases/{purchaseId}/confirm'];
    const cancelPath = openApiSpec.paths['/shops/{shopId}/purchases/{purchaseId}/cancel'];
    const payPath = openApiSpec.paths['/shops/{shopId}/purchases/{purchaseId}/pay'];

    it('4.1 should document GET /shops/{shopId}/purchases (List Purchases)', () => {
      expect(purchasesCollection).toBeDefined();
      expect(purchasesCollection.get).toBeDefined();
      expect(purchasesCollection.get.tags).toContain('Purchase Management');
      expect(purchasesCollection.get.responses['200']).toBeDefined();
    });

    it('4.2 should document POST /shops/{shopId}/purchases (Create Purchase Draft)', () => {
      expect(purchasesCollection.post).toBeDefined();
      expect(purchasesCollection.post.tags).toContain('Purchase Management');
      expect(purchasesCollection.post.requestBody).toBeDefined();
      expect(purchasesCollection.post.responses['201']).toBeDefined();
      expect(purchasesCollection.post.responses['422']).toBeDefined();
    });

    it('4.3 should document GET /shops/{shopId}/purchases/{purchaseId} (Get Purchase)', () => {
      expect(purchaseItem).toBeDefined();
      expect(purchaseItem.get).toBeDefined();
      expect(purchaseItem.get.tags).toContain('Purchase Management');
      expect(purchaseItem.get.responses['200']).toBeDefined();
      expect(purchaseItem.get.responses['404']).toBeDefined();
    });

    it('4.4 should document PATCH /shops/{shopId}/purchases/{purchaseId} (Update Purchase Draft)', () => {
      expect(purchaseItem.patch).toBeDefined();
      expect(purchaseItem.patch.tags).toContain('Purchase Management');
      expect(purchaseItem.patch.requestBody).toBeDefined();
      expect(purchaseItem.patch.responses['200']).toBeDefined();
      expect(purchaseItem.patch.responses['409']).toBeDefined();
    });

    it('4.5 should document POST /shops/{shopId}/purchases/{purchaseId}/confirm (Confirm Draft)', () => {
      expect(confirmPath).toBeDefined();
      expect(confirmPath.post).toBeDefined();
      expect(confirmPath.post.tags).toContain('Purchase Management');
      expect(confirmPath.post.responses['200']).toBeDefined();
      expect(confirmPath.post.responses['409']).toBeDefined();
    });

    it('4.6 should document POST /shops/{shopId}/purchases/{purchaseId}/cancel (Cancel Purchase)', () => {
      expect(cancelPath).toBeDefined();
      expect(cancelPath.post).toBeDefined();
      expect(cancelPath.post.tags).toContain('Purchase Management');
      expect(cancelPath.post.responses['200']).toBeDefined();
      expect(cancelPath.post.responses['409']).toBeDefined();
    });

    it('4.7 should document POST /shops/{shopId}/purchases/{purchaseId}/pay (Record Payment)', () => {
      expect(payPath).toBeDefined();
      expect(payPath.post).toBeDefined();
      expect(payPath.post.tags).toContain('Purchase Management');
      expect(payPath.post.requestBody).toBeDefined();
      expect(payPath.post.responses['200']).toBeDefined();
      expect(payPath.post.responses['400']).toBeDefined();
      expect(payPath.post.responses['409']).toBeDefined();
    });
  });

  describe('5. Phase 4C: Stock Receiving & Receipts Endpoints', () => {
    const receivePath = openApiSpec.paths['/shops/{shopId}/purchases/{purchaseId}/receive'];
    const receiptsPath = openApiSpec.paths['/shops/{shopId}/purchases/{purchaseId}/receipts'];

    it('5.1 should document POST /shops/{shopId}/purchases/{purchaseId}/receive (Receive Stock)', () => {
      expect(receivePath).toBeDefined();
      expect(receivePath.post).toBeDefined();
      expect(receivePath.post.tags).toContain('Purchase Management');
      expect(receivePath.post.requestBody).toBeDefined();
      expect(receivePath.post.responses['201']).toBeDefined();
      expect(receivePath.post.responses['400']).toBeDefined();
      expect(receivePath.post.responses['409']).toBeDefined();
    });

    it('5.2 should document GET /shops/{shopId}/purchases/{purchaseId}/receipts (List Receipts)', () => {
      expect(receiptsPath).toBeDefined();
      expect(receiptsPath.get).toBeDefined();
      expect(receiptsPath.get.tags).toContain('Purchase Management');
      expect(receiptsPath.get.responses['200']).toBeDefined();
      expect(receiptsPath.get.responses['404']).toBeDefined();
    });
  });

  describe('6. Phase 4D: Private R2 Document Attachments Endpoints', () => {
    const attachmentsPath = openApiSpec.paths['/shops/{shopId}/purchases/{purchaseId}/attachments'];
    const downloadPath = openApiSpec.paths['/shops/{shopId}/purchases/{purchaseId}/attachments/{attachmentId}/download'];
    const deletePath = openApiSpec.paths['/shops/{shopId}/purchases/{purchaseId}/attachments/{attachmentId}'];

    it('6.1 should document POST /attachments (Upload Attachment via multipart/form-data)', () => {
      expect(attachmentsPath).toBeDefined();
      expect(attachmentsPath.post).toBeDefined();
      expect(attachmentsPath.post.tags).toContain('Purchase Management');
      expect(attachmentsPath.post.requestBody.content['multipart/form-data']).toBeDefined();
      expect(attachmentsPath.post.responses['201']).toBeDefined();
      expect(attachmentsPath.post.responses['400']).toBeDefined();
      expect(attachmentsPath.post.responses['409']).toBeDefined();
      expect(attachmentsPath.post.responses['500']).toBeDefined();
    });

    it('6.2 should document GET /attachments (List Attachments)', () => {
      expect(attachmentsPath.get).toBeDefined();
      expect(attachmentsPath.get.tags).toContain('Purchase Management');
      expect(attachmentsPath.get.responses['200']).toBeDefined();
      expect(attachmentsPath.get.responses['404']).toBeDefined();
    });

    it('6.3 should document GET /attachments/{attachmentId}/download (Presigned URL)', () => {
      expect(downloadPath).toBeDefined();
      expect(downloadPath.get).toBeDefined();
      expect(downloadPath.get.tags).toContain('Purchase Management');
      expect(downloadPath.get.responses['200']).toBeDefined();
      expect(downloadPath.get.responses['404']).toBeDefined();
    });

    it('6.4 should document DELETE /attachments/{attachmentId} (Recoverable Deletion)', () => {
      expect(deletePath).toBeDefined();
      expect(deletePath.delete).toBeDefined();
      expect(deletePath.delete.tags).toContain('Purchase Management');
      expect(deletePath.delete.responses['200']).toBeDefined();
      expect(deletePath.delete.responses['404']).toBeDefined();
      expect(deletePath.delete.responses['500']).toBeDefined();
    });
  });

  describe('7. Schema and Reference Integrity Verification', () => {
    it('7.1 should verify that all required Phase 4 schemas exist in components.schemas', () => {
      const schemas = openApiSpec.components.schemas;
      const requiredSchemas = [
        'SupplierInput',
        'UpdateSupplierInput',
        'SupplierResponse',
        'SupplierListResponse',
        'PurchaseItemInput',
        'CreatePurchaseInput',
        'UpdatePurchaseInput',
        'PurchaseItemResponse',
        'PurchasePaymentResponse',
        'AttachmentItemResponse',
        'PurchaseResponse',
        'PurchaseListResponse',
        'PayPurchaseInput',
        'ReceivePurchaseItemInput',
        'ReceivePurchaseInput',
        'ReceiptItemResponse',
        'ReceiptResponse',
        'ReceiptListResponse',
        'AttachmentUploadResponse',
        'AttachmentListResponse',
        'AttachmentDownloadResponse',
        'AttachmentDeleteResponse',
      ];

      for (const name of requiredSchemas) {
        expect(schemas[name], `Schema ${name} should exist`).toBeDefined();
      }
    });

    it('7.2 should verify that all $ref pointers in openApiSpec resolve to valid targets', () => {
      const allRefs: string[] = [];

      function extractRefs(obj: any) {
        if (!obj || typeof obj !== 'object') return;
        if (typeof obj['$ref'] === 'string') {
          allRefs.push(obj['$ref']);
        }
        for (const key of Object.keys(obj)) {
          extractRefs(obj[key]);
        }
      }

      extractRefs(openApiSpec);
      expect(allRefs.length).toBeGreaterThan(0);

      for (const ref of allRefs) {
        if (ref.startsWith('#/components/schemas/')) {
          const parts = ref.replace('#/components/schemas/', '').split('/');
          let target = openApiSpec.components.schemas[parts[0]];
          expect(target, `Unresolved reference target: ${ref}`).toBeDefined();
          for (let i = 1; i < parts.length; i++) {
            target = target?.[parts[i]];
            expect(target, `Unresolved sub-reference in target ${ref} at part ${parts[i]}`).toBeDefined();
          }
        }
      }
    });

    it('7.3 should verify that SupplierInput enforces required fields and GSTIN regex pattern', () => {
      const supplierInput = (openApiSpec.components.schemas as any).SupplierInput;
      expect(supplierInput.required).toContain('name');
      expect(supplierInput.properties.gstNumber.pattern).toBe(
        '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$'
      );
      expect(supplierInput.properties.email.format).toBe('email');
    });

    it('7.4 should verify that PurchaseItemInput enforces integer paise unit cost and discount bounds', () => {
      const itemInput = (openApiSpec.components.schemas as any).PurchaseItemInput;
      expect(itemInput.required).toEqual(
        expect.arrayContaining(['productId', 'orderedQuantity', 'unitCostPaise'])
      );
      expect(itemInput.properties.unitCostPaise.type).toBe('integer');
      expect(itemInput.properties.orderedQuantity.type).toBe('integer');
      expect(itemInput.properties.discountPaise.type).toBe('integer');
    });

    it('7.5 should verify that ReceivePurchaseInput requires UUID idempotencyKey and items array', () => {
      const receiveInput = (openApiSpec.components.schemas as any).ReceivePurchaseInput;
      expect(receiveInput.required).toEqual(
        expect.arrayContaining(['idempotencyKey', 'items'])
      );
      expect(receiveInput.properties.idempotencyKey.format).toBe('uuid');
      expect(receiveInput.properties.items.type).toBe('array');
    });

    it('7.6 should document clearable update-only nullable fields with non-empty string constraints', () => {
      const schemas = openApiSpec.components.schemas as any;

      for (const field of ['phone', 'email', 'address', 'gstNumber', 'notes']) {
        expect(schemas.UpdateSupplierInput.properties[field].nullable).toBe(true);
        expect(schemas.UpdateSupplierInput.properties[field].minLength).toBe(1);
      }
      expect(schemas.UpdateSupplierInput.properties.name.nullable).toBeUndefined();
      expect(schemas.UpdateSupplierInput.properties.status.nullable).toBeUndefined();

      for (const field of ['invoiceNumber', 'notes']) {
        expect(schemas.UpdatePurchaseInput.properties[field].nullable).toBe(true);
        expect(schemas.UpdatePurchaseInput.properties[field].minLength).toBe(1);
      }
      expect(schemas.UpdatePurchaseInput.properties.supplierId.nullable).toBe(true);
      expect(schemas.UpdatePurchaseInput.properties.purchaseDate.nullable).toBeUndefined();
      expect(schemas.UpdatePurchaseInput.properties.taxMode.nullable).toBeUndefined();

      for (const field of ['phone', 'email', 'address', 'gstNumber', 'notes']) {
        expect(schemas.SupplierInput.properties[field].nullable).toBeUndefined();
      }
      for (const field of ['invoiceNumber', 'notes']) {
        expect(schemas.CreatePurchaseInput.properties[field].nullable).toBeUndefined();
      }
    });

    it('7.7 should document omitted/null/valid-string PATCH semantics and supplierName cache clearing', () => {
      const schemas = openApiSpec.components.schemas as any;
      const supplierPatch = (openApiSpec.paths as any)['/shops/{shopId}/suppliers/{supplierId}'].patch;
      const purchasePatch = (openApiSpec.paths as any)['/shops/{shopId}/purchases/{purchaseId}'].patch;

      expect(supplierPatch.description).toContain('Omitted fields remain unchanged');
      expect(supplierPatch.description).toContain('Sending `null` clears');
      expect(supplierPatch.description).toContain('Empty or whitespace-only strings are rejected with HTTP 400');
      expect(supplierPatch.responses['400'].description).toContain('whitespace-only');

      expect(purchasePatch.description).toContain('Optional `invoiceNumber` and `notes` accept `null` to clear');
      expect(purchasePatch.description).toContain('omitted fields remain unchanged');
      expect(purchasePatch.description).toContain('cached `supplierName` in the same update');
      expect(purchasePatch.description).toContain('rejected with HTTP 400');
      expect(schemas.UpdatePurchaseInput.description).toContain('supplier link and cached supplierName');
      expect(schemas.PurchaseResponse.properties.data.properties.supplierName.description).toContain('Omitted');
    });
  });

  describe('8. Swagger JSON Serving Endpoint', () => {
    it('8.1 should serve valid OpenAPI spec at /api-docs.json with HTTP 200', async () => {
      const app = express();
      app.get('/api-docs.json', (_req, res) => {
        res.setHeader('Content-Type', 'application/json');
        res.send(openApiSpec);
      });

      const res = await request(app).get('/api-docs.json');
      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toContain('application/json');
      expect(res.body.openapi).toBe('3.0.3');
      expect(res.body.info.title).toBe('SmartDukaan API');
      expect(Object.keys(res.body.paths).length).toBeGreaterThanOrEqual(32);
    });
  });

  describe('9. Dynamic Express Router & OpenAPI Route Parity Verification', () => {
    it('9.1 should verify that every Express route in supplierRoutes has a matching documented OpenAPI path and method', () => {
      const supplierExpressRoutes = supplierRoutes.stack
        .filter((layer: any) => layer.route)
        .map((layer: any) => {
          const rawPath = layer.route.path === '/' ? '' : layer.route.path;
          const openApiPath = `/shops/{shopId}/suppliers${rawPath}`.replace(
            /:([a-zA-Z0-9_]+)/g,
            '{$1}'
          );
          const methods = Object.keys(layer.route.methods);
          return { openApiPath, methods };
        });

      expect(supplierExpressRoutes.length).toBeGreaterThan(0);
      for (const { openApiPath, methods } of supplierExpressRoutes) {
        const docPath = openApiSpec.paths[openApiPath];
        expect(docPath, `Missing OpenAPI documentation for Express route ${openApiPath}`).toBeDefined();
        for (const m of methods) {
          expect(docPath[m], `Missing OpenAPI method ${m.toUpperCase()} for Express route ${openApiPath}`).toBeDefined();
        }
      }
    });

    it('9.2 should verify that every Express route in purchaseRoutes has a matching documented OpenAPI path and method', () => {
      const purchaseExpressRoutes = purchaseRoutes.stack
        .filter((layer: any) => layer.route)
        .map((layer: any) => {
          const rawPath = layer.route.path === '/' ? '' : layer.route.path;
          const openApiPath = `/shops/{shopId}/purchases${rawPath}`.replace(
            /:([a-zA-Z0-9_]+)/g,
            '{$1}'
          );
          const methods = Object.keys(layer.route.methods);
          return { openApiPath, methods };
        });

      expect(purchaseExpressRoutes.length).toBeGreaterThan(0);
      for (const { openApiPath, methods } of purchaseExpressRoutes) {
        const docPath = openApiSpec.paths[openApiPath];
        expect(docPath, `Missing OpenAPI documentation for Express route ${openApiPath}`).toBeDefined();
        for (const m of methods) {
          expect(docPath[m], `Missing OpenAPI method ${m.toUpperCase()} for Express route ${openApiPath}`).toBeDefined();
        }
      }
    });

    it('9.3 should verify that every documented Phase 4 OpenAPI path maps to an actual Express route', () => {
      const documentedPhase4Paths = Object.keys(openApiSpec.paths).filter(
        (p) => p.startsWith('/shops/{shopId}/suppliers') || p.startsWith('/shops/{shopId}/purchases')
      );

      const allRegisteredExpressPaths = new Set<string>();

      for (const layer of supplierRoutes.stack) {
        if (layer.route) {
          const rawPath = layer.route.path === '/' ? '' : layer.route.path;
          allRegisteredExpressPaths.add(
            `/shops/{shopId}/suppliers${rawPath}`.replace(/:([a-zA-Z0-9_]+)/g, '{$1}')
          );
        }
      }

      for (const layer of purchaseRoutes.stack) {
        if (layer.route) {
          const rawPath = layer.route.path === '/' ? '' : layer.route.path;
          allRegisteredExpressPaths.add(
            `/shops/{shopId}/purchases${rawPath}`.replace(/:([a-zA-Z0-9_]+)/g, '{$1}')
          );
        }
      }

      for (const docPath of documentedPhase4Paths) {
        expect(
          allRegisteredExpressPaths.has(docPath),
          `OpenAPI documents ghost path ${docPath} which is not registered on Express routers`
        ).toBe(true);
      }
    });
  });
});
