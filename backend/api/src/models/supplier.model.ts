import mongoose, { Schema, Document, Types } from 'mongoose';

export const SUPPLIER_STATUSES = ['active', 'inactive'] as const;
export type SupplierStatus = (typeof SUPPLIER_STATUSES)[number];

export interface ISupplier extends Document {
  _id: Types.ObjectId;
  shopId: Types.ObjectId;
  name: string;
  phone?: string;
  email?: string;
  address?: string;
  gstNumber?: string;
  notes?: string;
  status: SupplierStatus;
  createdBy: Types.ObjectId;
  updatedBy: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const supplierSchema = new Schema<ISupplier>(
  {
    shopId: {
      type: Schema.Types.ObjectId,
      ref: 'Shop',
      required: true,
      index: true,
    },
    name: {
      type: String,
      required: true,
      trim: true,
      minlength: 1,
      maxlength: 150,
    },
    phone: {
      type: String,
      trim: true,
      maxlength: 20,
      default: undefined,
    },
    email: {
      type: String,
      trim: true,
      lowercase: true,
      maxlength: 150,
      default: undefined,
    },
    address: {
      type: String,
      trim: true,
      maxlength: 500,
      default: undefined,
    },
    gstNumber: {
      type: String,
      trim: true,
      uppercase: true,
      maxlength: 20,
      default: undefined,
    },
    notes: {
      type: String,
      trim: true,
      maxlength: 1000,
      default: undefined,
    },
    status: {
      type: String,
      enum: SUPPLIER_STATUSES,
      default: 'active',
      required: true,
    },
    createdBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    updatedBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
  },
  {
    timestamps: true,
  }
);

supplierSchema.index({ shopId: 1, status: 1 });
supplierSchema.index({ shopId: 1, name: 1 });
supplierSchema.index({ shopId: 1, createdAt: -1 });

export const Supplier = mongoose.model<ISupplier>('Supplier', supplierSchema);
