import type { Request, Response, NextFunction } from 'express';
import { sendSuccess, sendError } from '../types/api.js';
import * as SupplierService from '../services/supplier.service.js';

/**
 * Map known Supplier domain error codes to HTTP status codes.
 */
function handleSupplierError(
  error: unknown,
  res: Response,
  next: NextFunction
): void {
  const err = error as NodeJS.ErrnoException;

  if (err.code === 'SUPPLIER_NOT_FOUND') {
    sendError(res, err.message || 'Supplier not found', 404);
    return;
  }

  next(error);
}

/**
 * POST /shops/:shopId/suppliers
 * Create a new supplier.
 */
export const createSupplier = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const shopId = String(req.params.shopId);
    const userId = String(req.user!._id);
    const result = await SupplierService.createSupplier(shopId, userId, req.body);
    sendSuccess(res, result, 'Supplier created successfully', 201);
  } catch (error: unknown) {
    handleSupplierError(error, res, next);
  }
};

/**
 * GET /shops/:shopId/suppliers
 * List suppliers for a shop with filtering, search, and pagination.
 */
export const listSuppliers = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const shopId = String(req.params.shopId);
    const result = await SupplierService.listSuppliers(shopId, req.query as any);
    sendSuccess(res, result);
  } catch (error: unknown) {
    next(error);
  }
};

/**
 * GET /shops/:shopId/suppliers/:supplierId
 * Get supplier details by ID.
 */
export const getSupplier = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const shopId = String(req.params.shopId);
    const supplierId = String(req.params.supplierId);
    const result = await SupplierService.getSupplier(shopId, supplierId);
    sendSuccess(res, result);
  } catch (error: unknown) {
    handleSupplierError(error, res, next);
  }
};

/**
 * PATCH /shops/:shopId/suppliers/:supplierId
 * Update an existing supplier.
 */
export const updateSupplier = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const shopId = String(req.params.shopId);
    const supplierId = String(req.params.supplierId);
    const userId = String(req.user!._id);
    const result = await SupplierService.updateSupplier(
      shopId,
      supplierId,
      userId,
      req.body
    );
    sendSuccess(res, result, 'Supplier updated successfully');
  } catch (error: unknown) {
    handleSupplierError(error, res, next);
  }
};

/**
 * DELETE /shops/:shopId/suppliers/:supplierId
 * Soft-deactivate a supplier.
 */
export const deactivateSupplier = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const shopId = String(req.params.shopId);
    const supplierId = String(req.params.supplierId);
    const userId = String(req.user!._id);
    const result = await SupplierService.deactivateSupplier(shopId, supplierId, userId);
    sendSuccess(res, result, 'Supplier deactivated successfully');
  } catch (error: unknown) {
    handleSupplierError(error, res, next);
  }
};
