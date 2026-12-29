import { describe, it, expect } from 'vitest';
import {
  createSupplierSchema,
  updateSupplierSchema,
  supplierIdParamSchema,
  listSuppliersQuerySchema,
} from '../validators/supplier.validator.js';

const VALID_SHOP_ID = '507f1f77bcf86cd799439011';
const VALID_SUPPLIER_ID = '507f1f77bcf86cd799439012';

describe('Supplier Request Validators (Phase 4A)', () => {
  describe('1. createSupplierSchema', () => {
    it('1.1 should accept valid supplier with all fields provided', () => {
      const payload = {
        params: { shopId: VALID_SHOP_ID },
        body: {
          name: 'Supreme Mobile Wholesale',
          phone: '+919876543210',
          email: 'sales@suprememobile.in',
          address: '42 Market Road, Calicut, Kerala',
          gstNumber: '32ABCDE1234F1Z5',
          notes: 'Primary distributor for Xiaomi and Realme spares',
        },
      };

      const result = createSupplierSchema.safeParse(payload);
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.body.name).toBe('Supreme Mobile Wholesale');
        expect(result.data.body.gstNumber).toBe('32ABCDE1234F1Z5');
      }
    });

    it('1.2 should accept minimal supplier with name only (optional fields omitted)', () => {
      const payload = {
        params: { shopId: VALID_SHOP_ID },
        body: {
          name: 'Local Screen Vendor',
        },
      };

      const result = createSupplierSchema.safeParse(payload);
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.body.name).toBe('Local Screen Vendor');
        expect(result.data.body.phone).toBeUndefined();
        expect(result.data.body.gstNumber).toBeUndefined();
      }
    });

    it('1.3 should reject empty or whitespace-only supplier name', () => {
      const payload = {
        params: { shopId: VALID_SHOP_ID },
        body: {
          name: '   ',
        },
      };

      const result = createSupplierSchema.safeParse(payload);
      expect(result.success).toBe(false);
    });

    it('1.4 should reject supplier name exceeding 150 characters', () => {
      const payload = {
        params: { shopId: VALID_SHOP_ID },
        body: {
          name: 'A'.repeat(151),
        },
      };

      const result = createSupplierSchema.safeParse(payload);
      expect(result.success).toBe(false);
    });

    it('1.5 should reject invalid email format', () => {
      const payload = {
        params: { shopId: VALID_SHOP_ID },
        body: {
          name: 'Tech Traders',
          email: 'not-an-email',
        },
      };

      const result = createSupplierSchema.safeParse(payload);
      expect(result.success).toBe(false);
    });

    it('1.6 should reject invalid GST format when non-empty string provided', () => {
      const payload = {
        params: { shopId: VALID_SHOP_ID },
        body: {
          name: 'Kerala Accessories Hub',
          gstNumber: 'INVALID_GST_NUMBER',
        },
      };

      const result = createSupplierSchema.safeParse(payload);
      expect(result.success).toBe(false);
    });

    it('1.7 should reject invalid shopId format in params', () => {
      const payload = {
        params: { shopId: 'not-a-valid-hex-id' },
        body: {
          name: 'Valid Name',
        },
      };

      const result = createSupplierSchema.safeParse(payload);
      expect(result.success).toBe(false);
    });

    it('1.8 should reject unknown/disallowed fields in body due to strict mode', () => {
      const payload = {
        params: { shopId: VALID_SHOP_ID },
        body: {
          name: 'Strict Test Supplier',
          unexpectedField: 'disallowed',
        },
      };

      const result = createSupplierSchema.safeParse(payload);
      expect(result.success).toBe(false);
    });
  });

  describe('2. updateSupplierSchema', () => {
    it('2.1 should accept valid partial updates (e.g. phone and notes only)', () => {
      const payload = {
        params: { shopId: VALID_SHOP_ID, supplierId: VALID_SUPPLIER_ID },
        body: {
          phone: '+919999988888',
          notes: 'Updated contact number',
        },
      };

      const result = updateSupplierSchema.safeParse(payload);
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.body.phone).toBe('+919999988888');
      }
    });

    it('2.2 should accept status update to inactive', () => {
      const payload = {
        params: { shopId: VALID_SHOP_ID, supplierId: VALID_SUPPLIER_ID },
        body: {
          status: 'inactive',
        },
      };

      const result = updateSupplierSchema.safeParse(payload);
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.body.status).toBe('inactive');
      }
    });

    it('2.3 should reject empty update body (at least one field required)', () => {
      const payload = {
        params: { shopId: VALID_SHOP_ID, supplierId: VALID_SUPPLIER_ID },
        body: {},
      };

      const result = updateSupplierSchema.safeParse(payload);
      expect(result.success).toBe(false);
    });

    it('2.4 should reject invalid status values', () => {
      const payload = {
        params: { shopId: VALID_SHOP_ID, supplierId: VALID_SUPPLIER_ID },
        body: {
          status: 'deleted',
        },
      };

      const result = updateSupplierSchema.safeParse(payload);
      expect(result.success).toBe(false);
    });

    it('2.5 should reject invalid supplierId format in params', () => {
      const payload = {
        params: { shopId: VALID_SHOP_ID, supplierId: 'invalid-id' },
        body: {
          name: 'New Name',
        },
      };

      const result = updateSupplierSchema.safeParse(payload);
      expect(result.success).toBe(false);
    });

    it('2.6 should accept explicit null for every clearable optional text field', () => {
      const payload = {
        params: { shopId: VALID_SHOP_ID, supplierId: VALID_SUPPLIER_ID },
        body: {
          phone: null,
          email: null,
          address: null,
          gstNumber: null,
          notes: null,
        },
      };

      const result = updateSupplierSchema.safeParse(payload);
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.body).toEqual({
          phone: null,
          email: null,
          address: null,
          gstNumber: null,
          notes: null,
        });
      }
    });

    it('2.7 should trim valid update strings and normalize GST number casing', () => {
      const payload = {
        params: { shopId: VALID_SHOP_ID, supplierId: VALID_SUPPLIER_ID },
        body: {
          phone: '  +919876543210  ',
          email: '  sales@example.com  ',
          address: '  New Address  ',
          gstNumber: '  32abcde1234f1z5  ',
          notes: '  Updated notes  ',
        },
      };

      const result = updateSupplierSchema.safeParse(payload);
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.body).toEqual({
          phone: '+919876543210',
          email: 'sales@example.com',
          address: 'New Address',
          gstNumber: '32ABCDE1234F1Z5',
          notes: 'Updated notes',
        });
      }
    });

    it('2.8 should reject empty or whitespace-only values for clearable optional fields', () => {
      for (const field of ['phone', 'email', 'address', 'gstNumber', 'notes'] as const) {
        for (const value of ['', '   ']) {
          const result = updateSupplierSchema.safeParse({
            params: { shopId: VALID_SHOP_ID, supplierId: VALID_SUPPLIER_ID },
            body: { [field]: value },
          });
          expect(result.success, `${field} should reject ${JSON.stringify(value)}`).toBe(false);
        }
      }
    });

    it('2.9 should keep required and non-clearable update fields non-nullable', () => {
      for (const body of [
        { name: null },
        { name: '   ' },
        { status: null },
      ]) {
        const result = updateSupplierSchema.safeParse({
          params: { shopId: VALID_SHOP_ID, supplierId: VALID_SUPPLIER_ID },
          body,
        });
        expect(result.success).toBe(false);
      }
    });

    it('2.10 should keep create schema optional fields non-nullable', () => {
      for (const field of ['phone', 'email', 'address', 'gstNumber', 'notes'] as const) {
        const result = createSupplierSchema.safeParse({
          params: { shopId: VALID_SHOP_ID },
          body: { name: 'Strict Create Supplier', [field]: null },
        });
        expect(result.success, `${field} should remain non-nullable on create`).toBe(false);
      }
    });
  });

  describe('3. listSuppliersQuerySchema', () => {
    it('3.1 should apply default page=1 and limit=50 when query omitted', () => {
      const payload = {
        params: { shopId: VALID_SHOP_ID },
        query: {},
      };

      const result = listSuppliersQuerySchema.safeParse(payload);
      expect(result.success).toBe(true);
      if (result.success && result.data.query) {
        expect(result.data.query.page).toBe(1);
        expect(result.data.query.limit).toBe(50);
      }
    });

    it('3.2 should coerce and parse valid search and status filters', () => {
      const payload = {
        params: { shopId: VALID_SHOP_ID },
        query: {
          search: 'Wholesale',
          status: 'active',
          page: '2',
          limit: '25',
        },
      };

      const result = listSuppliersQuerySchema.safeParse(payload);
      expect(result.success).toBe(true);
      if (result.success && result.data.query) {
        expect(result.data.query.search).toBe('Wholesale');
        expect(result.data.query.status).toBe('active');
        expect(result.data.query.page).toBe(2);
        expect(result.data.query.limit).toBe(25);
      }
    });

    it('3.3 should reject limit exceeding 100', () => {
      const payload = {
        params: { shopId: VALID_SHOP_ID },
        query: {
          limit: '101',
        },
      };

      const result = listSuppliersQuerySchema.safeParse(payload);
      expect(result.success).toBe(false);
    });

    it('3.4 should reject page less than 1', () => {
      const payload = {
        params: { shopId: VALID_SHOP_ID },
        query: {
          page: '0',
        },
      };

      const result = listSuppliersQuerySchema.safeParse(payload);
      expect(result.success).toBe(false);
    });
  });

  describe('4. supplierIdParamSchema', () => {
    it('4.1 should accept valid hex ObjectIds', () => {
      const payload = {
        params: { shopId: VALID_SHOP_ID, supplierId: VALID_SUPPLIER_ID },
      };

      const result = supplierIdParamSchema.safeParse(payload);
      expect(result.success).toBe(true);
    });

    it('4.2 should reject invalid hex ObjectIds', () => {
      const payload = {
        params: { shopId: VALID_SHOP_ID, supplierId: 'short' },
      };

      const result = supplierIdParamSchema.safeParse(payload);
      expect(result.success).toBe(false);
    });
  });
});
