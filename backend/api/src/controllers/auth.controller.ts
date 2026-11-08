import type { Request, Response, NextFunction } from 'express';
import { sendSuccess, sendError } from '../types/api.js';
import * as AuthService from '../services/auth.service.js';

const COOKIE_NAME = 'sd_refresh';
const isProduction = process.env.NODE_ENV === 'production';

const COOKIE_OPTIONS = {
  httpOnly: true,
  secure: isProduction,
  sameSite: (process.env.COOKIE_SAME_SITE === 'none'
    ? 'none'
    : 'strict') as 'none' | 'strict',
  maxAge: 7 * 24 * 60 * 60 * 1000,
  path: '/api/v1/auth',
};

export const register = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const result = await AuthService.registerUser(req.body);
    res.cookie(COOKIE_NAME, result.refreshToken, COOKIE_OPTIONS);
    sendSuccess(res, { user: result.user, shop: result.shop, accessToken: result.accessToken }, 'Registration successful', 201);
  } catch (error: unknown) {
    const err = error as NodeJS.ErrnoException;
    if (err.code === 'DUPLICATE_EMAIL') {
      sendError(res, 'An account with this email already exists', 409);
      return;
    }
    next(error);
  }
};

export const login = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const result = await AuthService.loginUser(req.body);
    res.cookie(COOKIE_NAME, result.refreshToken, COOKIE_OPTIONS);
    sendSuccess(res, {
      user: result.user,
      shops: result.shops,
      accessToken: result.accessToken,
    });
  } catch (error: unknown) {
    const err = error as Error;
    if (err.message === 'Invalid email or password') {
      sendError(res, 'Invalid email or password', 401);
      return;
    }
    next(error);
  }
};

export const refresh = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const rawToken =
      (req.cookies as Record<string, string> | undefined)?.[COOKIE_NAME] ??
      (req.body as Record<string, string> | undefined)?.refreshToken;

    if (!rawToken) {
      sendError(res, 'Refresh token required', 401);
      return;
    }

    const result = await AuthService.refreshTokens(rawToken);
    res.cookie(COOKIE_NAME, result.refreshToken, COOKIE_OPTIONS);
    sendSuccess(res, { accessToken: result.accessToken });
  } catch (error: unknown) {
    const err = error as NodeJS.ErrnoException;
    if (err.code === 'TOKEN_REUSE_DETECTED') {
      res.clearCookie(COOKIE_NAME, {
        httpOnly: COOKIE_OPTIONS.httpOnly,
        secure: COOKIE_OPTIONS.secure,
        sameSite: COOKIE_OPTIONS.sameSite,
        path: COOKIE_OPTIONS.path,
      });
      sendError(res, 'Refresh token reuse detected. All sessions revoked.', 401);
      return;
    }
    if (err.code === 'INVALID_REFRESH_TOKEN') {
      res.clearCookie(COOKIE_NAME, {
        httpOnly: COOKIE_OPTIONS.httpOnly,
        secure: COOKIE_OPTIONS.secure,
        sameSite: COOKIE_OPTIONS.sameSite,
        path: COOKIE_OPTIONS.path,
      });
      sendError(res, 'Invalid or expired refresh token', 401);
      return;
    }
    next(error);
  }
};

export const logout = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const rawToken =
      (req.cookies as Record<string, string> | undefined)?.[COOKIE_NAME] ??
      (req.body as Record<string, string> | undefined)?.refreshToken;

    if (rawToken) {
      await AuthService.logoutSession(rawToken);
    }

    res.clearCookie(COOKIE_NAME, {
      httpOnly: COOKIE_OPTIONS.httpOnly,
      secure: COOKIE_OPTIONS.secure,
      sameSite: COOKIE_OPTIONS.sameSite,
      path: COOKIE_OPTIONS.path,
    });
    sendSuccess(res, null, 'Logged out successfully');
  } catch (error) {
    next(error);
  }
};

export const me = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const result = await AuthService.getMe(String(req.user!._id));
    sendSuccess(res, result);
  } catch (error) {
    next(error);
  }
};
