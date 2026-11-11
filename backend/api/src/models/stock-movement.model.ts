import mongoose, { Schema, Document, Types } from 'mongoose';

export const STOCK_MOVEMENT_TYPES = [
  'opening',
  'purchase',
  'adjustment_in',
  'adjustment_out',
  'sale',
  'return_in',
  'return_out',
  'transfer_in',
  'transfer_out',
] as const;

export type StockMovementType = (typeof STOCK_MOVEMENT_TYPES)[number];

export interface IStockMovement extends Document {
  _id: Types.ObjectId;
  shopId: Types.ObjectId;
  productId: Types.ObjectId;
  variantId: Types.ObjectId | null;
  type: StockMovementType;
  quantity: number;
  quantityBefore: number;
  quantityAfter: number;
  reference?: string;
  note?: string;
  performedBy: Types.ObjectId;
  createdAt: Date;
}

const stockMovementSchema = new Schema<IStockMovement>(
  {
    shopId: {
      type: Schema.Types.ObjectId,
      ref: 'Shop',
      required: true,
      index: true,
    },
    productId: {
      type: Schema.Types.ObjectId,
      ref: 'Product',
      required: true,
    },
    variantId: {
      type: Schema.Types.ObjectId,
      default: null,
    },
    type: {
      type: String,
      enum: STOCK_MOVEMENT_TYPES,
      required: true,
    },
    quantity: {
      type: Number,
      required: true,
      validate: {
        validator: (v: number) => Number.isInteger(v) && v !== 0,
        message: 'quantity must be a non-zero integer',
      },
    },
    quantityBefore: {
      type: Number,
      required: true,
      min: 0,
      validate: {
        validator: (v: number) => Number.isInteger(v) && v >= 0,
        message: 'quantityBefore must be a non-negative integer',
      },
    },
    quantityAfter: {
      type: Number,
      required: true,
      min: 0,
      validate: {
        validator: (v: number) => Number.isInteger(v) && v >= 0,
        message: 'quantityAfter must be a non-negative integer',
      },
    },
    reference: {
      type: String,
      trim: true,
      maxlength: 100,
      default: undefined,
    },
    note: {
      type: String,
      trim: true,
      maxlength: 500,
      default: undefined,
    },
    performedBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
  }
);

// Indexes
stockMovementSchema.index({ shopId: 1, createdAt: -1 });
stockMovementSchema.index({ shopId: 1, productId: 1, createdAt: -1 });
stockMovementSchema.index({ shopId: 1, type: 1, createdAt: -1 });

export const StockMovement = mongoose.model<IStockMovement>('StockMovement', stockMovementSchema);
