import type { Response } from 'express';

export interface ApiResponse<T = unknown> {
  success: boolean;
  message?: string;
  data?: T;
  error?: string;
}

export const sendSuccess = <T>(
  res: Response,
  data: T,
  message?: string,
  statusCode = 200
): void => {
  const body: ApiResponse<T> = { success: true, data };
  if (message) body.message = message;
  res.status(statusCode).json(body);
};

export const sendError = (
  res: Response,
  error: string,
  statusCode = 500,
  message?: string
): void => {
  const body: ApiResponse<never> = { success: false, error };
  if (message) body.message = message;
  res.status(statusCode).json(body);
};
