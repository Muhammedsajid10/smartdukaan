import { z } from 'zod';
import {
  PURCHASE_STATUSES,
  TAX_MODES,
  PAYMENT_METHODS,
  ATTACHMENT_CATEGORIES,
} from '../models/purchase.model.js';
import { objectIdSchema } from './product.validator.js';
import { isValidDateFilterValue } from '../utils/date-range.js';

export const purchaseItemInputSchema = z
  .object({
    productId: objectIdSchema,
    variantId: objectIdSchema.nullable().optional(),
    orderedQuantity: z
      .number()
      .int('Quantity must be an integer')
      .positive('Quantity must be at least 1')
      .max(1_000_000, 'Quantity cannot exceed 1,000,000'),
    unitCostPaise: z
      .number()
      .int('Unit cost must be an integer in paise')
      .min(0, 'Unit cost cannot be negative')
      .max(10_00_00_000, 'Unit cost cannot exceed ₹10,00,000'),
    taxRatePct: z
      .number()
      .min(0, 'Tax rate cannot be negative')
      .max(100, 'Tax rate cannot exceed 100%')
      .default(0),
    discountPaise: z
      .number()
      .int('Discount must be an integer in paise')
      .min(0, 'Discount cannot be negative')
      .default(0),
  })
  .strict()
  .refine(
    (item) => item.discountPaise <= item.orderedQuantity * item.unitCostPaise,
    {
      message: 'Line discount cannot exceed line subtotal (quantity * unitCost)',
      path: ['discountPaise'],
    }
  );

export const createPurchaseSchema = z.object({
  params: z.object({
    shopId: objectIdSchema,
  }),
  body: z
    .object({
      supplierId: objectIdSchema.nullable().optional(),
      invoiceNumber: z.string().trim().max(100).optional(),
      purchaseDate: z
        .string()
        .trim()
        .refine((v) => !isNaN(Date.parse(v)), {
          message: 'Must be a valid date string',
        })
        .optional(),
      taxMode: z.enum(TAX_MODES).default('exclusive'),
      items: z.array(purchaseItemInputSchema).default([]),
      notes: z.string().trim().max(1000).optional(),
    })
    .strict()
    .superRefine((data, ctx) => {
      const seen = new Set<string>();
      for (let i = 0; i < data.items.length; i++) {
        const item = data.items[i];
        const key = `${item.productId}:${item.variantId ?? 'root'}`;
        if (seen.has(key)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: 'Duplicate purchase line item for the same product and variant',
            path: ['items', i],
          });
        }
        seen.add(key);
      }
    }),
});

export const updatePurchaseSchema = z.object({
  params: z.object({
    shopId: objectIdSchema,
    purchaseId: objectIdSchema,
  }),
  body: z
    .object({
      supplierId: objectIdSchema.nullable().optional(),
      invoiceNumber: z.string().trim().min(1, 'Invoice number cannot be empty').max(100).nullable().optional(),
      purchaseDate: z
        .string()
        .trim()
        .refine((v) => !isNaN(Date.parse(v)), {
          message: 'Must be a valid date string',
        })
        .optional(),
      taxMode: z.enum(TAX_MODES).optional(),
      items: z.array(purchaseItemInputSchema).optional(),
      notes: z.string().trim().min(1, 'Notes cannot be empty').max(1000).nullable().optional(),
    })
    .strict()
    .refine((data) => Object.keys(data).length > 0, {
      message: 'At least one field must be provided for update',
    })
    .superRefine((data, ctx) => {
      if (data.items) {
        const seen = new Set<string>();
        for (let i = 0; i < data.items.length; i++) {
          const item = data.items[i];
          const key = `${item.productId}:${item.variantId ?? 'root'}`;
          if (seen.has(key)) {
            ctx.addIssue({
              code: z.ZodIssueCode.custom,
              message: 'Duplicate purchase line item for the same product and variant',
              path: ['items', i],
            });
          }
          seen.add(key);
        }
      }
    }),
});

