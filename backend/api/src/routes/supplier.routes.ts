import { Router } from 'express';
import { requireShopAccess } from '../middleware/tenant.middleware.js';
import { authorize } from '../middleware/authorize.middleware.js';
import { validate } from '../middleware/validate.middleware.js';
import {
  createSupplierSchema,
  updateSupplierSchema,
  supplierIdParamSchema,
  listSuppliersQuerySchema,
} from '../validators/supplier.validator.js';
import {
  createSupplier,
  listSuppliers,
  getSupplier,
  updateSupplier,
  deactivateSupplier,
} from '../controllers/supplier.controller.js';

const router = Router({ mergeParams: true });

// 1. List suppliers
router.get(
  '/',
  validate(listSuppliersQuerySchema),
  requireShopAccess,
  authorize('suppliers:view'),
  listSuppliers
);

// 2. Create supplier
router.post(
  '/',
  validate(createSupplierSchema),
  requireShopAccess,
  authorize('suppliers:manage'),
  createSupplier
);

// 3. Get supplier details
router.get(
  '/:supplierId',
  validate(supplierIdParamSchema),
  requireShopAccess,
  authorize('suppliers:view'),
  getSupplier
);

// 4. Update supplier
router.patch(
  '/:supplierId',
  validate(updateSupplierSchema),
  requireShopAccess,
  authorize('suppliers:manage'),
  updateSupplier
);

// 5. Deactivate supplier (soft-deactivate)
router.delete(
  '/:supplierId',
  validate(supplierIdParamSchema),
  requireShopAccess,
  authorize('suppliers:manage'),
  deactivateSupplier
);

export default router;
