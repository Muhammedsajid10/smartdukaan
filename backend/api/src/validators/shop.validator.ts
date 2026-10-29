import { z } from 'zod';
import { ROLES } from '../config/permissions.js';

const objectIdSchema = z.string().regex(/^[0-9a-fA-F]{24}$/, 'Invalid ObjectId format');

export const createShopSchema = z.object({
  body: z.object({
    name: z.string().trim().min(2).max(100),
    phone: z.string().trim().optional(),
    email: z.string().email().optional(),
    address: z.string().trim().optional(),
    currency: z.string().length(3).default('INR'),
    timezone: z.string().default('Asia/Kolkata'),
  }),
});

export const updateShopSchema = z.object({
  body: z.object({
    name: z.string().trim().min(2).max(100).optional(),
    phone: z.string().trim().optional(),
    email: z.string().email().optional(),
    address: z.string().trim().optional(),
    currency: z.string().length(3).optional(),
    timezone: z.string().optional(),
  }),
  params: z.object({
    shopId: objectIdSchema,
  }),
});

export const shopIdParamSchema = z.object({
  params: z.object({
    shopId: objectIdSchema,
  }),
});

export const addMemberSchema = z.object({
  body: z.object({
    email: z.string().email().toLowerCase().trim(),
    role: z.enum(ROLES as [string, ...string[]]),
  }),
  params: z.object({
    shopId: objectIdSchema,
  }),
});

export const updateMemberSchema = z.object({
  body: z.object({
    role: z.enum(ROLES as [string, ...string[]]).optional(),
    status: z.enum(['active', 'suspended']).optional(),
  }),
  params: z.object({
    shopId: objectIdSchema,
    memberId: objectIdSchema,
  }),
});

export const memberIdParamSchema = z.object({
  params: z.object({
    shopId: objectIdSchema,
    memberId: objectIdSchema,
  }),
});

export type CreateShopInput = z.infer<typeof createShopSchema>['body'];
export type UpdateShopInput = z.infer<typeof updateShopSchema>['body'];
export type AddMemberInput = z.infer<typeof addMemberSchema>['body'];
export type UpdateMemberInput = z.infer<typeof updateMemberSchema>['body'];
