import type { Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { sendError } from '../types/api.js';

export const validate = (schema: z.ZodObject<z.ZodRawShape>) => {
  return (req: Request, res: Response, next: NextFunction): void => {
    const toValidate: Record<string, unknown> = {};

    if (schema.shape.body) toValidate.body = req.body;
    if (schema.shape.params) toValidate.params = req.params;
    if (schema.shape.query) toValidate.query = req.query;

    const result = schema.safeParse(toValidate);

    if (!result.success) {
      const errors = result.error.flatten();
      sendError(res, 'Validation failed', 400, JSON.stringify(errors));
      return;
    }

    if (result.data.body) req.body = result.data.body as Record<string, unknown>;
    if (result.data.params) req.params = result.data.params as Record<string, string>;
    if (result.data.query) {
      Object.defineProperty(req, 'query', {
        value: result.data.query,
        writable: true,
        configurable: true,
        enumerable: true,
      });
    }

    next();
  };
};
