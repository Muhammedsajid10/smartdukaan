import 'dotenv/config';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import mongoose from 'mongoose';

import * as PurchaseService from '../services/purchase.service.js';
import * as SupplierService from '../services/supplier.service.js';
import { Purchase } from '../models/purchase.model.js';
import { Supplier } from '../models/supplier.model.js';
import { Product } from '../models/product.model.js';
import { Inventory } from '../models/inventory.model.js';
import { StockMovement } from '../models/stock-movement.model.js';
import { User } from '../models/user.model.js';

const TEST_URI = process.env.MONGODB_TEST_URI;
const describeSuite = TEST_URI ? describe : describe.skip;

describeSuite('Purchase Service & Model Integration Tests (Phase 4B)', () => {
  const shopA_Id = new mongoose.Types.ObjectId().toHexString();
  const shopB_Id = new mongoose.Types.ObjectId().toHexString();
  const ownerUserId = new mongoose.Types.ObjectId().toHexString();
  const managerUserId = new mongoose.Types.ObjectId().toHexString();
  const otherManagerUserId = new mongoose.Types.ObjectId().toHexString();

  let activeSupplierId: string;
  let inactiveSupplierId: string;
  let standaloneProductId: string;
  let variantProductId: string;
  let variant1Id: string;
  let variant2Id: string;
  let archivedProductId: string;

  beforeAll(async () => {
    if (!TEST_URI) return;
    await mongoose.connect(TEST_URI);

    const testShops = [shopA_Id, shopB_Id];
    const testUsers = [ownerUserId, managerUserId, otherManagerUserId];

    await Promise.all([
      Purchase.deleteMany({ shopId: { $in: testShops } }),
      Supplier.deleteMany({ shopId: { $in: testShops } }),
      Product.deleteMany({ shopId: { $in: testShops } }),
      Inventory.deleteMany({ shopId: { $in: testShops } }),
      StockMovement.deleteMany({ shopId: { $in: testShops } }),
      User.deleteMany({ _id: { $in: testUsers } }),
    ]);

    // Create test users
    await User.create([
      {
        _id: ownerUserId,
        fullName: 'Shop Owner',
        email: `owner-${Date.now()}@smartdukaan.com`,
        passwordHash: 'dummyHash123',
        status: 'active',
      },
      {
        _id: managerUserId,
        fullName: 'Purchase Manager 1',
        email: `manager1-${Date.now()}@smartdukaan.com`,
        passwordHash: 'dummyHash123',
        status: 'active',
      },
      {
        _id: otherManagerUserId,
        fullName: 'Purchase Manager 2',
        email: `manager2-${Date.now()}@smartdukaan.com`,
        passwordHash: 'dummyHash123',
        status: 'active',
      },
    ]);

    // Create active supplier
    const s1 = await SupplierService.createSupplier(shopA_Id, ownerUserId, {
      name: 'Kerala Mobile Spares Wholesaler',
      phone: '+919876543210',
    });
    activeSupplierId = s1._id.toHexString();

    // Create inactive supplier
    const s2 = await SupplierService.createSupplier(shopA_Id, ownerUserId, {
      name: 'Deactivated Wholesaler',
    });
    await SupplierService.deactivateSupplier(shopA_Id, s2._id.toHexString(), ownerUserId);
    inactiveSupplierId = s2._id.toHexString();

    // Create standalone product
    const p1 = await Product.create({
      shopId: shopA_Id,
      name: 'Tempered Glass Screen Protector 9H',
      sku: 'ACC-TG-001',
      unit: 'pcs',
      costPrice: 50,
      sellingPrice: 150,
      taxRate: 0,
      hasVariants: false,
      variants: [],
      status: 'active',
      lowStockThreshold: 10,
      createdBy: ownerUserId,
      updatedBy: ownerUserId,
    });
    standaloneProductId = p1._id.toHexString();

    // Create product with variants
    const v1Id = new mongoose.Types.ObjectId();
    const v2Id = new mongoose.Types.ObjectId();
    const p2 = await Product.create({
      shopId: shopA_Id,
      name: 'USB-C Fast Charging Cable',
      sku: 'CBL-USBC-ROOT',
      unit: 'pcs',
      costPrice: 100,
      sellingPrice: 299,
      taxRate: 0,
      hasVariants: true,
      variants: [
        {
          _id: v1Id,
          name: '1 Meter White',
          sku: 'CBL-USBC-1M-WHT',
          costPrice: 100,
          sellingPrice: 299,
          attributes: new Map([['length', '1m'], ['color', 'white']]),
          status: 'active',
        },
        {
          _id: v2Id,
          name: '2 Meter Black',
          sku: 'CBL-USBC-2M-BLK',
          costPrice: 150,
          sellingPrice: 399,
          attributes: new Map([['length', '2m'], ['color', 'black']]),
          status: 'active',
        },
      ],
      status: 'active',
      lowStockThreshold: 5,
      createdBy: ownerUserId,
      updatedBy: ownerUserId,
    });
    variantProductId = p2._id.toHexString();
    variant1Id = v1Id.toHexString();
    variant2Id = v2Id.toHexString();

    // Create archived product
    const p3 = await Product.create({
      shopId: shopA_Id,
      name: 'Discontinued Feature Phone Battery',
      sku: 'BAT-OLD-001',
      unit: 'pcs',
      costPrice: 80,
      sellingPrice: 200,
      taxRate: 0,
      hasVariants: false,
      variants: [],
      status: 'archived',
      lowStockThreshold: 0,
      createdBy: ownerUserId,
      updatedBy: ownerUserId,
    });
    archivedProductId = p3._id.toHexString();

    // Seed inventory for standalone product
    await Inventory.create({
      shopId: shopA_Id,
      productId: standaloneProductId,
      variantId: null,
      quantityOnHand: 20,
      reservedQuantity: 0,
      updatedBy: ownerUserId,
    });
  }, 60000);

  afterAll(async () => {
    if (mongoose.connection.readyState === 1) {
      const testShops = [shopA_Id, shopB_Id];
      const testUsers = [ownerUserId, managerUserId, otherManagerUserId];
      await Promise.all([
        Purchase.deleteMany({ shopId: { $in: testShops } }),
        Supplier.deleteMany({ shopId: { $in: testShops } }),
        Product.deleteMany({ shopId: { $in: testShops } }),
        Inventory.deleteMany({ shopId: { $in: testShops } }),
        StockMovement.deleteMany({ shopId: { $in: testShops } }),
        User.deleteMany({ _id: { $in: testUsers } }),
      ]);
    }
  });

  describe('1. Purchase Draft Creation', () => {
    it('1.1 should create a purchase draft with snapshot product and supplier details', async () => {
      const draft = await PurchaseService.createPurchase(shopA_Id, ownerUserId, {
        supplierId: activeSupplierId,
        invoiceNumber: 'INV-2026-001',
        purchaseDate: '2026-11-23T10:00:00Z',
        taxMode: 'exclusive',
        items: [
          {
            productId: standaloneProductId,
            orderedQuantity: 50,
            unitCostPaise: 4500, // ₹45.00
            taxRatePct: 0, // Zero GST shop
            discountPaise: 0,
          },
        ],
        notes: 'Bulk purchase for December promo',
      });

      expect(draft._id).toBeDefined();
      expect(draft.shopId.toString()).toBe(shopA_Id);
      expect(draft.status).toBe('draft');
      const supplierDocId = (draft.supplierId as any)?._id
        ? (draft.supplierId as any)._id.toString()
        : draft.supplierId?.toString();
      expect(supplierDocId).toBe(activeSupplierId);
      expect(draft.supplierName).toBe('Kerala Mobile Spares Wholesaler');
      expect(draft.items.length).toBe(1);
      expect(draft.items[0].productName).toBe('Tempered Glass Screen Protector 9H');
      expect(draft.items[0].sku).toBe('ACC-TG-001');
      expect(draft.items[0].orderedQuantity).toBe(50);
      expect(draft.items[0].receivedQuantity).toBe(0);
      expect(draft.items[0].unitCostPaise).toBe(4500);
      expect(draft.items[0].lineTotalPaise).toBe(225000); // 50 * 4500
      expect(draft.subtotalPaise).toBe(225000);
      expect(draft.totalTaxPaise).toBe(0);
      expect(draft.grandTotalPaise).toBe(225000);
      expect(draft.payment.status).toBe('unpaid');
      expect(draft.payment.paidAmountPaise).toBe(0);
    });

    it('1.2 should create a draft with product variants and correct variant snapshots', async () => {
      const draft = await PurchaseService.createPurchase(shopA_Id, managerUserId, {
        supplierId: activeSupplierId,
        items: [
          {
            productId: variantProductId,
            variantId: variant1Id,
            orderedQuantity: 20,
            unitCostPaise: 9500, // ₹95.00
            taxRatePct: 0,
            discountPaise: 500,
          },
        ],
      });

      expect(draft.items.length).toBe(1);
      expect(draft.items[0].variantName).toBe('1 Meter White');
      expect(draft.items[0].sku).toBe('CBL-USBC-1M-WHT');
      expect(draft.items[0].lineSubtotalPaise).toBe(190000); // 20 * 9500
      expect(draft.items[0].lineTotalPaise).toBe(189500); // 190000 - 500
      expect(draft.grandTotalPaise).toBe(189500);
    });

    it('1.3 should allow creating an ad-hoc draft without supplierId', async () => {
      const draft = await PurchaseService.createPurchase(shopA_Id, ownerUserId, {
        supplierId: null,
        items: [
          {
            productId: standaloneProductId,
            orderedQuantity: 10,
            unitCostPaise: 4000,
            taxRatePct: 0,
            discountPaise: 0,
          },
        ],
      });

      expect(draft.supplierId).toBeNull();
      expect(draft.supplierName).toBeUndefined();
      expect(draft.status).toBe('draft');
    });

    it('1.4 should reject draft creation with inactive supplier (SUPPLIER_INACTIVE)', async () => {
      await expect(
        PurchaseService.createPurchase(shopA_Id, ownerUserId, {
          supplierId: inactiveSupplierId,
          items: [],
        })
      ).rejects.toThrow(/Cannot select an inactive supplier/i);
    });

    it('1.5 should reject draft creation with non-existent or cross-shop supplier (SUPPLIER_NOT_FOUND)', async () => {
      const randomSupplierId = new mongoose.Types.ObjectId().toHexString();
      await expect(
        PurchaseService.createPurchase(shopA_Id, ownerUserId, {
          supplierId: randomSupplierId,
          items: [],
        })
      ).rejects.toThrow(/Supplier not found in this shop/i);
    });

    it('1.6 should reject draft creation with archived product (PRODUCT_ARCHIVED)', async () => {
      await expect(
        PurchaseService.createPurchase(shopA_Id, ownerUserId, {
          items: [
            {
              productId: archivedProductId,
              orderedQuantity: 5,
              unitCostPaise: 5000,
              taxRatePct: 0,
              discountPaise: 0,
            },
          ],
        })
      ).rejects.toThrow(/Cannot add archived product/i);
    });

    it('1.7 should reject line item missing variantId when product has variants (VARIANT_REQUIRED)', async () => {
      await expect(
        PurchaseService.createPurchase(shopA_Id, ownerUserId, {
          items: [
            {
              productId: variantProductId,
              // variantId omitted!
              orderedQuantity: 5,
              unitCostPaise: 9500,
              taxRatePct: 0,
              discountPaise: 0,
            },
          ],
        })
      ).rejects.toThrow(/variantId is required for product/i);
    });

    it('1.8 should reject line item providing variantId when product has no variants (VARIANT_NOT_ALLOWED)', async () => {
      await expect(
        PurchaseService.createPurchase(shopA_Id, ownerUserId, {
          items: [
            {
              productId: standaloneProductId,
              variantId: variant1Id, // invalid for standalone!
              orderedQuantity: 5,
              unitCostPaise: 4000,
              taxRatePct: 0,
              discountPaise: 0,
            },
          ],
        })
      ).rejects.toThrow(/variantId cannot be provided for product/i);
    });
  });

  describe('2. Purchase Update & Draft Editing', () => {
    let draftPurchaseId: string;

    beforeAll(async () => {
      const p = await PurchaseService.createPurchase(shopA_Id, ownerUserId, {
        supplierId: activeSupplierId,
        invoiceNumber: 'INV-INITIAL',
        items: [
          {
            productId: standaloneProductId,
            orderedQuantity: 10,
            unitCostPaise: 4000,
            taxRatePct: 0,
            discountPaise: 0,
          },
        ],
      });
      draftPurchaseId = p._id.toHexString();
    });

    it('2.1 should update draft header and invoice number', async () => {
      const updated = await PurchaseService.updatePurchase(shopA_Id, draftPurchaseId, ownerUserId, {
        invoiceNumber: 'INV-UPDATED-002',
        notes: 'Updated wholesale order instructions',
      });

      expect(updated.invoiceNumber).toBe('INV-UPDATED-002');
      expect(updated.notes).toBe('Updated wholesale order instructions');
    });

    it('2.2 should update draft line items and recalculate totals', async () => {
      const updated = await PurchaseService.updatePurchase(shopA_Id, draftPurchaseId, ownerUserId, {
        items: [
          {
            productId: standaloneProductId,
            orderedQuantity: 20,
            unitCostPaise: 4200, // ₹42.00
            taxRatePct: 0,
            discountPaise: 1000, // ₹10.00
          },
        ],
      });

      expect(updated.items.length).toBe(1);
      expect(updated.items[0].orderedQuantity).toBe(20);
      expect(updated.items[0].unitCostPaise).toBe(4200);
      expect(updated.subtotalPaise).toBe(84000);
      expect(updated.totalDiscountPaise).toBe(1000);
      expect(updated.grandTotalPaise).toBe(83000);
    });

    it('2.3 should reject update with cross-shop purchaseId (PURCHASE_NOT_FOUND)', async () => {
      await expect(
        PurchaseService.updatePurchase(shopB_Id, draftPurchaseId, ownerUserId, {
          notes: 'Attempt cross-shop edit',
        })
      ).rejects.toThrow(/Purchase not found in this shop/i);
    });
  });

  describe('2b. Optional Field Clearing and Supplier Cache Semantics (P2-A3)', () => {
    let secondSupplierId: string;
    let clearableDraftId: string;

    beforeAll(async () => {
      const secondSupplier = await SupplierService.createSupplier(shopA_Id, ownerUserId, {
        name: 'Second Active Supplier',
      });
      secondSupplierId = secondSupplier._id.toHexString();

      const draft = await PurchaseService.createPurchase(shopA_Id, ownerUserId, {
        supplierId: activeSupplierId,
        invoiceNumber: 'INV-CLEAR-001',
        notes: 'Original purchase notes',
        items: [
          {
            productId: standaloneProductId,
            orderedQuantity: 3,
            unitCostPaise: 4000,
            taxRatePct: 0,
            discountPaise: 0,
          },
        ],
      });
      clearableDraftId = draft._id.toHexString();
    });

    it('2b.1 should preserve omitted supplier, invoice, and notes fields', async () => {
      const updated = await PurchaseService.updatePurchase(shopA_Id, clearableDraftId, ownerUserId, {
        notes: 'Updated notes only',
      });

      expect(updated.supplierName).toBe('Kerala Mobile Spares Wholesaler');
      expect(updated.invoiceNumber).toBe('INV-CLEAR-001');
      expect(updated.notes).toBe('Updated notes only');
      const supplierDocId = (updated.supplierId as any)?._id
        ? (updated.supplierId as any)._id.toString()
        : updated.supplierId?.toString();
      expect(supplierDocId).toBe(activeSupplierId);
      expect(updated.subtotalPaise).toBe(12000);
    });

    it('2b.2 should clear supplierId and cached supplierName atomically while preserving other fields', async () => {
      const updated = await PurchaseService.updatePurchase(shopA_Id, clearableDraftId, ownerUserId, {
        supplierId: null,
      });

      expect(updated.supplierId).toBeNull();
      expect(updated.supplierName).toBeUndefined();
      expect(updated.invoiceNumber).toBe('INV-CLEAR-001');
      expect(updated.notes).toBe('Updated notes only');

      const stored = await Purchase.findById(clearableDraftId).lean();
      expect(stored?.supplierId).toBeNull();
      expect(stored).not.toHaveProperty('supplierName');
      expect(stored?.invoiceNumber).toBe('INV-CLEAR-001');
      expect(stored?.notes).toBe('Updated notes only');
    });

    it('2b.3 should clear invoiceNumber and notes with explicit null while preserving items and totals', async () => {
      const updated = await PurchaseService.updatePurchase(shopA_Id, clearableDraftId, ownerUserId, {
        invoiceNumber: null,
        notes: null,
      });

      expect(updated.invoiceNumber).toBeUndefined();
      expect(updated.notes).toBeUndefined();
      expect(updated.supplierId).toBeNull();
      expect(updated.items).toHaveLength(1);
      expect(updated.subtotalPaise).toBe(12000);

      const stored = await Purchase.findById(clearableDraftId).lean();
      expect(stored).not.toHaveProperty('invoiceNumber');
      expect(stored).not.toHaveProperty('notes');
      expect(stored).not.toHaveProperty('supplierName');
      expect(stored?.supplierId).toBeNull();
      expect(stored?.items).toHaveLength(1);
    });

    it('2b.4 should set supplierId and refresh supplierName when assigning a valid supplier', async () => {
      const updated = await PurchaseService.updatePurchase(shopA_Id, clearableDraftId, ownerUserId, {
        supplierId: secondSupplierId,
      });

      expect(updated.supplierName).toBe('Second Active Supplier');
      const supplierDocId = (updated.supplierId as any)?._id
        ? (updated.supplierId as any)._id.toString()
        : updated.supplierId?.toString();
      expect(supplierDocId).toBe(secondSupplierId);
      expect(updated.invoiceNumber).toBeUndefined();
      expect(updated.notes).toBeUndefined();

      const stored = await Purchase.findById(clearableDraftId).lean();
      expect(stored?.supplierId?.toString()).toBe(secondSupplierId);
      expect(stored?.supplierName).toBe('Second Active Supplier');
      expect(stored).not.toHaveProperty('invoiceNumber');
      expect(stored).not.toHaveProperty('notes');
    });
  });

  describe('3. Purchase Confirmation (Lifecycle & Invariant Verification)', () => {
    it('3.1 should confirm a draft purchase without modifying inventory or StockMovement', async () => {
      // Check initial inventory
      const initialInv = await Inventory.findOne({
        shopId: shopA_Id,
        productId: standaloneProductId,
      }).select('+quantityOnHand');
      const initialStock = initialInv?.quantityOnHand ?? 0;
      const initialMovements = await StockMovement.countDocuments({ shopId: shopA_Id });

      const draft = await PurchaseService.createPurchase(shopA_Id, ownerUserId, {
        supplierId: activeSupplierId,
        items: [
          {
            productId: standaloneProductId,
            orderedQuantity: 15,
            unitCostPaise: 4500,
            taxRatePct: 0,
            discountPaise: 0,
          },
        ],
      });

      const confirmed = await PurchaseService.confirmPurchase(
        shopA_Id,
        draft._id.toHexString(),
        ownerUserId
      );

      expect(confirmed.status).toBe('confirmed');

      // CRITICAL INVARIANT: Inventory MUST NOT CHANGE
      const postInv = await Inventory.findOne({
        shopId: shopA_Id,
        productId: standaloneProductId,
      }).select('+quantityOnHand');
      expect(postInv?.quantityOnHand).toBe(initialStock);

      // CRITICAL INVARIANT: No StockMovement created
      const postMovements = await StockMovement.countDocuments({ shopId: shopA_Id });
      expect(postMovements).toBe(initialMovements);
    });

    it('3.2 should reject confirming a draft with no line items (PURCHASE_NO_ITEMS)', async () => {
      const emptyDraft = await PurchaseService.createPurchase(shopA_Id, ownerUserId, {
        items: [],
      });

      await expect(
        PurchaseService.confirmPurchase(shopA_Id, emptyDraft._id.toHexString(), ownerUserId)
      ).rejects.toThrow(/Purchase must have at least one line item/i);
    });

    it('3.3 should reject confirming a purchase that is already confirmed (PURCHASE_NOT_DRAFT)', async () => {
      const draft = await PurchaseService.createPurchase(shopA_Id, ownerUserId, {
        items: [
          {
            productId: standaloneProductId,
            orderedQuantity: 5,
            unitCostPaise: 4000,
            taxRatePct: 0,
            discountPaise: 0,
          },
        ],
      });
      await PurchaseService.confirmPurchase(shopA_Id, draft._id.toHexString(), ownerUserId);

      // Attempt second confirmation
      await expect(
        PurchaseService.confirmPurchase(shopA_Id, draft._id.toHexString(), ownerUserId)
      ).rejects.toThrow(/Only draft purchases can be confirmed/i);
    });

    it('3.4 should reject editing a confirmed purchase (PURCHASE_CANNOT_BE_EDITED)', async () => {
      const draft = await PurchaseService.createPurchase(shopA_Id, ownerUserId, {
        items: [
          {
            productId: standaloneProductId,
            orderedQuantity: 5,
            unitCostPaise: 4000,
            taxRatePct: 0,
            discountPaise: 0,
          },
        ],
      });
      const confirmed = await PurchaseService.confirmPurchase(
        shopA_Id,
        draft._id.toHexString(),
        ownerUserId
      );

      await expect(
        PurchaseService.updatePurchase(shopA_Id, confirmed._id.toHexString(), ownerUserId, {
          notes: 'Attempting edit on confirmed purchase',
        })
      ).rejects.toThrow(/Only draft purchases can be edited/i);
    });
  });

  describe('4. Purchase Cancellation & RBAC Ownership Rules', () => {
    it('4.1 should allow Owner to cancel a draft purchase', async () => {
      const draft = await PurchaseService.createPurchase(shopA_Id, managerUserId, {
        items: [
          {
            productId: standaloneProductId,
            orderedQuantity: 5,
            unitCostPaise: 4000,
            taxRatePct: 0,
            discountPaise: 0,
          },
        ],
      });

      const cancelled = await PurchaseService.cancelPurchase(
        shopA_Id,
        draft._id.toHexString(),
        ownerUserId,
        'owner'
      );
      expect(cancelled.status).toBe('cancelled');
    });

    it('4.2 should allow Owner to cancel a confirmed purchase', async () => {
      const draft = await PurchaseService.createPurchase(shopA_Id, ownerUserId, {
        items: [
          {
            productId: standaloneProductId,
            orderedQuantity: 5,
            unitCostPaise: 4000,
            taxRatePct: 0,
            discountPaise: 0,
          },
        ],
      });
      await PurchaseService.confirmPurchase(shopA_Id, draft._id.toHexString(), ownerUserId);

      const cancelled = await PurchaseService.cancelPurchase(
        shopA_Id,
        draft._id.toHexString(),
        ownerUserId,
        'owner'
      );
      expect(cancelled.status).toBe('cancelled');
    });

    it('4.3 should allow Manager to cancel their OWN draft purchase', async () => {
      const draft = await PurchaseService.createPurchase(shopA_Id, managerUserId, {
        items: [
          {
            productId: standaloneProductId,
            orderedQuantity: 2,
            unitCostPaise: 4000,
            taxRatePct: 0,
            discountPaise: 0,
          },
        ],
      });

      const cancelled = await PurchaseService.cancelPurchase(
        shopA_Id,
        draft._id.toHexString(),
        managerUserId,
        'manager'
      );
      expect(cancelled.status).toBe('cancelled');
    });

    it("4.4 should reject Manager cancelling ANOTHER manager's draft purchase (PURCHASE_CANNOT_BE_CANCELLED)", async () => {
      const draft = await PurchaseService.createPurchase(shopA_Id, otherManagerUserId, {
        items: [
          {
            productId: standaloneProductId,
            orderedQuantity: 2,
            unitCostPaise: 4000,
            taxRatePct: 0,
            discountPaise: 0,
          },
        ],
      });

      await expect(
        PurchaseService.cancelPurchase(
          shopA_Id,
          draft._id.toHexString(),
          managerUserId,
          'manager'
        )
      ).rejects.toThrow(/Managers can only cancel purchases they created/i);
    });

    it('4.5 should reject Manager cancelling a CONFIRMED purchase (PURCHASE_CANNOT_BE_CANCELLED)', async () => {
      const draft = await PurchaseService.createPurchase(shopA_Id, managerUserId, {
        items: [
          {
            productId: standaloneProductId,
            orderedQuantity: 2,
            unitCostPaise: 4000,
            taxRatePct: 0,
            discountPaise: 0,
          },
        ],
      });
      await PurchaseService.confirmPurchase(shopA_Id, draft._id.toHexString(), ownerUserId);

      await expect(
        PurchaseService.cancelPurchase(
          shopA_Id,
          draft._id.toHexString(),
          managerUserId,
          'manager'
        )
      ).rejects.toThrow(/Managers can only cancel draft purchases/i);
    });

    it('4.6 should reject cancelling an already cancelled purchase (PURCHASE_ALREADY_CANCELLED)', async () => {
      const draft = await PurchaseService.createPurchase(shopA_Id, ownerUserId, {
        items: [
          {
            productId: standaloneProductId,
            orderedQuantity: 2,
            unitCostPaise: 4000,
            taxRatePct: 0,
            discountPaise: 0,
          },
        ],
      });
      await PurchaseService.cancelPurchase(
        shopA_Id,
        draft._id.toHexString(),
        ownerUserId,
        'owner'
      );

      await expect(
        PurchaseService.cancelPurchase(
          shopA_Id,
          draft._id.toHexString(),
          ownerUserId,
          'owner'
        )
      ).rejects.toThrow(/Purchase is already cancelled/i);
    });
  });

  describe('5. Full-Payment Recording & Concurrency Safety', () => {
    it('5.1 should record full payment for a purchase and update payment status to paid', async () => {
      const draft = await PurchaseService.createPurchase(shopA_Id, ownerUserId, {
        items: [
          {
            productId: standaloneProductId,
            orderedQuantity: 10,
            unitCostPaise: 5000, // ₹50.00 -> grandTotal = 50,000 paise (₹500.00)
            taxRatePct: 0,
            discountPaise: 0,
          },
        ],
      });

      const paidPurchase = await PurchaseService.recordPayment(
        shopA_Id,
        draft._id.toHexString(),
        ownerUserId,
        {
          method: 'upi',
          paymentReference: 'UPI/REF/1234567890',
        }
      );

      expect(paidPurchase.payment.status).toBe('paid');
      expect(paidPurchase.payment.paidAmountPaise).toBe(50000); // Equal to grandTotalPaise
      expect(paidPurchase.payment.method).toBe('upi');
      expect(paidPurchase.payment.paymentReference).toBe('UPI/REF/1234567890');
      expect(paidPurchase.payment.recordedBy?.toString()).toBe(ownerUserId);
      expect(paidPurchase.payment.paymentDate).toBeInstanceOf(Date);
    });

    it('5.2 should reject duplicate payment recording on already paid purchase (PAYMENT_ALREADY_RECORDED)', async () => {
      const draft = await PurchaseService.createPurchase(shopA_Id, ownerUserId, {
        items: [
          {
            productId: standaloneProductId,
            orderedQuantity: 2,
            unitCostPaise: 5000,
            taxRatePct: 0,
            discountPaise: 0,
          },
        ],
      });

      // First payment succeeds
      await PurchaseService.recordPayment(
        shopA_Id,
        draft._id.toHexString(),
        ownerUserId,
        { method: 'cash' }
      );

      // Second payment attempt must fail
      await expect(
        PurchaseService.recordPayment(
          shopA_Id,
          draft._id.toHexString(),
          ownerUserId,
          { method: 'cash' }
        )
      ).rejects.toThrow(/Payment has already been recorded/i);
    });

    it('5.3 should reject payment on a cancelled purchase (PURCHASE_ALREADY_CANCELLED)', async () => {
      const draft = await PurchaseService.createPurchase(shopA_Id, ownerUserId, {
        items: [
          {
            productId: standaloneProductId,
            orderedQuantity: 2,
            unitCostPaise: 5000,
            taxRatePct: 0,
            discountPaise: 0,
          },
        ],
      });
      await PurchaseService.cancelPurchase(
        shopA_Id,
        draft._id.toHexString(),
        ownerUserId,
        'owner'
      );

      await expect(
        PurchaseService.recordPayment(
          shopA_Id,
          draft._id.toHexString(),
          ownerUserId,
          { method: 'cash' }
        )
      ).rejects.toThrow(/Cannot record payment for a cancelled purchase/i);
    });

    it('5.4 should reject payment on cross-shop purchase (PURCHASE_NOT_FOUND)', async () => {
      const draft = await PurchaseService.createPurchase(shopA_Id, ownerUserId, {
        items: [
          {
            productId: standaloneProductId,
            orderedQuantity: 2,
            unitCostPaise: 5000,
            taxRatePct: 0,
            discountPaise: 0,
          },
        ],
      });

      await expect(
        PurchaseService.recordPayment(
          shopB_Id, // Wrong shop!
          draft._id.toHexString(),
          ownerUserId,
          { method: 'cash' }
        )
      ).rejects.toThrow(/Purchase not found in this shop/i);
    });
  });

  describe('6. Purchase Listing & Filtering', () => {
    it('6.1 should filter purchases by shopId (Tenant Isolation)', async () => {
      // List shopA purchases
      const listA = await PurchaseService.listPurchases(shopA_Id, {});
      expect(listA.purchases.length).toBeGreaterThan(0);
      listA.purchases.forEach((p) => {
        expect(p.shopId.toString()).toBe(shopA_Id);
      });

      // List shopB purchases (should be empty)
      const listB = await PurchaseService.listPurchases(shopB_Id, {});
      expect(listB.purchases.length).toBe(0);
      expect(listB.total).toBe(0);
    });

    it('6.2 should filter purchases by status and supplierId', async () => {
      const res = await PurchaseService.listPurchases(shopA_Id, {
        status: 'draft',
        supplierId: activeSupplierId,
      });

      expect(res.purchases.length).toBeGreaterThan(0);
      res.purchases.forEach((p) => {
        expect(p.status).toBe('draft');
        const supplierDocId = (p.supplierId as any)?._id
          ? (p.supplierId as any)._id.toString()
          : p.supplierId?.toString();
        expect(supplierDocId).toBe(activeSupplierId);
      });
    });

    it('6.3 should include the whole date-only end day in the shop timezone and exclude the next local day', async () => {
      const shopC_Id = new mongoose.Types.ObjectId().toHexString();
      await Purchase.deleteMany({ shopId: shopC_Id });
      const mk = (purchaseDate: string) =>
        Purchase.create({
          shopId: shopC_Id,
          supplierId: activeSupplierId,
          purchaseDate: new Date(purchaseDate),
          taxMode: 'exclusive',
          status: 'draft',
          items: [],
          subtotalPaise: 0,
          totalDiscountPaise: 0,
          totalTaxPaise: 0,
          grandTotalPaise: 0,
          payment: { status: 'unpaid', paidAmountPaise: 0 },
          createdBy: ownerUserId,
          updatedBy: ownerUserId,
        });
      // Asia/Kolkata 2026-12-24 spans 2026-12-23T18:30Z .. 2026-12-24T18:30Z (exclusive).
      await mk('2026-12-23T18:30:00.000Z'); // 00:00:00.000 IST on the 24th -> included
      await mk('2026-12-24T18:29:59.999Z'); // 23:59:59.999 IST on the 24th -> included
      await mk('2026-12-24T18:30:00.000Z'); // 00:00:00.000 IST on the 25th -> excluded
      await mk('2026-12-23T18:29:59.999Z'); // 23:59:59.999 IST on the 23rd -> excluded

      const res = await PurchaseService.listPurchases(
        shopC_Id,
        { from: '2026-12-24', to: '2026-12-24' },
        'Asia/Kolkata'
      );
      expect(res.total).toBe(2);
      const dates = res.purchases.map((p) => new Date(p.purchaseDate).toISOString()).sort();
      expect(dates).toEqual(['2026-12-23T18:30:00.000Z', '2026-12-24T18:29:59.999Z']);

      await Purchase.deleteMany({ shopId: shopC_Id });
    });

    it('6.4 should propagate the authorized shop timezone (Asia/Dubai differs from Asia/Kolkata)', async () => {
      const f = PurchaseService.buildPurchaseDateFilter('2026-12-24', '2026-12-24', 'Asia/Dubai');
      expect(f.$gte?.toISOString()).toBe('2026-12-23T20:00:00.000Z');
      expect(f.$lt?.toISOString()).toBe('2026-12-24T20:00:00.000Z');
    });
  });
});

