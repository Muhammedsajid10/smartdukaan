import { describe, it, expect } from 'vitest';
import {
  purchaseItemInputSchema,
  createPurchaseSchema,
  updatePurchaseSchema,
  purchaseIdParamSchema,
  listPurchasesQuerySchema,
  payPurchaseSchema,
  receivePurchaseSchema,
} from '../validators/purchase.validator.js';

const VALID_SHOP_ID = '507f1f77bcf86cd799439011';
const VALID_SUPPLIER_ID = '507f1f77bcf86cd799439012';
const VALID_PURCHASE_ID = '507f1f77bcf86cd799439013';
const VALID_PRODUCT_1 = '507f1f77bcf86cd799439014';
const VALID_PRODUCT_2 = '507f1f77bcf86cd799439015';
const VALID_VARIANT_1 = '507f1f77bcf86cd799439016';
const VALID_VARIANT_2 = '507f1f77bcf86cd799439017';

describe('Purchase Request Validators (Phase 4B)', () => {
  describe('1. purchaseItemInputSchema', () => {
    it('1.1 should accept valid line item with full specifications', () => {
      const item = {
        productId: VALID_PRODUCT_1,
        variantId: VALID_VARIANT_1,
        orderedQuantity: 10,
        unitCostPaise: 150000, // ₹1,500.00
        taxRatePct: 18,
        discountPaise: 5000, // ₹50.00
      };

      const result = purchaseItemInputSchema.safeParse(item);
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.orderedQuantity).toBe(10);
        expect(result.data.unitCostPaise).toBe(150000);
        expect(result.data.taxRatePct).toBe(18);
        expect(result.data.discountPaise).toBe(5000);
      }
    });

    it('1.2 should accept minimal line item and apply defaults (taxRatePct=0, discountPaise=0)', () => {
      const item = {
        productId: VALID_PRODUCT_1,
        orderedQuantity: 5,
        unitCostPaise: 25000,
      };

      const result = purchaseItemInputSchema.safeParse(item);
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.taxRatePct).toBe(0);
        expect(result.data.discountPaise).toBe(0);
        expect(result.data.variantId).toBeUndefined();
      }
    });

    it('1.3 should reject zero or negative orderedQuantity', () => {
      const zeroQty = {
        productId: VALID_PRODUCT_1,
        orderedQuantity: 0,
        unitCostPaise: 10000,
      };
      expect(purchaseItemInputSchema.safeParse(zeroQty).success).toBe(false);

      const negQty = {
        productId: VALID_PRODUCT_1,
        orderedQuantity: -5,
        unitCostPaise: 10000,
      };
      expect(purchaseItemInputSchema.safeParse(negQty).success).toBe(false);
    });

    it('1.4 should reject non-integer orderedQuantity', () => {
      const floatQty = {
        productId: VALID_PRODUCT_1,
        orderedQuantity: 2.5,
        unitCostPaise: 10000,
      };
      expect(purchaseItemInputSchema.safeParse(floatQty).success).toBe(false);
    });

    it('1.5 should reject orderedQuantity exceeding 1,000,000', () => {
      const excessQty = {
        productId: VALID_PRODUCT_1,
        orderedQuantity: 1000001,
        unitCostPaise: 10000,
      };
      expect(purchaseItemInputSchema.safeParse(excessQty).success).toBe(false);
    });

    it('1.6 should reject negative unitCostPaise or unitCostPaise exceeding ₹10,00,000', () => {
      const negCost = {
        productId: VALID_PRODUCT_1,
        orderedQuantity: 5,
        unitCostPaise: -100,
      };
      expect(purchaseItemInputSchema.safeParse(negCost).success).toBe(false);

      const excessCost = {
        productId: VALID_PRODUCT_1,
        orderedQuantity: 1,
        unitCostPaise: 100000001,
      };
      expect(purchaseItemInputSchema.safeParse(excessCost).success).toBe(false);
    });

    it('1.7 should reject negative taxRatePct or taxRatePct > 100%', () => {
      const negTax = {
        productId: VALID_PRODUCT_1,
        orderedQuantity: 1,
        unitCostPaise: 10000,
        taxRatePct: -5,
      };
      expect(purchaseItemInputSchema.safeParse(negTax).success).toBe(false);

      const overTax = {
        productId: VALID_PRODUCT_1,
        orderedQuantity: 1,
        unitCostPaise: 10000,
        taxRatePct: 105,
      };
      expect(purchaseItemInputSchema.safeParse(overTax).success).toBe(false);
    });

    it('1.8 should reject discountPaise greater than line subtotal (quantity * unitCost)', () => {
      const excessDiscount = {
        productId: VALID_PRODUCT_1,
        orderedQuantity: 2,
        unitCostPaise: 10000, // total subtotal = 20,000
        discountPaise: 25000, // 25,000 > 20,000 -> invalid!
      };
      const result = purchaseItemInputSchema.safeParse(excessDiscount);
      expect(result.success).toBe(false);
    });

    it('1.9 should reject unknown additional fields (.strict())', () => {
      const unknownField = {
        productId: VALID_PRODUCT_1,
        orderedQuantity: 1,
        unitCostPaise: 10000,
        unexpectedProperty: 'malicious',
      };
      expect(purchaseItemInputSchema.safeParse(unknownField).success).toBe(false);
    });
  });

  describe('2. createPurchaseSchema', () => {
    it('2.1 should accept empty body draft with defaults', () => {
      const payload = {
        params: { shopId: VALID_SHOP_ID },
        body: {},
      };

      const result = createPurchaseSchema.safeParse(payload);
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.body.taxMode).toBe('exclusive');
        expect(result.data.body.items).toEqual([]);
      }
    });

    it('2.2 should accept full draft with items, supplier, invoice, and notes', () => {
      const payload = {
        params: { shopId: VALID_SHOP_ID },
        body: {
          supplierId: VALID_SUPPLIER_ID,
          invoiceNumber: 'INV-2026-001',
          purchaseDate: '2026-11-23T10:00:00Z',
          taxMode: 'inclusive' as const,
          items: [
            {
              productId: VALID_PRODUCT_1,
              variantId: VALID_VARIANT_1,
              orderedQuantity: 10,
              unitCostPaise: 50000,
              taxRatePct: 18,
              discountPaise: 1000,
            },
            {
              productId: VALID_PRODUCT_2,
              orderedQuantity: 2,
              unitCostPaise: 200000,
            },
          ],
          notes: 'Urgent mobile display order',
        },
      };

      const result = createPurchaseSchema.safeParse(payload);
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.body.taxMode).toBe('inclusive');
        expect(result.data.body.items.length).toBe(2);
      }
    });

    it('2.3 should reject duplicate line items with the same product and variant', () => {
      const payload = {
        params: { shopId: VALID_SHOP_ID },
        body: {
          items: [
            {
              productId: VALID_PRODUCT_1,
              variantId: VALID_VARIANT_1,
              orderedQuantity: 5,
              unitCostPaise: 10000,
            },
            {
              productId: VALID_PRODUCT_1,
              variantId: VALID_VARIANT_1, // Same variant!
              orderedQuantity: 3,
              unitCostPaise: 10000,
            },
          ],
        },
      };

      const result = createPurchaseSchema.safeParse(payload);
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.issues[0].message).toContain('Duplicate purchase line item');
      }
    });

    it('2.4 should reject duplicate line items for standalone product without variant', () => {
      const payload = {
        params: { shopId: VALID_SHOP_ID },
        body: {
          items: [
            {
              productId: VALID_PRODUCT_1,
              orderedQuantity: 5,
              unitCostPaise: 10000,
            },
            {
              productId: VALID_PRODUCT_1, // Same standalone product!
              orderedQuantity: 2,
              unitCostPaise: 10000,
            },
          ],
        },
      };

      const result = createPurchaseSchema.safeParse(payload);
      expect(result.success).toBe(false);
    });

    it('2.5 should permit multiple distinct variants under the same product', () => {
      const payload = {
        params: { shopId: VALID_SHOP_ID },
        body: {
          items: [
            {
              productId: VALID_PRODUCT_1,
              variantId: VALID_VARIANT_1,
              orderedQuantity: 5,
              unitCostPaise: 10000,
            },
            {
              productId: VALID_PRODUCT_1,
              variantId: VALID_VARIANT_2, // Different variant under same product
              orderedQuantity: 5,
              unitCostPaise: 12000,
            },
          ],
        },
      };

      const result = createPurchaseSchema.safeParse(payload);
      expect(result.success).toBe(true);
    });

    it('2.6 should reject invalid purchaseDate string', () => {
      const payload = {
        params: { shopId: VALID_SHOP_ID },
        body: {
          purchaseDate: 'not-a-valid-date',
        },
      };

      expect(createPurchaseSchema.safeParse(payload).success).toBe(false);
    });

    it('2.7 should reject invalid shopId or supplierId format', () => {
      const invalidShop = {
        params: { shopId: 'not-an-objectid' },
        body: {},
      };
      expect(createPurchaseSchema.safeParse(invalidShop).success).toBe(false);

      const invalidSupplier = {
        params: { shopId: VALID_SHOP_ID },
        body: { supplierId: 'bad-supplier-id' },
      };
      expect(createPurchaseSchema.safeParse(invalidSupplier).success).toBe(false);
    });
  });

  describe('3. updatePurchaseSchema', () => {
    it('3.1 should accept valid partial update', () => {
      const payload = {
        params: { shopId: VALID_SHOP_ID, purchaseId: VALID_PURCHASE_ID },
        body: {
          invoiceNumber: 'UPDATED-INV-999',
          notes: 'Updated delivery instructions',
        },
      };

      const result = updatePurchaseSchema.safeParse(payload);
      expect(result.success).toBe(true);
    });

    it('3.2 should reject empty update body', () => {
      const payload = {
        params: { shopId: VALID_SHOP_ID, purchaseId: VALID_PURCHASE_ID },
        body: {},
      };

      const result = updatePurchaseSchema.safeParse(payload);
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.issues[0].message).toContain('At least one field must be provided');
      }
    });

    it('3.3 should reject duplicate items in update payload', () => {
      const payload = {
        params: { shopId: VALID_SHOP_ID, purchaseId: VALID_PURCHASE_ID },
        body: {
          items: [
            {
              productId: VALID_PRODUCT_1,
              variantId: VALID_VARIANT_1,
              orderedQuantity: 1,
              unitCostPaise: 100,
            },
            {
              productId: VALID_PRODUCT_1,
              variantId: VALID_VARIANT_1,
              orderedQuantity: 2,
              unitCostPaise: 200,
            },
          ],
        },
      };

      const result = updatePurchaseSchema.safeParse(payload);
      expect(result.success).toBe(false);
    });

    it('3.4 should accept explicit null for clearable update fields and supplier relation', () => {
      const payload = {
        params: { shopId: VALID_SHOP_ID, purchaseId: VALID_PURCHASE_ID },
        body: {
          supplierId: null,
          invoiceNumber: null,
          notes: null,
        },
      };

      const result = updatePurchaseSchema.safeParse(payload);
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.body).toEqual({
          supplierId: null,
          invoiceNumber: null,
          notes: null,
        });
      }
    });

    it('3.5 should trim valid non-empty invoiceNumber and notes updates', () => {
      const result = updatePurchaseSchema.safeParse({
        params: { shopId: VALID_SHOP_ID, purchaseId: VALID_PURCHASE_ID },
        body: {
          invoiceNumber: '  INV-TRIM-001  ',
          notes: '  Trimmed notes  ',
        },
      });

      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.body.invoiceNumber).toBe('INV-TRIM-001');
        expect(result.data.body.notes).toBe('Trimmed notes');
      }
    });

    it('3.6 should reject empty or whitespace-only invoiceNumber and notes updates', () => {
      for (const field of ['invoiceNumber', 'notes'] as const) {
        for (const value of ['', '   ']) {
          const result = updatePurchaseSchema.safeParse({
            params: { shopId: VALID_SHOP_ID, purchaseId: VALID_PURCHASE_ID },
            body: { [field]: value },
          });
          expect(result.success, `${field} should reject ${JSON.stringify(value)}`).toBe(false);
        }
      }
    });

    it('3.7 should keep non-clearable update fields non-nullable', () => {
      for (const body of [
        { purchaseDate: null },
        { taxMode: null },
        { items: null },
      ]) {
        const result = updatePurchaseSchema.safeParse({
          params: { shopId: VALID_SHOP_ID, purchaseId: VALID_PURCHASE_ID },
          body,
        });
        expect(result.success).toBe(false);
      }
    });

    it('3.8 should keep create invoiceNumber and notes non-nullable', () => {
      for (const field of ['invoiceNumber', 'notes'] as const) {
        const result = createPurchaseSchema.safeParse({
          params: { shopId: VALID_SHOP_ID },
          body: { [field]: null },
        });
        expect(result.success, `${field} should remain non-nullable on create`).toBe(false);
      }
    });
  });

  describe('4. listPurchasesQuerySchema', () => {
    it('4.1 should parse valid query filters and coerce page and limit', () => {
      const payload = {
        params: { shopId: VALID_SHOP_ID },
        query: {
          status: 'draft',
          supplierId: VALID_SUPPLIER_ID,
          from: '2026-11-01T00:00:00Z',
          to: '2026-11-30T23:59:59Z',
          page: '2',
          limit: '25',
        },
      };

      const result = listPurchasesQuerySchema.safeParse(payload);
      expect(result.success).toBe(true);
      if (result.success && result.data.query) {
        expect(result.data.query.status).toBe('draft');
        expect(result.data.query.page).toBe(2);
        expect(result.data.query.limit).toBe(25);
      }
    });

    it('4.2 should apply default page and limit when query is omitted', () => {
      const payload = {
        params: { shopId: VALID_SHOP_ID },
      };

      const result = listPurchasesQuerySchema.safeParse(payload);
      expect(result.success).toBe(true);
    });

    it('4.3 should reject invalid status enum', () => {
      const payload = {
        params: { shopId: VALID_SHOP_ID },
        query: { status: 'invalid_status' },
      };

      expect(listPurchasesQuerySchema.safeParse(payload).success).toBe(false);
    });

    it('4.4 should accept strict YYYY-MM-DD date-only from/to (incl. leap day)', () => {
      const payload = {
        params: { shopId: VALID_SHOP_ID },
        query: { from: '2024-02-29', to: '2024-02-29' },
      };
      const result = listPurchasesQuerySchema.safeParse(payload);
      expect(result.success).toBe(true);
      if (result.success && result.data.query) {
        expect(result.data.query.from).toBe('2024-02-29');
        expect(result.data.query.to).toBe('2024-02-29');
      }
    });

    it('4.5 should reject impossible calendar dates', () => {
      for (const bad of ['2026-02-30', '2026-02-29', '2026-13-01', '2026-04-31']) {
        const payload = { params: { shopId: VALID_SHOP_ID }, query: { from: bad } };
        expect(listPurchasesQuerySchema.safeParse(payload).success).toBe(false);
      }
    });

    it('4.6 should reject ambiguous formats and offset-less timestamps', () => {
      for (const bad of ['12/24/2026', '1', '2026-12-24T10:00:00', '2026-12-24 10:00:00Z', 'Dec 24 2026']) {
        const payload = { params: { shopId: VALID_SHOP_ID }, query: { to: bad } };
        expect(listPurchasesQuerySchema.safeParse(payload).success).toBe(false);
      }
    });

    it('4.7 should accept explicit-offset timestamps and reject invalid time components', () => {
      const ok = {
        params: { shopId: VALID_SHOP_ID },
        query: { from: '2026-12-24T00:00:00+05:30', to: '2026-12-24T23:59:59.999Z' },
      };
      expect(listPurchasesQuerySchema.safeParse(ok).success).toBe(true);

      for (const bad of ['2026-12-24T24:00:00Z', '2026-12-24T10:00:60Z', '2026-12-24T10:00:00+15:00']) {
        const payload = { params: { shopId: VALID_SHOP_ID }, query: { from: bad } };
        expect(listPurchasesQuerySchema.safeParse(payload).success).toBe(false);
      }
    });

    it('4.8 format validation is timezone-independent; reversed effective ranges pass format checks (service rejects them)', () => {
      const payload = {
        params: { shopId: VALID_SHOP_ID },
        query: { from: '2026-12-25', to: '2026-12-24' },
      };
      // Ordering is resolved against the shop timezone in the service layer.
      expect(listPurchasesQuerySchema.safeParse(payload).success).toBe(true);
    });
  });

  describe('5. payPurchaseSchema', () => {
    it('5.1 should accept valid payment with method only', () => {
      const payload = {
        params: { shopId: VALID_SHOP_ID, purchaseId: VALID_PURCHASE_ID },
        body: {
          method: 'upi' as const,
        },
      };

      const result = payPurchaseSchema.safeParse(payload);
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.body.method).toBe('upi');
      }
    });

    it('5.2 should accept valid payment with all fields provided', () => {
      const payload = {
        params: { shopId: VALID_SHOP_ID, purchaseId: VALID_PURCHASE_ID },
        body: {
          method: 'bank_transfer' as const,
          paymentDate: '2026-11-23T15:30:00Z',
          paymentReference: 'IMPS/9876543210/ICICI',
        },
      };

      const result = payPurchaseSchema.safeParse(payload);
      expect(result.success).toBe(true);
    });

    it('5.3 should reject invalid payment method', () => {
      const payload = {
        params: { shopId: VALID_SHOP_ID, purchaseId: VALID_PURCHASE_ID },
        body: {
          method: 'bitcoin',
        },
      };

      expect(payPurchaseSchema.safeParse(payload).success).toBe(false);
    });

    it('5.4 should reject unknown body fields (.strict())', () => {
      const payload = {
        params: { shopId: VALID_SHOP_ID, purchaseId: VALID_PURCHASE_ID },
        body: {
          method: 'cash' as const,
          paidAmountPaise: 50000, // Client cannot send paidAmountPaise in Phase 4B!
        },
      };

      expect(payPurchaseSchema.safeParse(payload).success).toBe(false);
    });
  });

  describe('6. purchaseIdParamSchema', () => {
    it('6.1 should accept valid shopId and purchaseId', () => {
      const payload = {
        params: { shopId: VALID_SHOP_ID, purchaseId: VALID_PURCHASE_ID },
      };
      expect(purchaseIdParamSchema.safeParse(payload).success).toBe(true);
    });

    it('6.2 should reject invalid purchaseId', () => {
      const payload = {
        params: { shopId: VALID_SHOP_ID, purchaseId: 'invalid-id' },
      };
      expect(purchaseIdParamSchema.safeParse(payload).success).toBe(false);
    });
  });

  describe('7. receivePurchaseSchema (Phase 4C)', () => {
    const VALID_UUID = '550e8400-e29b-41d4-a716-446655440000';
    const VALID_PURCHASE_ITEM_1 = '507f1f77bcf86cd799439021';
    const VALID_PURCHASE_ITEM_2 = '507f1f77bcf86cd799439022';

    it('7.1 should accept valid receiving payload with single item', () => {
      const payload = {
        params: { shopId: VALID_SHOP_ID, purchaseId: VALID_PURCHASE_ID },
        body: {
          idempotencyKey: VALID_UUID,
          items: [{ purchaseItemId: VALID_PURCHASE_ITEM_1, quantity: 5 }],
          notes: 'Box received in good condition',
        },
      };

      const result = receivePurchaseSchema.safeParse(payload);
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.body.idempotencyKey).toBe(VALID_UUID);
        expect(result.data.body.items).toHaveLength(1);
        expect(result.data.body.items[0].quantity).toBe(5);
      }
    });

    it('7.2 should accept valid receiving payload with multiple items', () => {
      const payload = {
        params: { shopId: VALID_SHOP_ID, purchaseId: VALID_PURCHASE_ID },
        body: {
          idempotencyKey: VALID_UUID,
          items: [
            { purchaseItemId: VALID_PURCHASE_ITEM_1, quantity: 10 },
            { purchaseItemId: VALID_PURCHASE_ITEM_2, quantity: 20 },
          ],
        },
      };

      const result = receivePurchaseSchema.safeParse(payload);
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.body.items).toHaveLength(2);
      }
    });

    it('7.3 should reject non-UUID idempotencyKey', () => {
      const payload = {
        params: { shopId: VALID_SHOP_ID, purchaseId: VALID_PURCHASE_ID },
        body: {
          idempotencyKey: 'not-a-uuid-string',
          items: [{ purchaseItemId: VALID_PURCHASE_ITEM_1, quantity: 5 }],
        },
      };

      const result = receivePurchaseSchema.safeParse(payload);
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.issues[0].message).toContain('valid UUID');
      }
    });

    it('7.4 should reject missing or empty items array', () => {
      const emptyItems = {
        params: { shopId: VALID_SHOP_ID, purchaseId: VALID_PURCHASE_ID },
        body: {
          idempotencyKey: VALID_UUID,
          items: [],
        },
      };
      expect(receivePurchaseSchema.safeParse(emptyItems).success).toBe(false);

      const noItems = {
        params: { shopId: VALID_SHOP_ID, purchaseId: VALID_PURCHASE_ID },
        body: {
          idempotencyKey: VALID_UUID,
        },
      };
      expect(receivePurchaseSchema.safeParse(noItems).success).toBe(false);
    });

    it('7.5 should reject zero or negative receiving quantity', () => {
      const zeroQty = {
        params: { shopId: VALID_SHOP_ID, purchaseId: VALID_PURCHASE_ID },
        body: {
          idempotencyKey: VALID_UUID,
          items: [{ purchaseItemId: VALID_PURCHASE_ITEM_1, quantity: 0 }],
        },
      };
      expect(receivePurchaseSchema.safeParse(zeroQty).success).toBe(false);

      const negQty = {
        params: { shopId: VALID_SHOP_ID, purchaseId: VALID_PURCHASE_ID },
        body: {
          idempotencyKey: VALID_UUID,
          items: [{ purchaseItemId: VALID_PURCHASE_ITEM_1, quantity: -2 }],
        },
      };
      expect(receivePurchaseSchema.safeParse(negQty).success).toBe(false);
    });

    it('7.6 should reject duplicate purchaseItemId within the same receiving request', () => {
      const duplicateItems = {
        params: { shopId: VALID_SHOP_ID, purchaseId: VALID_PURCHASE_ID },
        body: {
          idempotencyKey: VALID_UUID,
          items: [
            { purchaseItemId: VALID_PURCHASE_ITEM_1, quantity: 5 },
            { purchaseItemId: VALID_PURCHASE_ITEM_1, quantity: 3 }, // Duplicate!
          ],
        },
      };

      const result = receivePurchaseSchema.safeParse(duplicateItems);
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.issues[0].message).toContain('Duplicate purchaseItemId');
      }
    });

    it('7.7 should reject unknown extra body fields (.strict())', () => {
      const extraFields = {
        params: { shopId: VALID_SHOP_ID, purchaseId: VALID_PURCHASE_ID },
        body: {
          idempotencyKey: VALID_UUID,
          items: [{ purchaseItemId: VALID_PURCHASE_ITEM_1, quantity: 5 }],
          customField: 'malicious',
        },
      };
      expect(receivePurchaseSchema.safeParse(extraFields).success).toBe(false);
    });
  });
});
