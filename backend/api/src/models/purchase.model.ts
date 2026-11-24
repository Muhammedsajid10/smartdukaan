import mongoose, { Schema, Document, Types } from 'mongoose';

export const PURCHASE_STATUSES = [
  'draft',
  'confirmed',
  'partially_received',
  'received',
  'cancelled',
] as const;
export type PurchaseStatus = (typeof PURCHASE_STATUSES)[number];

export const TAX_MODES = ['exclusive', 'inclusive'] as const;
export type TaxMode = (typeof TAX_MODES)[number];

export const PAYMENT_METHODS = ['cash', 'upi', 'bank_transfer', 'other'] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const PAYMENT_STATUSES = ['unpaid', 'paid', 'partial'] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export interface IPurchaseItem {
  _id: Types.ObjectId;
  productId: Types.ObjectId;
  variantId: Types.ObjectId | null;
  productName: string;
  variantName?: string;
  sku: string;
  orderedQuantity: number;
  receivedQuantity: number;
  unitCostPaise: number;
  taxRatePct: number;
  discountPaise: number;
  lineSubtotalPaise: number;
  lineTaxPaise: number;
  lineTotalPaise: number;
}

export interface IPurchasePayment {
  status: PaymentStatus;
  method?: PaymentMethod;
  paidAmountPaise: number;
  paymentDate?: Date;
  paymentReference?: string;
  recordedBy?: Types.ObjectId;
  recordedAt?: Date;
}

export const ATTACHMENT_STATUSES = ['active', 'deleting'] as const;
export type AttachmentStatus = (typeof ATTACHMENT_STATUSES)[number];

export const ATTACHMENT_CATEGORIES = [
  'invoice',
  'bill',
  'delivery_document',
  'other',
] as const;
export type AttachmentCategory = (typeof ATTACHMENT_CATEGORIES)[number];

export interface IPurchaseAttachment {
  _id: Types.ObjectId;
  key: string;
  originalName: string;
  contentType: string;
  sizeBytes: number;
  category?: AttachmentCategory;
  status: AttachmentStatus;
  uploadedBy: Types.ObjectId;
  uploadedAt: Date;
  deletedAt?: Date;
  deletedBy?: Types.ObjectId;
}

export interface IPurchase extends Document {
  _id: Types.ObjectId;
  shopId: Types.ObjectId;
  supplierId: Types.ObjectId | null;
  supplierName?: string;
  invoiceNumber?: string;
  purchaseDate: Date;
  taxMode: TaxMode;
  status: PurchaseStatus;
  items: Types.DocumentArray<IPurchaseItem & Document>;
  payment: IPurchasePayment;
  attachments: Types.DocumentArray<IPurchaseAttachment & Document>;
  subtotalPaise: number;
  totalDiscountPaise: number;
  totalTaxPaise: number;
  grandTotalPaise: number;
  notes?: string;
  createdBy: Types.ObjectId;
  updatedBy: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const purchaseItemSchema = new Schema<IPurchaseItem>(
  {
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
    orderedQuantity: {
      type: Number,
      required: true,
      min: 1,
      validate: {
        validator: (v: number) => Number.isInteger(v) && v > 0,
        message: 'orderedQuantity must be a positive integer',
      },
    },
    receivedQuantity: {
      type: Number,
      required: true,
      default: 0,
      min: 0,
      validate: {
        validator: (v: number) => Number.isInteger(v) && v >= 0,
        message: 'receivedQuantity must be a non-negative integer',
      },
    },
    unitCostPaise: {
      type: Number,
      required: true,
      min: 0,
      validate: {
        validator: (v: number) => Number.isInteger(v) && v >= 0,
        message: 'unitCostPaise must be a non-negative integer',
      },
    },
    taxRatePct: {
      type: Number,
      default: 0,
      min: 0,
      max: 100,
    },
    discountPaise: {
      type: Number,
      default: 0,
      min: 0,
      validate: {
        validator: (v: number) => Number.isInteger(v) && v >= 0,
        message: 'discountPaise must be a non-negative integer',
      },
    },
    lineSubtotalPaise: {
      type: Number,
      required: true,
      min: 0,
      validate: {
        validator: (v: number) => Number.isInteger(v) && v >= 0,
        message: 'lineSubtotalPaise must be a non-negative integer',
      },
    },
    lineTaxPaise: {
      type: Number,
      required: true,
      min: 0,
      validate: {
        validator: (v: number) => Number.isInteger(v) && v >= 0,
        message: 'lineTaxPaise must be a non-negative integer',
      },
    },
    lineTotalPaise: {
      type: Number,
      required: true,
      min: 0,
      validate: {
        validator: (v: number) => Number.isInteger(v) && v >= 0,
        message: 'lineTotalPaise must be a non-negative integer',
      },
    },
  },
  { _id: true, timestamps: false }
);

const paymentSchema = new Schema<IPurchasePayment>(
  {
    status: {
      type: String,
      enum: PAYMENT_STATUSES,
      default: 'unpaid',
      required: true,
    },
    method: {
      type: String,
      enum: PAYMENT_METHODS,
      default: undefined,
    },
    paidAmountPaise: {
      type: Number,
      default: 0,
      min: 0,
      validate: {
        validator: (v: number) => Number.isInteger(v) && v >= 0,
        message: 'paidAmountPaise must be a non-negative integer',
      },
    },
    paymentDate: {
      type: Date,
      default: undefined,
    },
    paymentReference: {
      type: String,
      trim: true,
      maxlength: 200,
      default: undefined,
    },
    recordedBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      default: undefined,
    },
    recordedAt: {
      type: Date,
      default: undefined,
    },
  },
  { _id: false, timestamps: false }
);

