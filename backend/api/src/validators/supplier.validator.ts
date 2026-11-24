import { z } from 'zod';
import { SUPPLIER_STATUSES } from '../models/supplier.model.js';
import { objectIdSchema } from './product.validator.js';

const gstNumberSchema = z
  .string()
  .trim()
  .toUpperCase()
  .max(20)
  .refine(
    (val) => val === '' || /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/.test(val),
    {
      message: 'Invalid GST identification number format (expected 15-character GSTIN)',
    }
  );

export const createSupplierSchema = z.object({
  params: z.object({
    shopId: objectIdSchema,
  }),
  body: z
    .object({
      name: z.string().trim().min(1, 'Supplier name is required').max(150),
      phone: z.string().trim().max(20).optional(),
      email: z.string().trim().email('Invalid email address').max(150).optional(),
      address: z.string().trim().max(500).optional(),
      gstNumber: gstNumberSchema.optional(),
      notes: z.string().trim().max(1000).optional(),
    })
    .strict(),
});

export const updateSupplierSchema = z.object({
  params: z.object({
    shopId: objectIdSchema,
    supplierId: objectIdSchema,
  }),
  body: z
    .object({
      name: z.string().trim().min(1, 'Supplier name cannot be empty').max(150).optional(),
      phone: z.string().trim().max(20).optional(),
      email: z.string().trim().email('Invalid email address').max(150).optional(),
      address: z.string().trim().max(500).optional(),
      gstNumber: gstNumberSchema.optional(),
      notes: z.string().trim().max(1000).optional(),
      status: z.enum(SUPPLIER_STATUSES).optional(),
    })
    .strict()
    .refine((data) => Object.keys(data).length > 0, {
      message: 'At least one field must be provided for update',
    }),
});

export const supplierIdParamSchema = z.object({
  params: z.object({
    shopId: objectIdSchema,
    supplierId: objectIdSchema,
  }),
});

export const listSuppliersQuerySchema = z.object({
  params: z.object({
    shopId: objectIdSchema,
  }),
  query: z
    .object({
      search: z.string().trim().optional(),
      status: z.enum(SUPPLIER_STATUSES).optional(),
      page: z.coerce.number().int().min(1).default(1),
      limit: z.coerce.number().int().min(1).max(100).default(50),
    })
    .optional(),
});

export type CreateSupplierInput = z.infer<typeof createSupplierSchema>['body'];
export type UpdateSupplierInput = z.infer<typeof updateSupplierSchema>['body'];
export type ListSuppliersQuery = z.infer<typeof listSuppliersQuerySchema>['query'];
