import type { Request, Response, NextFunction } from 'express';
import { User } from '../models/user.model.js';
import { sendError } from '../types/api.js';
import { verifyAccessToken } from '../services/auth.service.js';

export const authenticate = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    sendError(res, 'Authentication required', 401);
    return;
  }

  const token = authHeader.slice(7);

  try {
    const payload = verifyAccessToken(token);
    const user = await User.findById(payload.sub);

    if (!user || user.status !== 'active') {
      sendError(res, 'Authentication required', 401);
      return;
    }

    req.user = user;
    next();
  } catch {
    sendError(res, 'Invalid or expired token', 401);
  }
};
