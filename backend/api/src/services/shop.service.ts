import mongoose from 'mongoose';
import { Shop, type IShop } from '../models/shop.model.js';
import { ShopMembership } from '../models/shop-membership.model.js';
import { User } from '../models/user.model.js';
import type { CreateShopInput, UpdateShopInput, AddMemberInput, UpdateMemberInput } from '../validators/shop.validator.js';
import type { Role } from '../config/permissions.js';
import crypto from 'crypto';

const MAX_SHOPS = parseInt(process.env.MAX_SHOPS_PER_USER ?? '3', 10);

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

export const listShops = async (userId: string) => {
  const memberships = await ShopMembership.find({
    userId: new mongoose.Types.ObjectId(userId),
    status: 'active',
  }).populate<{ shopId: InstanceType<typeof Shop> }>('shopId');

  return memberships.map((m) => ({
    shop: m.shopId,
    role: m.role,
    membershipId: m._id,
  }));
};

export const createShop = async (userId: string, input: CreateShopInput) => {
  const existingCount = await ShopMembership.countDocuments({
    userId: new mongoose.Types.ObjectId(userId),
    status: 'active',
    role: 'owner',
  });

  if (existingCount >= MAX_SHOPS) {
    const err = new Error(`You can own a maximum of ${MAX_SHOPS} shops`);
    (err as NodeJS.ErrnoException).code = 'SHOP_LIMIT_EXCEEDED';
    throw err;
  }

  let shop: IShop | undefined;

  const createEntities = async (session?: mongoose.ClientSession) => {
    const opts = session ? { session } : {};
    const slug = generateSlug(input.name);
    const shops = await Shop.create([{ ...input, slug }], opts);
    shop = shops[0];

    await ShopMembership.create(
      [{ userId: new mongoose.Types.ObjectId(userId), shopId: shop._id, role: 'owner' }],
      opts
    );
  };

  const session = await mongoose.startSession();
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

  return shop!.toJSON();
};

export const getShop = async (shopId: string) => {
  const shop = await Shop.findById(shopId);
  if (!shop) throw new Error('Shop not found');
  return shop.toJSON();
};

export const updateShop = async (shopId: string, input: UpdateShopInput) => {
  const shop = await Shop.findByIdAndUpdate(shopId, input, { returnDocument: 'after', runValidators: true });
  if (!shop) throw new Error('Shop not found');
  return shop.toJSON();
};

export const listMembers = async (shopId: string) => {
  return ShopMembership.find({ shopId: new mongoose.Types.ObjectId(shopId), status: { $ne: 'removed' } })
    .populate('userId', '-passwordHash');
};

export const addMember = async (
  shopId: string,
  input: AddMemberInput,
  requestingUserRole: Role
) => {
  if (input.role === 'owner' && requestingUserRole !== 'owner') {
    const err = new Error('Only an owner can assign the owner role');
    (err as NodeJS.ErrnoException).code = 'FORBIDDEN_ROLE_ASSIGNMENT';
    throw err;
  }

  const targetUser = await User.findOne({ email: input.email });
  if (!targetUser) {
    const err = new Error(
      `No registered user found with email ${input.email}. Ask them to register first.`
    );
    (err as NodeJS.ErrnoException).code = 'USER_NOT_FOUND';
    throw err;
  }

  const existing = await ShopMembership.findOne({
    userId: targetUser._id,
    shopId: new mongoose.Types.ObjectId(shopId),
  });

  if (existing && existing.status !== 'removed') {
    const err = new Error('This user is already a member of this shop');
    (err as NodeJS.ErrnoException).code = 'ALREADY_MEMBER';
    throw err;
  }

  if (existing && existing.status === 'removed') {
    existing.status = 'active';
    existing.role = input.role as Role;
    await existing.save();
    return existing;
  }

  return ShopMembership.create({
    userId: targetUser._id,
    shopId: new mongoose.Types.ObjectId(shopId),
    role: input.role as Role,
  });
};

