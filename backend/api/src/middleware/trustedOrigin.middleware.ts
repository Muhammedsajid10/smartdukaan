import type { Request, Response, NextFunction } from 'express';

export const requireTrustedOrigin = (
  req: Request,
  res: Response,
  next: NextFunction
): void => {
  const trustedOrigin = process.env.FRONTEND_URL ?? 'http://localhost:5173';
  const requestOrigin = req.get('Origin');

  if (requestOrigin !== trustedOrigin) {
    res.status(403).json({
      success: false,
      message: 'Untrusted request origin',
    });
    return;
  }

  next();
};