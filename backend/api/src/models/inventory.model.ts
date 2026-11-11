import mongoose, { Schema, Document, Types } from 'mongoose';

export interface IInventory extends Document {
  _id: Types.ObjectId;
  shopId: Types.ObjectId;
  productId: Types.ObjectId;
  variantId: Types.ObjectId | null;
  quantityOnHand: number;
  reservedQuantity: number;
  availableQuantity?: number;
  location?: string;
  updatedBy: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const inventorySchema = new Schema<IInventory>(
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
    quantityOnHand: {
      type: Number,
      required: true,
      default: 0,
      min: 0,
      select: false,
      validate: {
        validator: (v: number) => Number.isInteger(v) && v >= 0,
        message: 'quantityOnHand must be a non-negative integer',
      },
    },
    reservedQuantity: {
      type: Number,
      required: true,
      default: 0,
      min: 0,
      select: false,
      validate: {
        validator: (v: number) => Number.isInteger(v) && v >= 0,
        message: 'reservedQuantity must be a non-negative integer',
      },
    },
    location: {
      type: String,
      trim: true,
      maxlength: 100,
      default: undefined,
    },
    updatedBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
  },
  {
    timestamps: true,
    toJSON: { virtuals: true },
    toObject: { virtuals: true },
  }
);

inventorySchema.virtual('availableQuantity').get(function (this: IInventory) {
  if (typeof this.quantityOnHand === 'number' && typeof this.reservedQuantity === 'number') {
    return this.quantityOnHand - this.reservedQuantity;
  }
  return undefined;
});

// Indexes
inventorySchema.index({ shopId: 1, productId: 1, variantId: 1 }, { unique: true });
inventorySchema.index({ shopId: 1, quantityOnHand: 1 });

export const Inventory = mongoose.model<IInventory>('Inventory', inventorySchema);
