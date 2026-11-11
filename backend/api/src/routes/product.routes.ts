import { Router } from 'express';
import { requireShopAccess } from '../middleware/tenant.middleware.js';
import { authorize } from '../middleware/authorize.middleware.js';
import { validate } from '../middleware/validate.middleware.js';
import {
  createProductSchema,
  updateProductSchema,
  productIdParamSchema,
  addVariantSchema,
  updateVariantSchema,
  listProductsQuerySchema,
} from '../validators/product.validator.js';
import {
  createProduct,
  listProducts,
  getProduct,
  updateProduct,
  archiveProduct,
  addVariant,
  updateVariant,
} from '../controllers/product.controller.js';

const router = Router({ mergeParams: true });

// Collection routes
router.get(
  '/',
  validate(listProductsQuerySchema),
  requireShopAccess,
  authorize('inventory:view'),
  listProducts
);

router.post(
  '/',
  validate(createProductSchema),
  requireShopAccess,
  authorize('inventory:update'),
  createProduct
);

// Specific variant sub-resource routes
router.post(
  '/:productId/variants',
  validate(addVariantSchema),
  requireShopAccess,
  authorize('inventory:update'),
  addVariant
);

router.patch(
  '/:productId/variants/:variantId',
  validate(updateVariantSchema),
  requireShopAccess,
  authorize('inventory:update'),
  updateVariant
);

// Archive action route
router.patch(
  '/:productId/archive',
  validate(productIdParamSchema),
  requireShopAccess,
  authorize('inventory:update'),
  archiveProduct
);

// Individual product item routes
router.get(
  '/:productId',
  validate(productIdParamSchema),
  requireShopAccess,
  authorize('inventory:view'),
  getProduct
);

router.patch(
  '/:productId',
  validate(updateProductSchema),
  requireShopAccess,
  authorize('inventory:update'),
  updateProduct
);

export default router;
