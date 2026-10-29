import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import crypto from 'crypto';
import mongoose from 'mongoose';
import { User, type IUser } from '../models/user.model.js';
import { Shop, type IShop } from '../models/shop.model.js';
import { ShopMembership } from '../models/shop-membership.model.js';
import { Session } from '../models/session.model.js';
import type { RegisterInput, LoginInput } from '../validators/auth.validator.js';

const BCRYPT_ROUNDS = process.env.NODE_ENV === 'test' ? 4 : 12;
const DUMMY_HASH = '$2a$12$e8Y5HqF6Bq3q4H0wT0u6e.V4HwE2j4gM0x6y7z8a9b0c1d2e3f4g5';

const generateSlug = (name: string): string => {
  return (
    name
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9\s-]/g, '')
      .replace(/\s+/g, '-')
      .replace(/-+/g, '-') +
    '-' +
    crypto.randomBytes(3).toString('hex')
  );
};

const signAccessToken = (userId: string): string => {
  const secret = process.env.JWT_ACCESS_SECRET;
  if (!secret) throw new Error('JWT_ACCESS_SECRET is not defined');
  return jwt.sign({ sub: userId }, secret, {
    expiresIn: (process.env.JWT_ACCESS_EXPIRES_IN ?? '15m') as jwt.SignOptions['expiresIn'],
  });
};

const signRefreshToken = (): { token: string; hash: string } => {
  const token = crypto.randomBytes(64).toString('hex');
  const hash = crypto.createHash('sha256').update(token).digest('hex');
  return { token, hash };
};

const getRefreshExpiresAt = (): Date => {
  const raw = process.env.JWT_REFRESH_EXPIRES_IN ?? '7d';
  const match = raw.match(/^(\d+)([dhms])$/);
  if (!match) return new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
  const value = parseInt(match[1]);
  const unit = match[2];
  const ms = { d: 864e5, h: 36e5, m: 6e4, s: 1e3 }[unit] ?? 864e5;
  return new Date(Date.now() + value * ms);
};

export const registerUser = async (input: RegisterInput) => {
  const existingUser = await User.findOne({ email: input.email });
  if (existingUser) {
    const err = new Error('An account with this email already exists');
    (err as NodeJS.ErrnoException).code = 'DUPLICATE_EMAIL';
    throw err;
  }

  const passwordHash = await bcrypt.hash(input.password, BCRYPT_ROUNDS);

  let user: IUser | undefined;
  let shop: IShop | undefined;

  const createEntities = async (session?: mongoose.ClientSession) => {
    const opts = session ? { session } : {};
    const users = await User.create(
      [{ fullName: input.fullName, email: input.email, phone: input.phone, passwordHash }],
      opts
    );
    user = users[0];

    const slug = generateSlug(input.shopName);
    const shops = await Shop.create([{ name: input.shopName, slug }], opts);
    shop = shops[0];

    await ShopMembership.create(
      [{ userId: user._id, shopId: shop._id, role: 'owner' }],
      opts
    );
  };

  const session = await mongoose.startSession();
  const startTime = Date.now();
  let usedTransaction = false;

  try {
    try {
      await session.withTransaction(
        async () => {
          await createEntities(session);
        },
        {
          readPreference: 'primary',
          readConcern: { level: 'local' },
          writeConcern: { w: 'majority' },
          maxCommitTimeMS: 5000,
        }
      );
      usedTransaction = true;
    } catch (txError: unknown) {
      const msg = txError instanceof Error ? txError.message : String(txError);
      if (
        msg.includes('Transaction numbers are only allowed') ||
        msg.includes('replica set') ||
        msg.includes('standalone')
      ) {
        try {
          await createEntities();
        } catch (fallbackError) {
          if (user) await User.findByIdAndDelete(user._id);
          if (shop) await Shop.findByIdAndDelete(shop._id);
          throw fallbackError;
        }
      } else {
        throw txError;
      }
    }
  } finally {
    await session.endSession();
  }

  if (process.env.NODE_ENV === 'development' || process.env.NODE_ENV === 'test') {
    const elapsed = Date.now() - startTime;
    console.log(`[AuthService] registerUser created shop & owner in ${elapsed}ms (tx: ${usedTransaction})`);
  }

  const accessToken = signAccessToken(String(user!._id));
  const { token: refreshToken, hash: tokenHash } = signRefreshToken();

  await Session.create({
    userId: user!._id,
    tokenHash,
    expiresAt: getRefreshExpiresAt(),
  });

  return {
    user: user!.toJSON(),
    shop: shop!.toJSON(),
    accessToken,
    refreshToken,
  };
};

