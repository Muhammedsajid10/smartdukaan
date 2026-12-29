import mongoose from 'mongoose';
import { Supplier, type ISupplier } from '../models/supplier.model.js';
import type {
  CreateSupplierInput,
  UpdateSupplierInput,
  ListSuppliersQuery,
} from '../validators/supplier.validator.js';

/**
 * Custom error factory for domain errors.
 */
function createDomainError(message: string, code: string): Error & { code: string } {
  const err = new Error(message);
  (err as NodeJS.ErrnoException).code = code;
  return err as Error & { code: string };
}

export interface ListSuppliersResult {
  suppliers: ISupplier[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

/**
 * Create a new supplier in a shop.
 */
export async function createSupplier(
  shopId: string,
  userId: string,
  input: CreateSupplierInput
): Promise<ISupplier> {
  const shopObjectId = new mongoose.Types.ObjectId(shopId);
  const userObjectId = new mongoose.Types.ObjectId(userId);

  const supplier = await Supplier.create({
    shopId: shopObjectId,
    name: input.name.trim(),
    phone: input.phone?.trim() || undefined,
    email: input.email?.trim().toLowerCase() || undefined,
    address: input.address?.trim() || undefined,
    gstNumber: input.gstNumber?.trim().toUpperCase() || undefined,
    notes: input.notes?.trim() || undefined,
    status: 'active',
    createdBy: userObjectId,
    updatedBy: userObjectId,
  });

  return supplier;
}

/**
 * List suppliers for a shop with pagination, search, and status filtering.
 */
export async function listSuppliers(
  shopId: string,
  query?: ListSuppliersQuery
): Promise<ListSuppliersResult> {
  const shopObjectId = new mongoose.Types.ObjectId(shopId);
  const page = Math.max(1, query?.page ?? 1);
  const limit = Math.min(100, Math.max(1, query?.limit ?? 50));
  const skip = (page - 1) * limit;

  const filter: Record<string, any> = {
    shopId: shopObjectId,
  };

  if (query?.status) {
    filter.status = query.status;
  }

  if (query?.search && query.search.trim()) {
    const term = query.search.trim();
    const searchRegex = new RegExp(term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    filter.$or = [
      { name: searchRegex },
      { phone: searchRegex },
      { email: searchRegex },
    ];
  }

  const [suppliers, total] = await Promise.all([
    Supplier.find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .skip(skip)
      .limit(limit)
      .populate('createdBy', 'fullName')
      .populate('updatedBy', 'fullName'),
    Supplier.countDocuments(filter),
  ]);

  return {
    suppliers,
    total,
    page,
    limit,
    totalPages: Math.ceil(total / limit) || 1,
  };
}

/**
 * Get supplier details by ID within a shop.
 */
export async function getSupplier(
  shopId: string,
  supplierId: string
): Promise<ISupplier> {
  const shopObjectId = new mongoose.Types.ObjectId(shopId);
  const supplierObjectId = new mongoose.Types.ObjectId(supplierId);

  const supplier = await Supplier.findOne({
    _id: supplierObjectId,
    shopId: shopObjectId,
  })
    .populate('createdBy', 'fullName')
    .populate('updatedBy', 'fullName');

  if (!supplier) {
    throw createDomainError('Supplier not found in this shop', 'SUPPLIER_NOT_FOUND');
  }

  return supplier;
}

/**
 * Update an existing supplier.
 */
export async function updateSupplier(
  shopId: string,
  supplierId: string,
  userId: string,
  input: UpdateSupplierInput
): Promise<ISupplier> {
  const shopObjectId = new mongoose.Types.ObjectId(shopId);
  const supplierObjectId = new mongoose.Types.ObjectId(supplierId);
  const userObjectId = new mongoose.Types.ObjectId(userId);

  const updateSet: Record<string, any> = {
    updatedBy: userObjectId,
  };
  const updateUnset: Record<string, ''> = {};

  if (input.name !== undefined) updateSet.name = input.name.trim();
  if (input.phone !== undefined) {
    if (input.phone === null) updateUnset.phone = '';
    else updateSet.phone = input.phone.trim();
  }
  if (input.email !== undefined) {
    if (input.email === null) updateUnset.email = '';
    else updateSet.email = input.email.trim().toLowerCase();
  }
  if (input.address !== undefined) {
    if (input.address === null) updateUnset.address = '';
    else updateSet.address = input.address.trim();
  }
  if (input.gstNumber !== undefined) {
    if (input.gstNumber === null) updateUnset.gstNumber = '';
    else updateSet.gstNumber = input.gstNumber.trim().toUpperCase();
  }
  if (input.notes !== undefined) {
    if (input.notes === null) updateUnset.notes = '';
    else updateSet.notes = input.notes.trim();
  }
  if (input.status !== undefined) updateSet.status = input.status;

  const update: Record<string, any> = { $set: updateSet };
  if (Object.keys(updateUnset).length > 0) update.$unset = updateUnset;

  const supplier = await Supplier.findOneAndUpdate(
    {
      _id: supplierObjectId,
      shopId: shopObjectId,
    },
    update,
    { returnDocument: 'after', runValidators: true }
  )
    .populate('createdBy', 'fullName')
    .populate('updatedBy', 'fullName');

  if (!supplier) {
    throw createDomainError('Supplier not found in this shop', 'SUPPLIER_NOT_FOUND');
  }

  return supplier;
}

/**
 * Soft-deactivate a supplier.
 */
export async function deactivateSupplier(
  shopId: string,
  supplierId: string,
  userId: string
): Promise<ISupplier> {
  const shopObjectId = new mongoose.Types.ObjectId(shopId);
  const supplierObjectId = new mongoose.Types.ObjectId(supplierId);
  const userObjectId = new mongoose.Types.ObjectId(userId);

  const supplier = await Supplier.findOneAndUpdate(
    {
      _id: supplierObjectId,
      shopId: shopObjectId,
    },
    {
      $set: {
        status: 'inactive',
        updatedBy: userObjectId,
      },
    },
    { returnDocument: 'after' }
  )
    .populate('createdBy', 'fullName')
    .populate('updatedBy', 'fullName');

  if (!supplier) {
    throw createDomainError('Supplier not found in this shop', 'SUPPLIER_NOT_FOUND');
  }

  return supplier;
}
