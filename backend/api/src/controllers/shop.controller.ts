import type { Request, Response, NextFunction } from 'express';
import { sendSuccess, sendError } from '../types/api.js';
import * as ShopService from '../services/shop.service.js';

export const listShops = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const shops = await ShopService.listShops(String(req.user!._id));
    sendSuccess(res, shops);
  } catch (error) {
    next(error);
  }
};

export const createShop = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const shop = await ShopService.createShop(String(req.user!._id), req.body);
    sendSuccess(res, shop, 'Shop created successfully', 201);
  } catch (error: unknown) {
    const err = error as NodeJS.ErrnoException;
    if (err.code === 'SHOP_LIMIT_EXCEEDED') {
      sendError(res, err.message, 403);
      return;
    }
    next(error);
  }
};

export const getShop = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const shop = await ShopService.getShop(String(req.params.shopId));
    sendSuccess(res, shop);
  } catch (error: unknown) {
    const err = error as Error;
    if (err.message === 'Shop not found') {
      sendError(res, 'Shop not found', 404);
      return;
    }
    next(error);
  }
};

export const updateShop = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const shop = await ShopService.updateShop(String(req.params.shopId), req.body);
    sendSuccess(res, shop, 'Shop updated successfully');
  } catch (error: unknown) {
    const err = error as Error;
    if (err.message === 'Shop not found') {
      sendError(res, 'Shop not found', 404);
      return;
    }
    next(error);
  }
};

export const listMembers = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const members = await ShopService.listMembers(String(req.params.shopId));
    sendSuccess(res, members);
  } catch (error) {
    next(error);
  }
};

export const addMember = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const member = await ShopService.addMember(
      String(req.params.shopId),
      req.body,
      req.membership!.role
    );
    sendSuccess(res, member, 'Member added successfully', 201);
  } catch (error: unknown) {
    const err = error as NodeJS.ErrnoException;
    if (err.code === 'FORBIDDEN_ROLE_ASSIGNMENT') {
      sendError(res, err.message, 403);
      return;
    }
    if (err.code === 'USER_NOT_FOUND') {
      sendError(res, err.message, 404);
      return;
    }
    if (err.code === 'ALREADY_MEMBER') {
      sendError(res, err.message, 409);
      return;
    }
    next(error);
  }
};

export const updateMember = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const member = await ShopService.updateMember(
      String(req.params.shopId),
      String(req.params.memberId),
      req.body,
      String(req.user!._id),
      req.membership!.role
    );
    sendSuccess(res, member, 'Member updated successfully');
  } catch (error: unknown) {
    const err = error as Error;
    if (
      err.message === 'Only an owner can modify another owner' ||
      err.message === 'Only an owner can promote a member to owner'
    ) {
      sendError(res, err.message, 403);
      return;
    }
    if (
      err.message === 'Member not found' ||
      err.message === 'Cannot demote the last active owner' ||
      err.message === 'You cannot modify your own membership'
    ) {
      sendError(res, err.message, 400);
      return;
    }
    next(error);
  }
};

export const removeMember = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    await ShopService.removeMember(
      String(req.params.shopId),
      String(req.params.memberId),
      String(req.user!._id),
      req.membership!.role
    );
    sendSuccess(res, null, 'Member removed successfully');
  } catch (error: unknown) {
    const err = error as Error;
    if (err.message === 'Only an owner can remove an owner') {
      sendError(res, err.message, 403);
      return;
    }
    if (
      err.message === 'Member not found' ||
      err.message === 'Cannot remove the last active owner' ||
      err.message === 'You cannot remove yourself from the shop'
    ) {
      sendError(res, err.message, 400);
      return;
    }
    next(error);
  }
};
