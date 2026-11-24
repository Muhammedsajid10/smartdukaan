import mongoose, { Schema, Document, Types } from 'mongoose';

export interface IReceiptItem {
  purchaseItemId: Types.ObjectId;
  productId: Types.ObjectId;
  variantId: Types.ObjectId | null;
  productName: string;
  variantName?: string;
  sku: string;
  quantity: number;
}

export interface IPurchaseReceipt extends Document {
  _id: Types.ObjectId;
  shopId: Types.ObjectId;
  purchaseId: Types.ObjectId;
  idempotencyKey: string;
  payloadHash: string;
  items: IReceiptItem[];
  notes?: string;
  receivedBy: Types.ObjectId;
  receivedAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

const receiptItemSchema = new Schema<IReceiptItem>(
  {
    purchaseItemId: {
      type: Schema.Types.ObjectId,
      required: true,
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
    productName: {
      type: String,
      required: true,
      trim: true,
      maxlength: 200,
    },
    variantName: {
      type: String,
      trim: true,
      maxlength: 150,
      default: undefined,
    },
    sku: {
      type: String,
      required: true,
      trim: true,
      maxlength: 100,
    },
    quantity: {
      type: Number,
      required: true,
      min: 1,
      validate: {
        validator: (v: number) => Number.isInteger(v) && v > 0,
        message: 'quantity must be a positive integer',
      },
    },
  },
  { _id: false, timestamps: false }
);

const purchaseReceiptSchema = new Schema<IPurchaseReceipt>(
  {
    shopId: {
      type: Schema.Types.ObjectId,
      ref: 'Shop',
      required: true,
      index: true,
    },
    purchaseId: {
      type: Schema.Types.ObjectId,
      ref: 'Purchase',
      required: true,
      index: true,
    },
    idempotencyKey: {
      type: String,
      required: true,
      trim: true,
    },
    payloadHash: {
      type: String,
      required: true,
      trim: true,
    },
    items: {
      type: [receiptItemSchema],
      required: true,
      validate: {
        validator: (v: IReceiptItem[]) => Array.isArray(v) && v.length > 0,
        message: 'Receipt must have at least one received item',
      },
    },
    notes: {
      type: String,
      trim: true,
      maxlength: 500,
      default: undefined,
    },
    receivedBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    receivedAt: {
      type: Date,
      required: true,
      default: Date.now,
    },
  },
  {
    timestamps: true,
  }
);

// Enforce global uniqueness of idempotencyKey per shop
purchaseReceiptSchema.index({ shopId: 1, idempotencyKey: 1 }, { unique: true });
purchaseReceiptSchema.index({ shopId: 1, purchaseId: 1, createdAt: -1 });

export const PurchaseReceipt = mongoose.model<IPurchaseReceipt>(
  'PurchaseReceipt',
  purchaseReceiptSchema
);
