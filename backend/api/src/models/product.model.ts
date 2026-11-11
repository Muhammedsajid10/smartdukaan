import mongoose, { Schema, Document, Types } from 'mongoose';

export const PRODUCT_UNITS = ['pcs', 'box', 'kg', 'g', 'l', 'ml', 'pair', 'set'] as const;
export type ProductUnit = (typeof PRODUCT_UNITS)[number];

export const PRODUCT_STATUSES = ['active', 'inactive', 'archived'] as const;
export type ProductStatus = (typeof PRODUCT_STATUSES)[number];

export const VARIANT_STATUSES = ['active', 'inactive'] as const;
export type VariantStatus = (typeof VARIANT_STATUSES)[number];

export interface IVariant {
  _id: Types.ObjectId;
  name: string;
  sku: string;
  barcode?: string;
  costPrice: number;
  sellingPrice: number;
  attributes: Map<string, string>;
  status: VariantStatus;
}

export interface IProduct extends Document {
  _id: Types.ObjectId;
  shopId: Types.ObjectId;
  name: string;
  sku: string;
  barcode?: string;
  category?: string;
  brand?: string;
  description?: string;
  unit: ProductUnit;
  costPrice: number;
  sellingPrice: number;
  taxRate: number;
  hasVariants: boolean;
  variants: Types.DocumentArray<IVariant & Document>;
  status: ProductStatus;
  lowStockThreshold: number;
  createdBy: Types.ObjectId;
  updatedBy: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const variantSchema = new Schema<IVariant>(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      minlength: 1,
      maxlength: 150,
    },
    sku: {
      type: String,
      required: true,
      trim: true,
      uppercase: true,
      minlength: 1,
      maxlength: 50,
    },
    barcode: {
      type: String,
      trim: true,
      maxlength: 100,
      default: undefined,
    },
    costPrice: {
      type: Number,
      default: 0,
      min: 0,
      validate: {
        validator: (v: number) => Number.isInteger(v) && v >= 0,
        message: 'costPrice must be a non-negative integer (in paise)',
      },
    },
    sellingPrice: {
      type: Number,
      required: true,
      min: 0,
      validate: {
        validator: (v: number) => Number.isInteger(v) && v >= 0,
        message: 'sellingPrice must be a non-negative integer (in paise)',
      },
    },
    attributes: {
      type: Map,
      of: String,
      default: () => new Map(),
    },
    status: {
      type: String,
      enum: VARIANT_STATUSES,
      default: 'active',
    },
  },
  { _id: true, timestamps: false }
);

const productSchema = new Schema<IProduct>(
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
      maxlength: 200,
    },
    sku: {
      type: String,
      required: true,
      trim: true,
      uppercase: true,
      minlength: 1,
      maxlength: 50,
    },
    barcode: {
      type: String,
      trim: true,
      maxlength: 100,
      default: undefined,
    },
    category: {
      type: String,
      trim: true,
      maxlength: 100,
      default: undefined,
    },
    brand: {
      type: String,
      trim: true,
      maxlength: 100,
      default: undefined,
    },
    description: {
      type: String,
      trim: true,
      maxlength: 1000,
      default: undefined,
    },
    unit: {
      type: String,
      enum: PRODUCT_UNITS,
      default: 'pcs',
    },
    costPrice: {
      type: Number,
      default: 0,
      min: 0,
      validate: {
        validator: (v: number) => Number.isInteger(v) && v >= 0,
        message: 'costPrice must be a non-negative integer (in paise)',
      },
    },
    sellingPrice: {
      type: Number,
      required: true,
      min: 0,
      validate: {
        validator: (v: number) => Number.isInteger(v) && v >= 0,
        message: 'sellingPrice must be a non-negative integer (in paise)',
      },
    },
    taxRate: {
      type: Number,
      min: 0,
      max: 100,
      default: 0,
    },
    hasVariants: {
      type: Boolean,
      required: true,
      default: false,
    },
    variants: [variantSchema],
    status: {
      type: String,
      enum: PRODUCT_STATUSES,
      default: 'active',
    },
    lowStockThreshold: {
      type: Number,
      default: 5,
      min: 0,
      validate: {
        validator: (v: number) => Number.isInteger(v) && v >= 0,
        message: 'lowStockThreshold must be a non-negative integer',
      },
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
  { timestamps: true }
);

// Indexes
productSchema.index({ shopId: 1, status: 1 });
productSchema.index({ shopId: 1, barcode: 1 }, { sparse: true }); // Barcode uniqueness is enforced shop-wide by BarcodeRegistry
productSchema.index({ shopId: 1, category: 1 });
productSchema.index({ shopId: 1, name: 1 });

export const Product = mongoose.model<IProduct>('Product', productSchema);
