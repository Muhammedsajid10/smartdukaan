import type { Request, Response, NextFunction } from 'express';
import mongoose from 'mongoose';
import { ShopMembership } from '../models/shop-membership.model.js';
import { Shop } from '../models/shop.model.js';
import { sendError } from '../types/api.js';

export const requireShopAccess = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  const shopId = String(req.params.shopId);

  if (!shopId || !mongoose.Types.ObjectId.isValid(shopId)) {
    sendError(res, 'Invalid shop identifier', 400);
    return;
  }

  if (!req.user) {
    sendError(res, 'Authentication required', 401);
    return;
  }

  const shop = await Shop.findById(shopId);
  if (!shop || shop.status !== 'active') {
    sendError(res, 'Shop not found', 404);
    return;
  }

  const membership = await ShopMembership.findOne({
    userId: req.user._id,
    shopId: shop._id,
    status: 'active',
  });

  if (!membership) {
    sendError(res, 'Access denied', 403);
    return;
  }

  req.shop = shop;
  req.membership = membership;
  next();
};
