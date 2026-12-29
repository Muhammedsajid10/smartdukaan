import 'dotenv/config';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import mongoose from 'mongoose';

import * as SupplierService from '../services/supplier.service.js';
import { Supplier } from '../models/supplier.model.js';
import { User } from '../models/user.model.js';

const TEST_URI = process.env.MONGODB_TEST_URI;
const describeSuite = TEST_URI ? describe : describe.skip;

describeSuite('Supplier Service & Model Integration Tests (Phase 4A)', () => {
  const shopA_Id = new mongoose.Types.ObjectId().toHexString();
  const shopB_Id = new mongoose.Types.ObjectId().toHexString();
  const userId = new mongoose.Types.ObjectId().toHexString();

  beforeAll(async () => {
    if (!TEST_URI) return;
    await mongoose.connect(TEST_URI);

    const testShops = [shopA_Id, shopB_Id];
    await Promise.all([
      Supplier.deleteMany({ shopId: { $in: testShops } }),
      User.deleteMany({ _id: userId }),
    ]);

    await User.create({
      _id: userId,
      fullName: 'Procurement Manager',
      email: `procure-${Date.now()}@smartdukaan.com`,
      passwordHash: 'dummyHash123',
      status: 'active',
    });
  }, 60000);

  afterAll(async () => {
    if (mongoose.connection.readyState === 1) {
      const testShops = [shopA_Id, shopB_Id];
      await Promise.all([
        Supplier.deleteMany({ shopId: { $in: testShops } }),
        User.deleteMany({ _id: userId }),
      ]);
    }
  });

  describe('1. Supplier Creation', () => {
    it('1.1 should create a supplier with all optional fields and default status active', async () => {
      const supplier = await SupplierService.createSupplier(shopA_Id, userId, {
        name: 'Apex Mobiles Wholesale',
        phone: '+919876543210',
        email: 'apex@wholesale.com',
        address: '12 Electronic Street, Kochi',
        gstNumber: '32ABCDE1234F1Z5',
        notes: 'Lead supplier for Samsung original parts',
      });

      expect(supplier._id).toBeDefined();
      expect(supplier.shopId.toString()).toBe(shopA_Id);
      expect(supplier.name).toBe('Apex Mobiles Wholesale');
      expect(supplier.phone).toBe('+919876543210');
      expect(supplier.email).toBe('apex@wholesale.com');
      expect(supplier.gstNumber).toBe('32ABCDE1234F1Z5');
      expect(supplier.status).toBe('active');
      expect(supplier.createdBy.toString()).toBe(userId);
      expect(supplier.updatedBy.toString()).toBe(userId);
    });

    it('1.2 should create a supplier without GST number or optional fields (GST is optional)', async () => {
      const supplier = await SupplierService.createSupplier(shopA_Id, userId, {
        name: 'Local Screen Distributor',
      });

      expect(supplier._id).toBeDefined();
      expect(supplier.name).toBe('Local Screen Distributor');
      expect(supplier.gstNumber).toBeUndefined();
      expect(supplier.phone).toBeUndefined();
      expect(supplier.status).toBe('active');
    });
  });

  describe('2. Supplier Details & Tenant Isolation', () => {
    let testSupplierId: string;

    beforeAll(async () => {
      const s = await SupplierService.createSupplier(shopA_Id, userId, {
        name: 'Global Spare Parts Ltd',
        phone: '+919888877777',
        email: 'global@spares.com',
      });
      testSupplierId = s._id.toHexString();
    });

    it('2.1 should retrieve supplier details by ID with populated user metadata', async () => {
      const supplier = await SupplierService.getSupplier(shopA_Id, testSupplierId);
      expect(supplier._id.toHexString()).toBe(testSupplierId);
      expect(supplier.name).toBe('Global Spare Parts Ltd');
      expect((supplier.createdBy as any).fullName).toBe('Procurement Manager');
    });

    it('2.2 should throw SUPPLIER_NOT_FOUND when queried with another shopId (Cross-shop access)', async () => {
      await expect(
        SupplierService.getSupplier(shopB_Id, testSupplierId)
      ).rejects.toThrow(/Supplier not found in this shop/i);
    });

    it('2.3 should throw SUPPLIER_NOT_FOUND for non-existent supplier ID', async () => {
      const randomId = new mongoose.Types.ObjectId().toHexString();
      await expect(
        SupplierService.getSupplier(shopA_Id, randomId)
      ).rejects.toThrow(/Supplier not found in this shop/i);
    });
  });

  describe('3. Supplier Listing, Search, and Pagination', () => {
    beforeAll(async () => {
      // Create suppliers in Shop A
      await Promise.all([
        SupplierService.createSupplier(shopA_Id, userId, {
          name: 'Battery World Calicut',
          phone: '+919111122222',
          email: 'battery@calicut.com',
        }),
        SupplierService.createSupplier(shopA_Id, userId, {
          name: 'Display Tech Ernakulam',
          phone: '+919333344444',
          email: 'display@tech.com',
        }),
        SupplierService.createSupplier(shopA_Id, userId, {
          name: 'Charger King Kerala',
          phone: '+919555566666',
          email: 'king@chargers.com',
        }),
      ]);

      // Create a supplier in Shop B to verify tenant isolation
      await SupplierService.createSupplier(shopB_Id, userId, {
        name: 'Shop B Exclusive Supplier',
        phone: '+919999900000',
        email: 'shopb@supplier.com',
      });
    });

    it('3.1 should list suppliers for shop with accurate pagination', async () => {
      const result = await SupplierService.listSuppliers(shopA_Id, {
        page: 1,
        limit: 2,
      });

      expect(result.suppliers.length).toBe(2);
      expect(result.total).toBeGreaterThanOrEqual(4);
      expect(result.page).toBe(1);
      expect(result.limit).toBe(2);
      expect(result.totalPages).toBeGreaterThanOrEqual(2);
    });

    it('3.2 should search suppliers by name, phone, or email', async () => {
      const resultByName = await SupplierService.listSuppliers(shopA_Id, { search: 'Battery World' });
      expect(resultByName.suppliers.some((s) => s.name === 'Battery World Calicut')).toBe(true);

      const resultByPhone = await SupplierService.listSuppliers(shopA_Id, { search: '9333344444' });
      expect(resultByPhone.suppliers.some((s) => s.name === 'Display Tech Ernakulam')).toBe(true);

      const resultByEmail = await SupplierService.listSuppliers(shopA_Id, { search: 'king@chargers' });
      expect(resultByEmail.suppliers.some((s) => s.name === 'Charger King Kerala')).toBe(true);
    });

    it('3.3 should enforce strict shop isolation (Shop A cannot see Shop B suppliers)', async () => {
      const shopAResult = await SupplierService.listSuppliers(shopA_Id);
      expect(shopAResult.suppliers.every((s) => s.shopId.toString() === shopA_Id)).toBe(true);
      expect(shopAResult.suppliers.some((s) => s.name === 'Shop B Exclusive Supplier')).toBe(false);

      const shopBResult = await SupplierService.listSuppliers(shopB_Id);
      expect(shopBResult.suppliers.every((s) => s.shopId.toString() === shopB_Id)).toBe(true);
      expect(shopBResult.suppliers.length).toBe(1);
      expect(shopBResult.suppliers[0].name).toBe('Shop B Exclusive Supplier');
    });

    it('3.4 should filter suppliers by status (active vs inactive)', async () => {
      // Deactivate one supplier in Shop A
      const toDeactivate = await SupplierService.createSupplier(shopA_Id, userId, {
        name: 'Obsolete Vendor',
      });
      await SupplierService.deactivateSupplier(shopA_Id, toDeactivate._id.toHexString(), userId);

      const activeList = await SupplierService.listSuppliers(shopA_Id, { status: 'active' });
      expect(activeList.suppliers.every((s) => s.status === 'active')).toBe(true);
      expect(activeList.suppliers.some((s) => s.name === 'Obsolete Vendor')).toBe(false);

      const inactiveList = await SupplierService.listSuppliers(shopA_Id, { status: 'inactive' });
      expect(inactiveList.suppliers.every((s) => s.status === 'inactive')).toBe(true);
      expect(inactiveList.suppliers.some((s) => s.name === 'Obsolete Vendor')).toBe(true);
    });
  });

  describe('4. Supplier Update & Soft Deactivation', () => {
    let updateSupplierId: string;

    beforeAll(async () => {
      const s = await SupplierService.createSupplier(shopA_Id, userId, {
        name: 'Original Supplier Name',
        phone: '+919000011111',
      });
      updateSupplierId = s._id.toHexString();
    });

    it('4.1 should update supplier fields and record updatedBy user', async () => {
      const updated = await SupplierService.updateSupplier(shopA_Id, updateSupplierId, userId, {
        name: 'Updated Supplier Name',
        phone: '+919000022222',
        address: 'New Warehouse, Palakkad',
        gstNumber: '32XYZAB5678C1D9',
        notes: 'Contract renewed for 2026',
      });

      expect(updated.name).toBe('Updated Supplier Name');
      expect(updated.phone).toBe('+919000022222');
      expect(updated.address).toBe('New Warehouse, Palakkad');
      expect(updated.gstNumber).toBe('32XYZAB5678C1D9');
      expect(updated.notes).toBe('Contract renewed for 2026');
      expect(updated.updatedBy).toBeDefined();
    });

    it('4.2 should throw SUPPLIER_NOT_FOUND when updating with wrong shopId', async () => {
      await expect(
        SupplierService.updateSupplier(shopB_Id, updateSupplierId, userId, {
          name: 'Hacked Name',
        })
      ).rejects.toThrow(/Supplier not found in this shop/i);
    });

    it('4.3 should soft-deactivate supplier (status becomes inactive and document is preserved)', async () => {
      const deactivated = await SupplierService.deactivateSupplier(shopA_Id, updateSupplierId, userId);
      expect(deactivated.status).toBe('inactive');

      // Verify record still exists in database
      const found = await Supplier.findById(updateSupplierId);
      expect(found).not.toBeNull();
      expect(found?.status).toBe('inactive');
      expect(found?.name).toBe('Updated Supplier Name'); // historical data preserved
    });

    it('4.4 should throw SUPPLIER_NOT_FOUND when deactivating with wrong shopId', async () => {
      await expect(
        SupplierService.deactivateSupplier(shopB_Id, updateSupplierId, userId)
      ).rejects.toThrow(/Supplier not found in this shop/i);
    });
  });

  describe('4b. Optional Field Clearing and Update Semantics (P2-A3)', () => {
    let optionalSupplierId: string;

    beforeAll(async () => {
      const s = await SupplierService.createSupplier(shopA_Id, userId, {
        name: 'Optional Fields Supplier',
        phone: '+919111100000',
        email: 'original@example.com',
        address: 'Original Address',
        gstNumber: '32ABCDE1234F1Z5',
        notes: 'Original notes',
      });
      optionalSupplierId = s._id.toHexString();
    });

    it('4b.1 should clear explicitly null fields and preserve omitted fields', async () => {
      const updated = await SupplierService.updateSupplier(shopA_Id, optionalSupplierId, userId, {
        phone: null,
        email: null,
      });

      expect(updated.name).toBe('Optional Fields Supplier');
      expect(updated.phone).toBeUndefined();
      expect(updated.email).toBeUndefined();
      expect(updated.address).toBe('Original Address');
      expect(updated.gstNumber).toBe('32ABCDE1234F1Z5');
      expect(updated.notes).toBe('Original notes');

      const stored = await Supplier.findById(optionalSupplierId).lean();
      expect(stored).not.toHaveProperty('phone');
      expect(stored).not.toHaveProperty('email');
      expect(stored?.address).toBe('Original Address');
      expect(stored?.gstNumber).toBe('32ABCDE1234F1Z5');
      expect(stored?.notes).toBe('Original notes');
    });

    it('4b.2 should store trimmed normalized replacements and preserve omitted name', async () => {
      const updated = await SupplierService.updateSupplier(shopA_Id, optionalSupplierId, userId, {
        phone: '  +919222200000  ',
        email: '  UPPER@EXAMPLE.COM  ',
        address: '  New Address  ',
        gstNumber: '  09abcde1234f1z5  ',
        notes: '  New notes  ',
      });

      expect(updated.name).toBe('Optional Fields Supplier');
      expect(updated.phone).toBe('+919222200000');
      expect(updated.email).toBe('upper@example.com');
      expect(updated.address).toBe('New Address');
      expect(updated.gstNumber).toBe('09ABCDE1234F1Z5');
      expect(updated.notes).toBe('New notes');
    });

    it('4b.3 should remove all optional fields from storage when cleared with null', async () => {
      const updated = await SupplierService.updateSupplier(shopA_Id, optionalSupplierId, userId, {
        phone: null,
        email: null,
        address: null,
        gstNumber: null,
        notes: null,
      });

      expect(updated.name).toBe('Optional Fields Supplier');
      expect(updated.phone).toBeUndefined();
      expect(updated.email).toBeUndefined();
      expect(updated.address).toBeUndefined();
      expect(updated.gstNumber).toBeUndefined();
      expect(updated.notes).toBeUndefined();

      const stored = await Supplier.findById(optionalSupplierId).lean();
      for (const field of ['phone', 'email', 'address', 'gstNumber', 'notes']) {
        expect(stored, `${field} should be removed from storage`).not.toHaveProperty(field);
      }
      expect(stored?.name).toBe('Optional Fields Supplier');
    });
  });

  describe('5. Model Index Verification', () => {
    it('5.1 should define compound indexes on { shopId, status }, { shopId, name }, { shopId, createdAt }', async () => {
      await Supplier.init(); // Ensure indexes are built in test database
      const indexes = await Supplier.collection.getIndexes();

      expect(indexes['shopId_1_status_1']).toBeDefined();
      expect(indexes['shopId_1_name_1']).toBeDefined();
      expect(indexes['shopId_1_createdAt_-1']).toBeDefined();
    });
  });
});