export const updateMember = async (
  shopId: string,
  memberId: string,
  input: UpdateMemberInput,
  requestingUserId: string,
  requestingUserRole: Role
) => {
  const membership = await ShopMembership.findOne({
    _id: new mongoose.Types.ObjectId(memberId),
    shopId: new mongoose.Types.ObjectId(shopId),
  });

  if (!membership || membership.status === 'removed') {
    throw new Error('Member not found');
  }

  if (String(membership.userId) === requestingUserId) {
    throw new Error('You cannot modify your own membership');
  }

  if (membership.role === 'owner' && requestingUserRole !== 'owner') {
    throw new Error('Only an owner can modify another owner');
  }

  if (input.role === 'owner' && requestingUserRole !== 'owner') {
    throw new Error('Only an owner can promote a member to owner');
  }

  const isDemotingOrDeactivatingOwner =
    membership.role === 'owner' &&
    ((input.role && input.role !== 'owner') || (input.status && input.status !== 'active'));

  if (isDemotingOrDeactivatingOwner) {
    const session = await mongoose.startSession();
    try {
      try {
        await session.withTransaction(
          async () => {
            await Shop.findByIdAndUpdate(shopId, { $inc: { __v: 1 } }, { session });
            const ownerCount = await ShopMembership.countDocuments(
              { shopId: new mongoose.Types.ObjectId(shopId), role: 'owner', status: 'active' },
              { session }
            );
            if (ownerCount <= 1) {
              throw new Error('Cannot demote the last active owner');
            }
            if (input.role) membership.role = input.role as Role;
            if (input.status) membership.status = input.status as 'active' | 'suspended';
            await membership.save({ session });
          },
          { maxCommitTimeMS: 5000 }
        );
        return membership;
      } catch (txError: unknown) {
        const msg = txError instanceof Error ? txError.message : String(txError);
        if (msg.includes('Cannot demote the last active owner')) throw txError;
        if (
          msg.includes('Transaction numbers are only allowed') ||
          msg.includes('replica set') ||
          msg.includes('standalone')
        ) {
          const ownerCount = await ShopMembership.countDocuments({
            shopId: new mongoose.Types.ObjectId(shopId),
            role: 'owner',
            status: 'active',
          });
          if (ownerCount <= 1) {
            throw new Error('Cannot demote the last active owner');
          }
          if (input.role) membership.role = input.role as Role;
          if (input.status) membership.status = input.status as 'active' | 'suspended';
          await membership.save();
          return membership;
        }
        throw txError;
      }
    } finally {
      await session.endSession();
    }
  }

  if (input.role) membership.role = input.role as Role;
  if (input.status) membership.status = input.status as 'active' | 'suspended';

  await membership.save();
  return membership;
};

export const removeMember = async (
  shopId: string,
  memberId: string,
  requestingUserId: string,
  requestingUserRole: Role
) => {
  const membership = await ShopMembership.findOne({
    _id: new mongoose.Types.ObjectId(memberId),
    shopId: new mongoose.Types.ObjectId(shopId),
  });

  if (!membership || membership.status === 'removed') {
    throw new Error('Member not found');
  }

  if (String(membership.userId) === requestingUserId) {
    throw new Error('You cannot remove yourself from the shop');
  }

  if (membership.role === 'owner' && requestingUserRole !== 'owner') {
    throw new Error('Only an owner can remove an owner');
  }

  if (membership.role === 'owner') {
    const session = await mongoose.startSession();
    try {
      try {
        await session.withTransaction(
          async () => {
            await Shop.findByIdAndUpdate(shopId, { $inc: { __v: 1 } }, { session });
            const ownerCount = await ShopMembership.countDocuments(
              { shopId: new mongoose.Types.ObjectId(shopId), role: 'owner', status: 'active' },
              { session }
            );
            if (ownerCount <= 1) {
              throw new Error('Cannot remove the last active owner');
            }
            membership.status = 'removed';
            await membership.save({ session });
          },
          { maxCommitTimeMS: 5000 }
        );
        return;
      } catch (txError: unknown) {
        const msg = txError instanceof Error ? txError.message : String(txError);
        if (msg.includes('Cannot remove the last active owner')) throw txError;
        if (
          msg.includes('Transaction numbers are only allowed') ||
          msg.includes('replica set') ||
          msg.includes('standalone')
        ) {
          const ownerCount = await ShopMembership.countDocuments({
            shopId: new mongoose.Types.ObjectId(shopId),
            role: 'owner',
            status: 'active',
          });
          if (ownerCount <= 1) {
            throw new Error('Cannot remove the last active owner');
          }
          membership.status = 'removed';
          await membership.save();
          return;
        }
        throw txError;
      }
    } finally {
      await session.endSession();
    }
  }

  membership.status = 'removed';
  await membership.save();
};
