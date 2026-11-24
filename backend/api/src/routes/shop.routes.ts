import { Router } from 'express';
import { authenticate } from '../middleware/auth.middleware.js';
import { requireShopAccess } from '../middleware/tenant.middleware.js';
import { authorize } from '../middleware/authorize.middleware.js';
import { validate } from '../middleware/validate.middleware.js';
import {
  createShopSchema,
  updateShopSchema,
  shopIdParamSchema,
  addMemberSchema,
  updateMemberSchema,
  memberIdParamSchema,
} from '../validators/shop.validator.js';
import {
  listShops,
  createShop,
  getShop,
  updateShop,
  listMembers,
  addMember,
  updateMember,
  removeMember,
} from '../controllers/shop.controller.js';
import productRoutes from './product.routes.js';
import inventoryRoutes from './inventory.routes.js';
import supplierRoutes from './supplier.routes.js';
import purchaseRoutes from './purchase.routes.js';

const router = Router();

router.use(authenticate);

router.get('/', listShops);
router.post('/', validate(createShopSchema), createShop);

router.get(
  '/:shopId',
  validate(shopIdParamSchema),
  requireShopAccess,
  authorize('shop:view'),
  getShop
);

router.patch(
  '/:shopId',
  validate(updateShopSchema),
  requireShopAccess,
  authorize('shop:settings:update'),
  updateShop
);

router.get(
  '/:shopId/members',
  validate(shopIdParamSchema),
  requireShopAccess,
  authorize('members:view'),
  listMembers
);

router.post(
  '/:shopId/members',
  validate(addMemberSchema),
  requireShopAccess,
  authorize('members:add'),
  addMember
);

router.patch(
  '/:shopId/members/:memberId',
  validate(updateMemberSchema),
  requireShopAccess,
  authorize('members:update'),
  updateMember
);

router.delete(
  '/:shopId/members/:memberId',
  validate(memberIdParamSchema),
  requireShopAccess,
  authorize('members:remove'),
  removeMember
);

// Nested Product, Inventory, Supplier & Purchase Routes
router.use('/:shopId/products', productRoutes);
router.use('/:shopId/inventory', inventoryRoutes);
router.use('/:shopId/suppliers', supplierRoutes);
router.use('/:shopId/purchases', purchaseRoutes);

export default router;
