import type { Request, Response, NextFunction } from 'express';
import mongoose from 'mongoose';
import { sendSuccess } from '../types/api.js';

export const healthCheck = (
  _req: Request,
  res: Response,
  _next: NextFunction
): void => {
  const stateMap: Record<number, string> = {
    0: 'disconnected',
    1: 'connected',
    2: 'connecting',
    3: 'disconnecting',
  };

  const dbState = mongoose.connection.readyState;
  const dbStatus = stateMap[dbState] ?? 'unknown';

  sendSuccess(
    res,
    {
      database: dbStatus,
      environment: process.env.NODE_ENV ?? 'development',
      timestamp: new Date().toISOString(),
    },
    'SmartDukaan API is running'
  );
};