export const purchaseIdParamSchema = z.object({
  params: z.object({
    shopId: objectIdSchema,
    purchaseId: objectIdSchema,
  }),
});

export const listPurchasesQuerySchema = z.object({
  params: z.object({
    shopId: objectIdSchema,
  }),
  query: z
    .object({
      status: z.enum(PURCHASE_STATUSES).optional(),
      supplierId: objectIdSchema.optional(),
      from: z
        .string()
        .trim()
        .refine((v) => isValidDateFilterValue(v), { message: 'Invalid from date' })
        .optional(),
      to: z
        .string()
        .trim()
        .refine((v) => isValidDateFilterValue(v), { message: 'Invalid to date' })
        .optional(),
      page: z.coerce.number().int().min(1).default(1),
      limit: z.coerce.number().int().min(1).max(100).default(50),
    })
    .optional(),
});

export const payPurchaseSchema = z.object({
  params: z.object({
    shopId: objectIdSchema,
    purchaseId: objectIdSchema,
  }),
  body: z
    .object({
      method: z.enum(PAYMENT_METHODS),
      paymentDate: z
        .string()
        .trim()
        .refine((v) => !isNaN(Date.parse(v)), { message: 'Invalid payment date' })
        .optional(),
      paymentReference: z.string().trim().max(200).optional(),
    })
    .strict(),
});

export const receivePurchaseItemSchema = z
  .object({
    purchaseItemId: objectIdSchema,
    quantity: z
      .number()
      .int('Received quantity must be an integer')
      .positive('Received quantity must be at least 1')
      .max(1_000_000, 'Received quantity cannot exceed 1,000,000'),
  })
  .strict();

/**
 * Schema for receiving stock against a confirmed purchase.
 *
 * NOTE ON IDEMPOTENCY & NOTES:
 * Receiving notes are captured on initial receipt creation, but excluded from
 * the canonical idempotency payload hash. A retry with the same key and identical
 * items/quantities replays the original receipt without overwriting notes.
 */
export const receivePurchaseSchema = z.object({
  params: z.object({
    shopId: objectIdSchema,
    purchaseId: objectIdSchema,
  }),
  body: z
    .object({
      idempotencyKey: z
        .string()
        .trim()
        .uuid('Idempotency key must be a valid UUID'),
      items: z
        .array(receivePurchaseItemSchema)
        .min(1, 'At least one item must be received'),
      notes: z.string().trim().max(500).optional(),
    })
    .strict()
    .superRefine((data, ctx) => {
      const seen = new Set<string>();
      for (let i = 0; i < data.items.length; i++) {
        const item = data.items[i];
        if (seen.has(item.purchaseItemId)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: 'Duplicate purchaseItemId in receive request',
            path: ['items', i],
          });
        }
        seen.add(item.purchaseItemId);
      }
    }),
});

export const purchaseAttachmentParamSchema = z.object({
  params: z.object({
    shopId: objectIdSchema,
    purchaseId: objectIdSchema,
    attachmentId: objectIdSchema,
  }),
});

export const uploadAttachmentSchema = z.object({
  params: z.object({
    shopId: objectIdSchema,
    purchaseId: objectIdSchema,
  }),
  body: z
    .object({
      category: z.enum(ATTACHMENT_CATEGORIES).optional(),
    })
    .optional(),
});

export type PurchaseItemInput = z.infer<typeof purchaseItemInputSchema>;
export type CreatePurchaseInput = z.infer<typeof createPurchaseSchema>['body'];
export type UpdatePurchaseInput = z.infer<typeof updatePurchaseSchema>['body'];
export type ListPurchasesQuery = z.infer<typeof listPurchasesQuerySchema>['query'];
export type PayPurchaseInput = z.infer<typeof payPurchaseSchema>['body'];
export type ReceivePurchaseItemInput = z.infer<typeof receivePurchaseItemSchema>;
export type ReceivePurchaseInput = z.infer<typeof receivePurchaseSchema>['body'];
export type UploadAttachmentInput = z.infer<typeof uploadAttachmentSchema>['body'];
