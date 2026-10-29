import type { Request, Response, NextFunction } from 'express';
import { hasPermission, type Permission } from '../config/permissions.js';
import { sendError } from '../types/api.js';

export const authorize = (permission: Permission) => {
  return (req: Request, res: Response, next: NextFunction): void => {
    const membership = req.membership;

    if (!membership) {
      sendError(res, 'Shop context required', 403);
      return;
    }

    if (!hasPermission(membership.role, permission)) {
      sendError(res, 'You do not have permission to perform this action', 403);
      return;
    }

    next();
  };
};
