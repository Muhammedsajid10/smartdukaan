import { z } from 'zod';
import { STOCK_MOVEMENT_TYPES } from '../models/stock-movement.model.js';
import { objectIdSchema } from './product.validator.js';

export const ADJUSTMENT_TYPES = [
  'adjustment_in',
  'adjustment_out',
] as const;

export type AdjustmentType = (typeof ADJUSTMENT_TYPES)[number];

const dateStringSchema = z
  .string()
  .trim()
  .refine((v) => !isNaN(Date.parse(v)), {
    message: 'Must be a valid date or ISO 8601 datetime string',
  });

export const adjustStockSchema = z.object({
  params: z.object({
    shopId: objectIdSchema,
  }),
  body: z
    .object({
      productId: objectIdSchema,
      variantId: objectIdSchema.nullable().optional(),
      type: z.enum(ADJUSTMENT_TYPES),
      quantity: z
        .number()
        .int('Adjustment quantity must be an integer')
        .positive('Adjustment quantity must be a positive integer'),
      reference: z.string().trim().max(100).optional(),
      note: z.string().trim().max(500).optional(),
    })
    .strict(),
});

export const listInventoryQuerySchema = z.object({
  params: z.object({
    shopId: objectIdSchema,
  }),
  query: z
    .object({
      productId: objectIdSchema.optional(),
      lowStock: z
        .enum(['true', 'false'])
        .transform((v) => v === 'true')
        .optional(),
      search: z.string().trim().optional(),
      page: z.coerce.number().int().min(1).default(1),
      limit: z.coerce.number().int().min(1).max(100).default(50),
    })
    .optional(),
});

export const inventoryProductParamSchema = z.object({
  params: z.object({
    shopId: objectIdSchema,
    productId: objectIdSchema,
  }),
});

export const lowStockAlertsQuerySchema = z.object({
  params: z.object({
    shopId: objectIdSchema,
  }),
  query: z
    .object({
      page: z.coerce.number().int().min(1).default(1),
      limit: z.coerce.number().int().min(1).max(100).default(50),
    })
    .strict()
    .optional(),
});

export const listMovementsQuerySchema = z.object({
  params: z.object({
    shopId: objectIdSchema,
  }),
  query: z
    .object({
      productId: objectIdSchema.optional(),
      variantId: objectIdSchema.optional(),
      type: z.enum(STOCK_MOVEMENT_TYPES).optional(),
      from: dateStringSchema.optional(),
      to: dateStringSchema.optional(),
      page: z.coerce.number().int().min(1).default(1),
      limit: z.coerce.number().int().min(1).max(100).default(50),
    })
    .optional()
    .superRefine((query, ctx) => {
      if (query?.from && query?.to) {
        const fromDate = new Date(query.from);
        const toDate = new Date(query.to);
        if (fromDate > toDate) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: '"from" date cannot be after "to" date',
            path: ['from'],
          });
        }
      }
    }),
});

export type AdjustStockInput = z.infer<typeof adjustStockSchema>['body'];
export type ListInventoryQuery = z.infer<typeof listInventoryQuerySchema>['query'];
export type ListMovementsQuery = z.infer<typeof listMovementsQuerySchema>['query'];
export type LowStockAlertsQuery = z.infer<typeof lowStockAlertsQuerySchema>['query'];
