import type { Request, Response, NextFunction } from 'express';
import { sendSuccess, sendError } from '../types/api.js';
import * as InventoryService from '../services/inventory.service.js';

/**
 * Map known Inventory domain error codes to HTTP status codes.
 * Unrecognised errors are forwarded to the global error handler via next(error).
 */
function handleInventoryError(
  error: unknown,
  res: Response,
  next: NextFunction
): void {
  const err = error as NodeJS.ErrnoException;

  switch (err.code) {
    case 'PRODUCT_NOT_FOUND':
      sendError(res, err.message || 'Product not found', 404);
      return;

    case 'INVENTORY_NOT_FOUND':
      sendError(res, err.message || 'Inventory record not found', 404);
      return;

    case 'VARIANT_NOT_FOUND':
      sendError(res, err.message || 'Variant not found', 404);
      return;

    case 'PRODUCT_ARCHIVED':
      sendError(res, err.message || 'Cannot adjust stock for an archived product', 400);
      return;

    case 'INVALID_ADJUSTMENT_TYPE':
      sendError(res, err.message || 'Invalid stock adjustment type', 400);
      return;

    case 'INVALID_VARIANT':
      sendError(res, err.message || 'Invalid variant specification', 400);
      return;

    case 'INSUFFICIENT_STOCK':
      sendError(res, err.message || 'Insufficient stock available for this adjustment', 409);
      return;

    case 'CONCURRENT_MODIFICATION':
      sendError(
        res,
        err.message || 'Stock was modified concurrently. Please retry.',
        409
      );
      return;

    default:
      next(error);
  }
}

/**
 * GET /shops/:shopId/inventory
 * List all inventory records for a shop with product/variant enrichment and pagination.
 */
export const listInventory = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const shopId = String(req.params.shopId);
    const result = await InventoryService.listInventory(shopId, req.query as any);
    sendSuccess(res, result);
  } catch (error: unknown) {
    next(error);
  }
};

/**
 * GET /shops/:shopId/inventory/:productId
 * Get the inventory snapshot for a specific product (root or per-variant records).
 */
export const getInventoryByProduct = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const shopId = String(req.params.shopId);
    const productId = String(req.params.productId);
    const result = await InventoryService.getInventoryByProduct(shopId, productId);
    sendSuccess(res, result);
  } catch (error: unknown) {
    handleInventoryError(error, res, next);
  }
};

/**
 * POST /shops/:shopId/inventory/adjust
 * Apply a manual stock adjustment (adjustment_in or adjustment_out).
 * shopId is sourced only from validated route params.
 * userId is sourced only from the authenticated request context.
 */
export const adjustStock = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const shopId = String(req.params.shopId);
    const userId = String(req.user!._id);
    const result = await InventoryService.adjustStock(shopId, userId, req.body);
    sendSuccess(res, result, 'Stock adjusted successfully');
  } catch (error: unknown) {
    handleInventoryError(error, res, next);
  }
};

/**
 * GET /shops/:shopId/inventory/movements
 * List the stock movement audit ledger with optional filters and pagination.
 */
export const listStockMovements = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const shopId = String(req.params.shopId);
    const result = await InventoryService.listStockMovements(shopId, req.query as any);
    sendSuccess(res, result);
  } catch (error: unknown) {
    next(error);
  }
};

/**
 * GET /shops/:shopId/inventory/alerts/low-stock
 * Return active products and variants whose availableQuantity <= lowStockThreshold.
 */
export const getLowStockAlerts = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const shopId = String(req.params.shopId);
    const page = req.query.page ? Number(req.query.page) : undefined;
    const limit = req.query.limit ? Number(req.query.limit) : undefined;
    const result = await InventoryService.getLowStockAlerts(shopId, { page, limit });
    sendSuccess(res, result);
  } catch (error: unknown) {
    next(error);
  }
};
