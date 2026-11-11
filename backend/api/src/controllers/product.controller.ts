import type { Request, Response, NextFunction } from 'express';
import { sendSuccess, sendError } from '../types/api.js';
import * as ProductService from '../services/product.service.js';

/**
 * Map known Product domain errors to corresponding HTTP status codes.
 */
function handleProductError(
  error: unknown,
  res: Response,
  next: NextFunction
): void {
  const err = error as NodeJS.ErrnoException;

  if (err.code === 'PRODUCT_NOT_FOUND') {
    sendError(res, err.message || 'Product not found', 404);
    return;
  }
  if (err.code === 'VARIANT_NOT_FOUND') {
    sendError(res, err.message || 'Variant not found', 404);
    return;
  }
  if (err.code === 'DUPLICATE_SKU') {
    sendError(
      res,
      err.message || 'A product or variant with this SKU already exists',
      409
    );
    return;
  }
  if (err.code === 'DUPLICATE_BARCODE') {
    sendError(
      res,
      err.message || 'A product or variant with this barcode already exists',
      409
    );
    return;
  }
  if (err.code === 'PRODUCT_ARCHIVED') {
    sendError(res, err.message || 'Cannot modify an archived product', 400);
    return;
  }
  if (err.code === 'CANNOT_ADD_VARIANT') {
    sendError(
      res,
      err.message || 'Cannot add variant to a product without variants',
      400
    );
    return;
  }

  next(error);
}

/**
 * POST /shops/:shopId/products
 * Create a new product.
 */
export const createProduct = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const shopId = String(req.params.shopId);
    const userId = String(req.user!._id);

    const product = await ProductService.createProduct(shopId, userId, req.body);
    sendSuccess(res, product, 'Product created successfully', 201);
  } catch (error: unknown) {
    handleProductError(error, res, next);
  }
};

/**
 * GET /shops/:shopId/products
 * List products for a shop with filtering and pagination.
 */
export const listProducts = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const shopId = String(req.params.shopId);
    const result = await ProductService.listProducts(shopId, req.query);
    sendSuccess(res, result);
  } catch (error: unknown) {
    next(error);
  }
};

/**
 * GET /shops/:shopId/products/:productId
 * Get a single product by ID with inventory summary.
 */
export const getProduct = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const shopId = String(req.params.shopId);
    const productId = String(req.params.productId);

    const result = await ProductService.getProduct(shopId, productId);
    sendSuccess(res, result);
  } catch (error: unknown) {
    handleProductError(error, res, next);
  }
};

/**
 * PATCH /shops/:shopId/products/:productId
 * Update product metadata.
 */
export const updateProduct = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const shopId = String(req.params.shopId);
    const productId = String(req.params.productId);
    const userId = String(req.user!._id);

    const product = await ProductService.updateProduct(
      shopId,
      productId,
      userId,
      req.body
    );
    sendSuccess(res, product, 'Product updated successfully');
  } catch (error: unknown) {
    handleProductError(error, res, next);
  }
};

/**
 * PATCH /shops/:shopId/products/:productId/archive
 * Archive a product (releases SKUs and barcodes, preserves stock movements).
 */
export const archiveProduct = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const shopId = String(req.params.shopId);
    const productId = String(req.params.productId);
    const userId = String(req.user!._id);

    const product = await ProductService.archiveProduct(shopId, productId, userId);
    sendSuccess(res, product, 'Product archived successfully');
  } catch (error: unknown) {
    handleProductError(error, res, next);
  }
};

/**
 * POST /shops/:shopId/products/:productId/variants
 * Add a new variant to an existing variant-enabled product.
 */
export const addVariant = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const shopId = String(req.params.shopId);
    const productId = String(req.params.productId);
    const userId = String(req.user!._id);

    const product = await ProductService.addVariant(
      shopId,
      productId,
      userId,
      req.body
    );
    sendSuccess(res, product, 'Variant added successfully', 201);
  } catch (error: unknown) {
    handleProductError(error, res, next);
  }
};

/**
 * PATCH /shops/:shopId/products/:productId/variants/:variantId
 * Update a specific variant of a product.
 */
export const updateVariant = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const shopId = String(req.params.shopId);
    const productId = String(req.params.productId);
    const variantId = String(req.params.variantId);
    const userId = String(req.user!._id);

    const product = await ProductService.updateVariant(
      shopId,
      productId,
      variantId,
      userId,
      req.body
    );
    sendSuccess(res, product, 'Variant updated successfully');
  } catch (error: unknown) {
    handleProductError(error, res, next);
  }
};
