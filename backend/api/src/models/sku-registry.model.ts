import mongoose, { Schema, Document } from 'mongoose';

export interface ISkuRegistry extends Document {
  _id: mongoose.Types.ObjectId;
  shopId: mongoose.Types.ObjectId;
  sku: string;
  productId: mongoose.Types.ObjectId;
  variantId: mongoose.Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}

const skuRegistrySchema = new Schema<ISkuRegistry>(
  {
    shopId: {
      type: Schema.Types.ObjectId,
      ref: 'Shop',
      required: true,
      index: true,
    },
    sku: {
      type: String,
      required: true,
      trim: true,
      uppercase: true,
      maxlength: 50,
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

skuRegistrySchema.index({ shopId: 1, sku: 1 }, { unique: true });
skuRegistrySchema.index({ shopId: 1, productId: 1 });

export const SkuRegistry = mongoose.model<ISkuRegistry>('SkuRegistry', skuRegistrySchema);