export const loginUser = async (input: LoginInput) => {
  const user = await User.findOne({ email: input.email }).select('+passwordHash');

  const passwordToCheck = user ? user.passwordHash : DUMMY_HASH;
  const isValid = await bcrypt.compare(input.password, passwordToCheck);

  if (!user || !isValid || user.status !== 'active') {
    throw new Error('Invalid email or password');
  }

  const memberships = await ShopMembership.find({
    userId: user._id,
    status: 'active',
  }).populate('shopId');

  const accessToken = signAccessToken(String(user._id));
  const { token: refreshToken, hash: tokenHash } = signRefreshToken();

  await Session.create({
    userId: user._id,
    tokenHash,
    expiresAt: getRefreshExpiresAt(),
  });

  return {
    user: user.toJSON(),
    shops: memberships.map((m) => ({
      shop: m.shopId,
      role: m.role,
      membershipId: m._id,
    })),
    accessToken,
    refreshToken,
  };
};

export const refreshTokens = async (rawToken: string) => {
  const hash = crypto.createHash('sha256').update(rawToken).digest('hex');

  const session = await Session.findOneAndUpdate(
    { tokenHash: hash, revokedAt: { $exists: false }, expiresAt: { $gt: new Date() } },
    { revokedAt: new Date() },
    { returnDocument: 'before' }
  );

  if (!session) {
    const revokedSession = await Session.findOne({ tokenHash: hash });
    if (revokedSession && revokedSession.revokedAt) {
      await Session.updateMany(
        { userId: revokedSession.userId, revokedAt: { $exists: false } },
        { revokedAt: new Date() }
      );
      const err = new Error('Refresh token reuse detected. All sessions revoked for security.');
      (err as NodeJS.ErrnoException).code = 'TOKEN_REUSE_DETECTED';
      throw err;
    }

    const err = new Error('Invalid or expired refresh token');
    (err as NodeJS.ErrnoException).code = 'INVALID_REFRESH_TOKEN';
    throw err;
  }

  const accessToken = signAccessToken(String(session.userId));
  const { token: newRefreshToken, hash: newHash } = signRefreshToken();

  await Session.create({
    userId: session.userId,
    tokenHash: newHash,
    expiresAt: getRefreshExpiresAt(),
  });

  return { accessToken, refreshToken: newRefreshToken };
};

export const logoutSession = async (rawToken: string): Promise<void> => {
  const hash = crypto.createHash('sha256').update(rawToken).digest('hex');
  await Session.findOneAndUpdate(
    { tokenHash: hash, revokedAt: { $exists: false } },
    { revokedAt: new Date() }
  );
};

export const getMe = async (userId: string) => {
  const user = await User.findById(userId);
  if (!user) throw new Error('User not found');

  const memberships = await ShopMembership.find({
    userId: user._id,
    status: 'active',
  }).populate('shopId');

  return {
    user: user.toJSON(),
    shops: memberships.map((m) => ({
      shop: m.shopId,
      role: m.role,
      membershipId: m._id,
    })),
  };
};

export const verifyAccessToken = (token: string): { sub: string } => {
  const secret = process.env.JWT_ACCESS_SECRET;
  if (!secret) throw new Error('JWT_ACCESS_SECRET is not defined');
  return jwt.verify(token, secret) as { sub: string };
};