const attachmentSchema = new Schema<IPurchaseAttachment>(
  {
    key: {
      type: String,
      required: true,
      trim: true,
    },
    originalName: {
      type: String,
      required: true,
      trim: true,
      maxlength: 200,
    },
    contentType: {
      type: String,
      required: true,
      trim: true,
    },
    sizeBytes: {
      type: Number,
      required: true,
      min: 0,
    },
    category: {
      type: String,
      enum: ATTACHMENT_CATEGORIES,
      default: 'bill',
    },
    status: {
      type: String,
      enum: ATTACHMENT_STATUSES,
      default: 'active',
    },
    uploadedBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    uploadedAt: {
      type: Date,
      default: Date.now,
    },
    deletedAt: {
      type: Date,
      default: undefined,
    },
    deletedBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      default: undefined,
    },
  },
  { _id: true, timestamps: false }
);

const purchaseSchema = new Schema<IPurchase>(
  {
    shopId: {
      type: Schema.Types.ObjectId,
      ref: 'Shop',
      required: true,
      index: true,
    },
    supplierId: {
      type: Schema.Types.ObjectId,
      ref: 'Supplier',
      default: null,
    },
    supplierName: {
      type: String,
      trim: true,
      maxlength: 150,
      default: undefined,
    },
    invoiceNumber: {
      type: String,
      trim: true,
      maxlength: 100,
      default: undefined,
    },
    purchaseDate: {
      type: Date,
      required: true,
      default: Date.now,
    },
    taxMode: {
      type: String,
      enum: TAX_MODES,
      default: 'exclusive',
      required: true,
    },
    status: {
      type: String,
      enum: PURCHASE_STATUSES,
      default: 'draft',
      required: true,
    },
    items: [purchaseItemSchema],
    payment: {
      type: paymentSchema,
      default: () => ({ status: 'unpaid', paidAmountPaise: 0 }),
    },
    attachments: [attachmentSchema],
    subtotalPaise: {
      type: Number,
      required: true,
      default: 0,
      min: 0,
      validate: {
        validator: (v: number) => Number.isInteger(v) && v >= 0,
        message: 'subtotalPaise must be a non-negative integer',
      },
    },
    totalDiscountPaise: {
      type: Number,
      required: true,
      default: 0,
      min: 0,
      validate: {
        validator: (v: number) => Number.isInteger(v) && v >= 0,
        message: 'totalDiscountPaise must be a non-negative integer',
      },
    },
    totalTaxPaise: {
      type: Number,
      required: true,
      default: 0,
      min: 0,
      validate: {
        validator: (v: number) => Number.isInteger(v) && v >= 0,
        message: 'totalTaxPaise must be a non-negative integer',
      },
    },
    grandTotalPaise: {
      type: Number,
      required: true,
      default: 0,
      min: 0,
      validate: {
        validator: (v: number) => Number.isInteger(v) && v >= 0,
        message: 'grandTotalPaise must be a non-negative integer',
      },
    },
    notes: {
      type: String,
      trim: true,
      maxlength: 1000,
      default: undefined,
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

purchaseSchema.index({ shopId: 1, status: 1, createdAt: -1 });
purchaseSchema.index({ shopId: 1, supplierId: 1 });
purchaseSchema.index({ shopId: 1, createdAt: -1 });
purchaseSchema.index({ shopId: 1, invoiceNumber: 1 }, { sparse: true });
purchaseSchema.index({ shopId: 1, 'attachments._id': 1 }, { sparse: true });

export const Purchase = mongoose.model<IPurchase>('Purchase', purchaseSchema);
