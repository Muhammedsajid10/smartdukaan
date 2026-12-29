import type { Request, Response, NextFunction } from 'express';
import { sendSuccess, sendError } from '../types/api.js';
import { serializePurchaseResponse } from '../utils/purchase-response.js';
import * as PurchaseService from '../services/purchase.service.js';
import * as PurchaseAttachmentService from '../services/purchase-attachment.service.js';

/**
 * Map known Purchase domain error codes to HTTP status codes.
 */
function handlePurchaseError(
  error: unknown,
  res: Response,
  next: NextFunction
): void {
  const err = error as NodeJS.ErrnoException;
  const anyErr = error as any;

  // Handle MongoDB transaction conflicts, WriteConflict, VersionError, and TransientTransactionError
  const isTransactionConflict =
    anyErr?.name === 'VersionError' ||
    anyErr?.code === 112 ||
    anyErr?.codeName === 'WriteConflict' ||
    anyErr?.hasErrorLabel?.('TransientTransactionError') ||
    (Array.isArray(anyErr?.errorLabels) && anyErr.errorLabels.includes('TransientTransactionError'));

  if (isTransactionConflict) {
    sendError(
      res,
      'The purchase or stock was modified concurrently by another operation. Please retry.',
      409
    );
    return;
  }

  const errorCode = (err as any)?.code || (err as any)?.message;

  switch (errorCode) {
    case 'INVALID_DATE_RANGE':
      sendError(res, err.message || 'Invalid date range', 400);
      return;

    case 'PURCHASE_NOT_FOUND':
    case 'PRODUCT_NOT_FOUND':
    case 'SUPPLIER_NOT_FOUND':
    case 'VARIANT_NOT_FOUND':
    case 'INVENTORY_NOT_FOUND':
    case 'ATTACHMENT_NOT_FOUND':
      sendError(res, err.message || 'Resource not found', 404);
      return;

    case 'SUPPLIER_INACTIVE':
    case 'PRODUCT_ARCHIVED':
    case 'INVALID_VARIANT':
    case 'INVALID_QUANTITY':
    case 'INVALID_UNIT_COST':
    case 'INVALID_DISCOUNT':
    case 'DISCOUNT_EXCEEDS_LINE_AMOUNT':
    case 'PURCHASE_HAS_NO_ITEMS':
    case 'INVALID_PAYMENT_AMOUNT':
    case 'PURCHASE_ITEM_NOT_FOUND':
    case 'EMPTY_FILE':
    case 'FILE_TOO_LARGE':
    case 'INVALID_FILE_SIGNATURE':
    case 'MIME_TYPE_MISMATCH':
      sendError(res, err.message, 422);
      return;

    case 'PURCHASE_CANNOT_BE_EDITED':
    case 'INVALID_STATUS_TRANSITION':
    case 'PURCHASE_NOT_CONFIRMED':
    case 'PURCHASE_ALREADY_CANCELLED':
    case 'PURCHASE_ALREADY_RECEIVED':
    case 'CANNOT_CANCEL_AFTER_RECEIVE':
    case 'CANNOT_CANCEL_PAID_PURCHASE':
    case 'PURCHASE_CANCELLED':
    case 'PAYMENT_ALREADY_RECORDED':
    case 'CONCURRENT_MODIFICATION':
    case 'RECEIVE_EXCEEDS_ORDER':
    case 'IDEMPOTENCY_KEY_REUSE_PAYLOAD_MISMATCH':
    case 'MAX_ATTACHMENTS_EXCEEDED':
    case 'ATTACHMENT_CAPACITY_BLOCKED':
    case 'ATTACHMENT_ALREADY_DELETING':
      sendError(res, err.message, 409);
      return;

    case 'STORAGE_DELETION_FAILED':
    case 'ATTACHMENT_FAILED':
      sendError(res, err.message || 'Attachment storage error', 500);
      return;

    case 'INSUFFICIENT_PERMISSIONS':
      sendError(res, err.message || 'You do not have permission to perform this action', 403);
      return;

    default:
      next(error);
  }
}

