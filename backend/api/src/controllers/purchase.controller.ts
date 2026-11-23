import type { Request, Response, NextFunction } from 'express';
import { sendSuccess, sendError } from '../types/api.js';
import * as PurchaseService from '../services/purchase.service.js';

/**
 * Map known Purchase domain error codes to HTTP status codes.
 */
function handlePurchaseError(
  error: unknown,
  res: Response,
  next: NextFunction
): void {
  const err = error as NodeJS.ErrnoException;

  if ((error as any)?.name === 'VersionError') {
    sendError(res, 'The purchase was modified by another operation. Please retry.', 409);
    return;
  }

  switch (err.code) {
    case 'PURCHASE_NOT_FOUND':
    case 'PRODUCT_NOT_FOUND':
    case 'SUPPLIER_NOT_FOUND':
    case 'VARIANT_NOT_FOUND':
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
      sendError(res, err.message, 422);
      return;

    case 'PURCHASE_CANNOT_BE_EDITED':
    case 'INVALID_STATUS_TRANSITION':
    case 'PURCHASE_ALREADY_CANCELLED':
    case 'PURCHASE_ALREADY_RECEIVED':
    case 'CANNOT_CANCEL_AFTER_RECEIVE':
    case 'CANNOT_CANCEL_PAID_PURCHASE':
    case 'PURCHASE_CANCELLED':
    case 'PAYMENT_ALREADY_RECORDED':
    case 'CONCURRENT_MODIFICATION':
      sendError(res, err.message, 409);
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
    sendSuccess(res, result, 'Purchase draft created successfully', 201);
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
    const result = await PurchaseService.listPurchases(shopId, req.query as any);
    sendSuccess(res, result);
  } catch (error: unknown) {
    next(error);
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
    sendSuccess(res, result);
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
    sendSuccess(res, result, 'Purchase updated successfully');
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
    sendSuccess(res, result, 'Purchase confirmed successfully');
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
    sendSuccess(res, result, 'Purchase cancelled successfully');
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
    sendSuccess(res, result, 'Payment recorded successfully');
  } catch (error: unknown) {
    handlePurchaseError(error, res, next);
  }
};
