import mongoose, { Schema, Document, Types } from 'mongoose';

export interface IBarcodeRegistry extends Document {
  _id: Types.ObjectId;
  shopId: Types.ObjectId;
  barcode: string;
  productId: Types.ObjectId;
  variantId: Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}

const barcodeRegistrySchema = new Schema<IBarcodeRegistry>(
  {
    shopId: {
      type: Schema.Types.ObjectId,
      ref: 'Shop',
      required: true,
      index: true,
    },
    barcode: {
      type: String,
      required: true,
      trim: true,
      minlength: 1,
      maxlength: 100,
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
  },
  { timestamps: true }
);

// Enforces shop-wide barcode uniqueness across both products and variants
barcodeRegistrySchema.index({ shopId: 1, barcode: 1 }, { unique: true });
barcodeRegistrySchema.index({ shopId: 1, productId: 1 });

export const BarcodeRegistry = mongoose.model<IBarcodeRegistry>(
  'BarcodeRegistry',
  barcodeRegistrySchema
);
