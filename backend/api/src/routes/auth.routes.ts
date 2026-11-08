import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { validate } from '../middleware/validate.middleware.js';
import { authenticate } from '../middleware/auth.middleware.js';
import { register, login, refresh, logout, me } from '../controllers/auth.controller.js';
import { registerSchema, loginSchema, refreshSchema } from '../validators/auth.validator.js';
import { requireTrustedOrigin } from '../middleware/trustedOrigin.middleware.js';

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  message: { success: false, error: 'Too many requests, please try again later' },
  standardHeaders: true,
  legacyHeaders: false,
});

const router = Router();

router.post('/register', authLimiter, validate(registerSchema), register);
router.post('/login', authLimiter, validate(loginSchema), login);
router.post('/refresh', requireTrustedOrigin, validate(refreshSchema), refresh);
router.post('/logout', requireTrustedOrigin, logout);
router.get('/me', authenticate, me);

export default router;