/**
 * POST /shops/:shopId/purchases
 * Create a new purchase draft.
 */
export const createPurchase = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const shopId = String(req.params.shopId);
    const userId = String(req.user!._id);
    const result = await PurchaseService.createPurchase(shopId, userId, req.body);
    sendSuccess(res, serializePurchaseResponse(result), 'Purchase draft created successfully', 201);
  } catch (error: unknown) {
    handlePurchaseError(error, res, next);
  }
};

/**
 * GET /shops/:shopId/purchases
 * List purchases for a shop with filtering and pagination.
 */
export const listPurchases = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const shopId = String(req.params.shopId);
    const result = await PurchaseService.listPurchases(shopId, req.query as any, req.shop?.timezone);
    sendSuccess(res, serializePurchaseResponse(result));
  } catch (error: unknown) {
    handlePurchaseError(error, res, next);
  }
};

/**
 * GET /shops/:shopId/purchases/:purchaseId
 * Get purchase details by ID.
 */
export const getPurchase = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const shopId = String(req.params.shopId);
    const purchaseId = String(req.params.purchaseId);
    const result = await PurchaseService.getPurchase(shopId, purchaseId);
    sendSuccess(res, serializePurchaseResponse(result));
  } catch (error: unknown) {
    handlePurchaseError(error, res, next);
  }
};

/**
 * PATCH /shops/:shopId/purchases/:purchaseId
 * Update an existing draft purchase.
 */
export const updatePurchase = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const shopId = String(req.params.shopId);
    const purchaseId = String(req.params.purchaseId);
    const userId = String(req.user!._id);
    const result = await PurchaseService.updatePurchase(
      shopId,
      purchaseId,
      userId,
      req.body
    );
    sendSuccess(res, serializePurchaseResponse(result), 'Purchase updated successfully');
  } catch (error: unknown) {
    handlePurchaseError(error, res, next);
  }
};

/**
 * POST /shops/:shopId/purchases/:purchaseId/confirm
 * Confirm a draft purchase.
 */
export const confirmPurchase = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const shopId = String(req.params.shopId);
    const purchaseId = String(req.params.purchaseId);
    const userId = String(req.user!._id);
    const result = await PurchaseService.confirmPurchase(shopId, purchaseId, userId);
    sendSuccess(res, serializePurchaseResponse(result), 'Purchase confirmed successfully');
  } catch (error: unknown) {
    handlePurchaseError(error, res, next);
  }
};

/**
 * POST /shops/:shopId/purchases/:purchaseId/cancel
 * Cancel a draft or confirmed purchase.
 */
export const cancelPurchase = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const shopId = String(req.params.shopId);
    const purchaseId = String(req.params.purchaseId);
    const userId = String(req.user!._id);
    const userRole = req.membership!.role;
    const result = await PurchaseService.cancelPurchase(
      shopId,
      purchaseId,
      userId,
      userRole
    );
    sendSuccess(res, serializePurchaseResponse(result), 'Purchase cancelled successfully');
  } catch (error: unknown) {
    handlePurchaseError(error, res, next);
  }
};

/**
 * POST /shops/:shopId/purchases/:purchaseId/pay
 * Record full payment for a purchase.
 */
export const recordPayment = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const shopId = String(req.params.shopId);
    const purchaseId = String(req.params.purchaseId);
    const userId = String(req.user!._id);
    const result = await PurchaseService.recordPayment(
      shopId,
      purchaseId,
      userId,
      req.body
    );
    sendSuccess(res, serializePurchaseResponse(result), 'Payment recorded successfully');
  } catch (error: unknown) {
    handlePurchaseError(error, res, next);
  }
};

