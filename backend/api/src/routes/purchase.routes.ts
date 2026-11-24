import { Router } from 'express';
import { requireShopAccess } from '../middleware/tenant.middleware.js';
import { authorize } from '../middleware/authorize.middleware.js';
import { validate } from '../middleware/validate.middleware.js';
import {
  createPurchaseSchema,
  updatePurchaseSchema,
  purchaseIdParamSchema,
  listPurchasesQuerySchema,
  payPurchaseSchema,
  receivePurchaseSchema,
  purchaseAttachmentParamSchema,
  uploadAttachmentSchema,
} from '../validators/purchase.validator.js';
import { parseSingleAttachment } from '../validators/attachment.validator.js';
import {
  createPurchase,
  listPurchases,
  getPurchase,
  updatePurchase,
  confirmPurchase,
  cancelPurchase,
  recordPayment,
  receivePurchase,
  listPurchaseReceipts,
  uploadAttachment,
  listAttachments,
  getAttachmentDownloadUrl,
  deleteAttachment,
} from '../controllers/purchase.controller.js';

const router = Router({ mergeParams: true });

// 1. List purchases
router.get(
  '/',
  validate(listPurchasesQuerySchema),
  requireShopAccess,
  authorize('purchases:view'),
  listPurchases
);

// 2. Create purchase draft
router.post(
  '/',
  validate(createPurchaseSchema),
  requireShopAccess,
  authorize('purchases:create'),
  createPurchase
);

// 3. Get purchase details
router.get(
  '/:purchaseId',
  validate(purchaseIdParamSchema),
  requireShopAccess,
  authorize('purchases:view'),
  getPurchase
);

// 4. Update draft purchase
router.patch(
  '/:purchaseId',
  validate(updatePurchaseSchema),
  requireShopAccess,
  authorize('purchases:edit'),
  updatePurchase
);

// 5. Confirm purchase draft
router.post(
  '/:purchaseId/confirm',
  validate(purchaseIdParamSchema),
  requireShopAccess,
  authorize('purchases:confirm'),
  confirmPurchase
);

// 6. Cancel purchase
router.post(
  '/:purchaseId/cancel',
  validate(purchaseIdParamSchema),
  requireShopAccess,
  authorize('purchases:cancel'),
  cancelPurchase
);

// 7. Record full payment
router.post(
  '/:purchaseId/pay',
  validate(payPurchaseSchema),
  requireShopAccess,
  authorize('purchases:pay'),
  recordPayment
);

// 8. Receive stock for purchase
router.post(
  '/:purchaseId/receive',
  validate(receivePurchaseSchema),
  requireShopAccess,
  authorize('purchases:receive'),
  receivePurchase
);

// 9. List receipts for purchase
router.get(
  '/:purchaseId/receipts',
  validate(purchaseIdParamSchema),
  requireShopAccess,
  authorize('purchases:view'),
  listPurchaseReceipts
);

// 10. Upload purchase attachment
router.post(
  '/:purchaseId/attachments',
  requireShopAccess,
  authorize('purchases:edit'),
  parseSingleAttachment,
  validate(uploadAttachmentSchema),
  uploadAttachment
);

// 11. List purchase attachments
router.get(
  '/:purchaseId/attachments',
  validate(purchaseIdParamSchema),
  requireShopAccess,
  authorize('purchases:view'),
  listAttachments
);

// 12. Get attachment presigned download URL
router.get(
  '/:purchaseId/attachments/:attachmentId/download',
  validate(purchaseAttachmentParamSchema),
  requireShopAccess,
  authorize('purchases:view'),
  getAttachmentDownloadUrl
);

// 13. Delete purchase attachment
router.delete(
  '/:purchaseId/attachments/:attachmentId',
  validate(purchaseAttachmentParamSchema),
  requireShopAccess,
  authorize('purchases:edit'),
  deleteAttachment
);

export default router;
