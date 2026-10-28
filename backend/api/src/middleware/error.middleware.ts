import type { Request, Response, NextFunction } from 'express';
import { sendError } from '../types/api.js';

export const errorHandler = (
  err: Error,
  _req: Request,
  res: Response,
  _next: NextFunction
): void => {
  const isDev = process.env.NODE_ENV === 'development';
  const statusCode = res.statusCode !== 200 ? res.statusCode : 500;

  console.error(`[Error] ${err.message}`);
  if (isDev) console.error(err.stack);

  sendError(
    res,
    isDev ? err.message : 'An unexpected error occurred',
    statusCode,
    isDev && err.stack ? err.stack : undefined
  );
};

export const notFoundHandler = (
  req: Request,
  res: Response,
  _next: NextFunction
): void => {
  res.status(404);
  sendError(
    res,
    `Route not found: ${req.method} ${req.originalUrl}`,
    404
  );
};
