import mongoose, { Schema, Document } from 'mongoose';
import type { Role } from '../config/permissions.js';
import { ROLES } from '../config/permissions.js';

export interface IShopMembership extends Document {
  _id: mongoose.Types.ObjectId;
  userId: mongoose.Types.ObjectId;
  shopId: mongoose.Types.ObjectId;
  role: Role;
  status: 'active' | 'suspended' | 'removed';
  createdAt: Date;
  updatedAt: Date;
}

const shopMembershipSchema = new Schema<IShopMembership>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    shopId: {
      type: Schema.Types.ObjectId,
      ref: 'Shop',
      required: true,
    },
    role: {
      type: String,
      enum: ROLES,
      required: true,
    },
    status: {
      type: String,
      enum: ['active', 'suspended', 'removed'],
      default: 'active',
    },
  },
  { timestamps: true }
);

shopMembershipSchema.index({ userId: 1, shopId: 1 }, { unique: true });
shopMembershipSchema.index({ shopId: 1 });

export const ShopMembership = mongoose.model<IShopMembership>('ShopMembership', shopMembershipSchema);
