import { z } from 'zod';
import { PRODUCT_UNITS } from '../models/product.model.js';

export const objectIdSchema = z
  .string()
  .regex(/^[0-9a-fA-F]{24}$/, 'Invalid ObjectId format');

export const variantInputSchema = z
  .object({
    name: z.string().trim().min(1, 'Variant name is required').max(150),
    sku: z
      .string()
      .trim()
      .toUpperCase()
      .min(1)
      .max(50)
      .optional(),
    barcode: z.string().trim().min(1).max(100).optional(),
    costPrice: z
      .number()
      .int('Cost price must be an integer in paise')
      .min(0, 'Cost price cannot be negative')
      .default(0),
    sellingPrice: z
      .number()
      .int('Selling price must be an integer in paise')
      .min(0, 'Selling price cannot be negative'),
    attributes: z.record(z.string().trim().min(1), z.string().trim()).optional(),
    status: z.enum(['active', 'inactive']).default('active'),
    openingQuantity: z
      .number()
      .int('Opening quantity must be an integer')
      .min(0, 'Opening quantity cannot be negative')
      .default(0),
  })
  .strict();

export const createProductSchema = z.object({
  params: z.object({
    shopId: objectIdSchema,
  }),
  body: z
    .object({
      name: z.string().trim().min(1, 'Product name is required').max(200),
      sku: z
        .string()
        .trim()
        .toUpperCase()
        .min(1)
        .max(50)
        .optional(),
      barcode: z.string().trim().min(1).max(100).optional(),
      category: z.string().trim().max(100).optional(),
      brand: z.string().trim().max(100).optional(),
      description: z.string().trim().max(1000).optional(),
      unit: z.enum(PRODUCT_UNITS).default('pcs'),
      costPrice: z
        .number()
        .int('Cost price must be an integer in paise')
        .min(0, 'Cost price cannot be negative')
        .default(0),
      sellingPrice: z
        .number()
        .int('Selling price must be an integer in paise')
        .min(0, 'Selling price cannot be negative')
        .optional(),
      taxRate: z
        .number()
        .min(0, 'Tax rate cannot be negative')
        .max(100, 'Tax rate cannot exceed 100')
        .default(0),
      hasVariants: z.boolean().default(false),
      variants: z.array(variantInputSchema).optional(),
      lowStockThreshold: z
        .number()
        .int('Low stock threshold must be an integer')
        .min(0, 'Low stock threshold cannot be negative')
        .default(5),
      openingQuantity: z
        .number()
        .int('Opening quantity must be an integer')
        .min(0, 'Opening quantity cannot be negative')
        .default(0),
    })
    .strict()
    .superRefine((data, ctx) => {
      if (data.hasVariants) {
        if (!data.variants || data.variants.length === 0) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: 'Products with variants must have at least one variant',
            path: ['variants'],
          });
        }
      } else {
        if (data.variants && data.variants.length > 0) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: 'Variants cannot be provided for products without variants',
            path: ['variants'],
          });
        }
        if (data.sellingPrice === undefined) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: 'Selling price is required for products without variants',
            path: ['sellingPrice'],
          });
        }
      }
    }),
});

export const updateProductSchema = z.object({
  params: z.object({
    shopId: objectIdSchema,
    productId: objectIdSchema,
  }),
  body: z
    .object({
      name: z.string().trim().min(1).max(200).optional(),
      sku: z
        .string()
        .trim()
        .toUpperCase()
        .min(1)
        .max(50)
        .optional(),
      barcode: z.string().trim().min(1).max(100).nullable().optional(),
      category: z.string().trim().max(100).nullable().optional(),
      brand: z.string().trim().max(100).nullable().optional(),
      description: z.string().trim().max(1000).nullable().optional(),
      unit: z.enum(PRODUCT_UNITS).optional(),
      costPrice: z
        .number()
        .int('Cost price must be an integer in paise')
        .min(0, 'Cost price cannot be negative')
        .optional(),
      sellingPrice: z
        .number()
        .int('Selling price must be an integer in paise')
        .min(0, 'Selling price cannot be negative')
        .optional(),
      taxRate: z
        .number()
        .min(0, 'Tax rate cannot be negative')
        .max(100, 'Tax rate cannot exceed 100')
        .optional(),
      status: z.enum(['active', 'inactive']).optional(),
      lowStockThreshold: z
        .number()
        .int('Low stock threshold must be an integer')
        .min(0, 'Low stock threshold cannot be negative')
        .optional(),
    })
    .strict()
    .refine((data) => Object.keys(data).length > 0, {
      message: 'At least one field must be provided for update',
    }),
});

export const addVariantSchema = z.object({
  params: z.object({
    shopId: objectIdSchema,
    productId: objectIdSchema,
  }),
  body: variantInputSchema,
});

export const updateVariantSchema = z.object({
  params: z.object({
    shopId: objectIdSchema,
    productId: objectIdSchema,
    variantId: objectIdSchema,
  }),
  body: z
    .object({
      name: z.string().trim().min(1).max(150).optional(),
      sku: z
        .string()
        .trim()
        .toUpperCase()
        .min(1)
        .max(50)
        .optional(),
      barcode: z.string().trim().min(1).max(100).nullable().optional(),
      costPrice: z
        .number()
        .int('Cost price must be an integer in paise')
        .min(0, 'Cost price cannot be negative')
        .optional(),
      sellingPrice: z
        .number()
        .int('Selling price must be an integer in paise')
        .min(0, 'Selling price cannot be negative')
        .optional(),
      attributes: z.record(z.string().trim().min(1), z.string().trim()).optional(),
      status: z.enum(['active', 'inactive']).optional(),
    })
    .strict()
    .refine((data) => Object.keys(data).length > 0, {
      message: 'At least one field must be provided for variant update',
    }),
});

export const productIdParamSchema = z.object({
  params: z.object({
    shopId: objectIdSchema,
    productId: objectIdSchema,
  }),
});

export const variantIdParamSchema = z.object({
  params: z.object({
    shopId: objectIdSchema,
    productId: objectIdSchema,
    variantId: objectIdSchema,
  }),
});

export const listProductsQuerySchema = z.object({
  params: z.object({
    shopId: objectIdSchema,
  }),
  query: z
    .object({
      status: z.enum(['active', 'inactive', 'archived', 'all']).default('active'),
      category: z.string().trim().optional(),
      brand: z.string().trim().optional(),
      search: z.string().trim().optional(),
      hasVariants: z
        .enum(['true', 'false'])
        .transform((v) => v === 'true')
        .optional(),
      page: z.coerce.number().int().min(1).default(1),
      limit: z.coerce.number().int().min(1).max(100).default(20),
    })
    .optional(),
});

export type CreateProductInput = z.infer<typeof createProductSchema>['body'];
export type UpdateProductInput = z.infer<typeof updateProductSchema>['body'];
export type VariantInput = z.infer<typeof variantInputSchema>;
export type AddVariantInput = z.infer<typeof addVariantSchema>['body'];
export type UpdateVariantInput = z.infer<typeof updateVariantSchema>['body'];
export type ListProductsQuery = z.infer<typeof listProductsQuerySchema>['query'];