/**
 * POST /shops/:shopId/purchases/:purchaseId/receive
 * Receive stock for a confirmed purchase and update inventory.
 *
 * Note on idempotency:
 * Receiving notes are excluded from the canonical idempotency payload hash.
 * A retry with the same key and identical items/quantities returns the original receipt.
 * New notes in a retry request do not overwrite previously saved receipt notes.
 */
export const receivePurchase = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const shopId = String(req.params.shopId);
    const purchaseId = String(req.params.purchaseId);
    const userId = String(req.user!._id);
    const result = await PurchaseService.receivePurchase(
      shopId,
      purchaseId,
      userId,
      req.body
    );
    sendSuccess(
      res,
      serializePurchaseResponse(result),
      result.isIdempotentReplay
        ? 'Stock receiving replayed successfully (idempotent)'
        : 'Stock received and inventory updated successfully',
      200
    );
  } catch (error: unknown) {
    handlePurchaseError(error, res, next);
  }
};

/**
 * GET /shops/:shopId/purchases/:purchaseId/receipts
 * List all receiving receipts recorded against a purchase.
 */
export const listPurchaseReceipts = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const shopId = String(req.params.shopId);
    const purchaseId = String(req.params.purchaseId);
    const result = await PurchaseService.listPurchaseReceipts(shopId, purchaseId);
    sendSuccess(res, result);
  } catch (error: unknown) {
    handlePurchaseError(error, res, next);
  }
};

/**
 * POST /shops/:shopId/purchases/:purchaseId/attachments
 * Upload a document/bill attachment to Cloudflare R2 and link it to the purchase.
 */
export const uploadAttachment = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const shopId = String(req.params.shopId);
    const purchaseId = String(req.params.purchaseId);
    const userId = String(req.user!._id);
    const category = req.body?.category;

    if (!req.file) {
      sendError(res, 'A file must be provided for upload', 422);
      return;
    }

    const result = await PurchaseAttachmentService.uploadPurchaseAttachment({
      shopId,
      purchaseId,
      userId,
      file: req.file,
      category,
    });

    sendSuccess(res, result, 'Attachment uploaded successfully', 201);
  } catch (error: unknown) {
    handlePurchaseError(error, res, next);
  }
};

/**
 * GET /shops/:shopId/purchases/:purchaseId/attachments
 * List all active attachments for a purchase.
 */
export const listAttachments = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const shopId = String(req.params.shopId);
    const purchaseId = String(req.params.purchaseId);

    const result = await PurchaseAttachmentService.listPurchaseAttachments(shopId, purchaseId);
    sendSuccess(res, result);
  } catch (error: unknown) {
    handlePurchaseError(error, res, next);
  }
};

/**
 * GET /shops/:shopId/purchases/:purchaseId/attachments/:attachmentId/download
 * Generate a short-lived presigned download URL (60s) for an attachment.
 */
export const getAttachmentDownloadUrl = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const shopId = String(req.params.shopId);
    const purchaseId = String(req.params.purchaseId);
    const attachmentId = String(req.params.attachmentId);

    const result = await PurchaseAttachmentService.getAttachmentDownloadUrl(
      shopId,
      purchaseId,
      attachmentId
    );
    sendSuccess(res, result);
  } catch (error: unknown) {
    handlePurchaseError(error, res, next);
  }
};

/**
 * DELETE /shops/:shopId/purchases/:purchaseId/attachments/:attachmentId
 * Safely delete an attachment in two phases (DB soft mark -> R2 delete -> DB pull).
 */
export const deleteAttachment = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const shopId = String(req.params.shopId);
    const purchaseId = String(req.params.purchaseId);
    const attachmentId = String(req.params.attachmentId);
    const userId = String(req.user!._id);

    const result = await PurchaseAttachmentService.deletePurchaseAttachment(
      shopId,
      purchaseId,
      attachmentId,
      userId
    );
    sendSuccess(res, result, 'Attachment deleted successfully');
  } catch (error: unknown) {
    handlePurchaseError(error, res, next);
  }
};