describe('6b. Purchase date filter construction (pure, no DB required)', () => {
  it('builds inclusive start / exclusive next-day end in the shop timezone', () => {
    const f = PurchaseService.buildPurchaseDateFilter('2026-12-24', '2026-12-24', 'Asia/Kolkata');
    expect(f.$gte?.toISOString()).toBe('2026-12-23T18:30:00.000Z');
    expect(f.$lt?.toISOString()).toBe('2026-12-24T18:30:00.000Z');
    expect(f.$lte).toBeUndefined();
  });

  it('preserves explicit timestamp instants as inclusive $gte/$lte', () => {
    const f = PurchaseService.buildPurchaseDateFilter('2026-12-24T00:00:00Z', '2026-12-24T23:59:59.999Z', 'Asia/Kolkata');
    expect(f.$gte?.getTime()).toBe(Date.UTC(2026, 11, 24));
    expect(f.$lte?.getTime()).toBe(Date.UTC(2026, 11, 24, 23, 59, 59, 999));
  });

  it('falls back to Asia/Kolkata for missing/invalid stored timezone', () => {
    const missing = PurchaseService.buildPurchaseDateFilter(undefined, '2026-12-24');
    expect(missing.$lt?.toISOString()).toBe('2026-12-24T18:30:00.000Z');
    const invalid = PurchaseService.buildPurchaseDateFilter(undefined, '2026-12-24', 'Invalid/Zone');
    expect(invalid.$lt?.toISOString()).toBe('2026-12-24T18:30:00.000Z');
  });

  it('rejects reversed and mixed-format empty effective intervals with INVALID_DATE_RANGE', () => {
    const codeOf = (fn: () => unknown) => {
      try {
        fn();
        return null;
      } catch (e) {
        return (e as { code?: string }).code;
      }
    };
    expect(codeOf(() => PurchaseService.buildPurchaseDateFilter('2026-12-25', '2026-12-24', 'Asia/Kolkata'))).toBe(
      'INVALID_DATE_RANGE'
    );
    expect(
      codeOf(() => PurchaseService.buildPurchaseDateFilter('2026-12-24T18:30:00Z', '2026-12-24', 'Asia/Kolkata'))
    ).toBe('INVALID_DATE_RANGE');
    expect(codeOf(() => PurchaseService.buildPurchaseDateFilter('2026-02-30', undefined, 'Asia/Kolkata'))).toBe(
      'INVALID_DATE_RANGE'
    );
  });
});
