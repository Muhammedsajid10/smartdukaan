import { Router } from 'express';
import { requireShopAccess } from '../middleware/tenant.middleware.js';
import { authorize } from '../middleware/authorize.middleware.js';
import { validate } from '../middleware/validate.middleware.js';
import {
  listInventoryQuerySchema,
  inventoryProductParamSchema,
  adjustStockSchema,
  listMovementsQuerySchema,
  lowStockAlertsQuerySchema,
} from '../validators/inventory.validator.js';
import {
  listInventory,
  getInventoryByProduct,
  adjustStock,
  listStockMovements,
  getLowStockAlerts,
} from '../controllers/inventory.controller.js';

const router = Router({ mergeParams: true });

// 1. Catalog inventory listing
router.get(
  '/',
  validate(listInventoryQuerySchema),
  requireShopAccess,
  authorize('inventory:view'),
  listInventory
);

// 2. Low-stock alerts (static path before /:productId)
router.get(
  '/alerts/low-stock',
  validate(lowStockAlertsQuerySchema),
  requireShopAccess,
  authorize('inventory:view'),
  getLowStockAlerts
);

// 3. Stock movement audit trail (static path before /:productId)
router.get(
  '/movements',
  validate(listMovementsQuerySchema),
  requireShopAccess,
  authorize('inventory:view'),
  listStockMovements
);

// 4. Manual stock adjustment (static path before /:productId)
router.post(
  '/adjust',
  validate(adjustStockSchema),
  requireShopAccess,
  authorize('inventory:adjust'),
  adjustStock
);

// 5. Product inventory details (dynamic parameter /:productId)
router.get(
  '/:productId',
  validate(inventoryProductParamSchema),
  requireShopAccess,
  authorize('inventory:view'),
  getInventoryByProduct
);

export default router;
