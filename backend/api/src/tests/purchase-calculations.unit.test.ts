import { describe, it, expect } from 'vitest';
import { computePurchaseTotals } from '../services/purchase.service.js';

describe('Purchase Financial Calculations Unit Tests (Phase 4B)', () => {
  it('Example 1: Standard Tax-Free Purchase (0% GST, 5 units @ ₹120.00, ₹0 disc)', () => {
    const result = computePurchaseTotals(
      [
        {
          orderedQuantity: 5,
          unitCostPaise: 12000, // ₹120.00 in paise
          taxRatePct: 0,
          discountPaise: 0,
        },
      ],
      'exclusive'
    );

    expect(result.subtotalPaise).toBe(60000); // ₹600.00
    expect(result.totalDiscountPaise).toBe(0);
    expect(result.totalTaxPaise).toBe(0);
    expect(result.grandTotalPaise).toBe(60000); // ₹600.00
    expect(result.lineCalculations[0].lineNetPaise).toBe(60000);
    expect(result.lineCalculations[0].lineTaxPaise).toBe(0);
    expect(result.lineCalculations[0].lineTotalPaise).toBe(60000);
  });

  it('Example 2: Tax-Exclusive 18% GST (3 units @ ₹200.00, ₹50.00 line discount)', () => {
    const result = computePurchaseTotals(
      [
        {
          orderedQuantity: 3,
          unitCostPaise: 20000, // ₹200.00
          taxRatePct: 18,
          discountPaise: 5000, // ₹50.00
        },
      ],
      'exclusive'
    );

    // lineSubtotal = 3 * 20000 = 60000
    // lineNet = 60000 - 5000 = 55000
    // lineTax = round(55000 * 18 / 100) = 9900
    // lineTotal = 55000 + 9900 = 64900 (₹649.00)
    expect(result.subtotalPaise).toBe(60000);
    expect(result.totalDiscountPaise).toBe(5000);
    expect(result.totalTaxPaise).toBe(9900);
    expect(result.grandTotalPaise).toBe(64900);
    expect(result.lineCalculations[0].lineTotalPaise).toBe(64900);
  });

  it('Example 3: Tax-Inclusive 18% GST (1 unit @ ₹118.00 invoice price, NO double-counting)', () => {
    const result = computePurchaseTotals(
      [
        {
          orderedQuantity: 1,
          unitCostPaise: 11800, // ₹118.00 (inclusive of 18% GST)
          taxRatePct: 18,
          discountPaise: 0,
        },
      ],
      'inclusive'
    );

    // lineSubtotal = 11800
    // lineNet = 11800
    // lineTax = round(11800 * 18 / 118) = 1800 (₹18.00 extracted GST)
    // lineTotal = 11800 (payable amount remains ₹118.00)
    // grandTotal = 11800 (tax is NOT added on top!)
    expect(result.subtotalPaise).toBe(11800);
    expect(result.totalDiscountPaise).toBe(0);
    expect(result.totalTaxPaise).toBe(1800);
    expect(result.grandTotalPaise).toBe(11800);
    expect(result.lineCalculations[0].lineTaxPaise).toBe(1800);
    expect(result.lineCalculations[0].lineTotalPaise).toBe(11800);
  });

  it('Example 4: Round-Half-Up Rounding (1 unit @ ₹99.50, 5% GST, exclusive)', () => {
    const result = computePurchaseTotals(
      [
        {
          orderedQuantity: 1,
          unitCostPaise: 9950, // ₹99.50
          taxRatePct: 5,
          discountPaise: 0,
        },
      ],
      'exclusive'
    );

    // lineNet = 9950
    // 9950 * 5 / 100 = 497.5
    // Math.round(497.5) = 498
    // lineTotal = 9950 + 498 = 10448 (₹104.48)
    expect(result.subtotalPaise).toBe(9950);
    expect(result.totalTaxPaise).toBe(498);
    expect(result.grandTotalPaise).toBe(10448);
  });

  it('should reject when line discount exceeds line subtotal with DISCOUNT_EXCEEDS_LINE_AMOUNT', () => {
    expect(() =>
      computePurchaseTotals([
        {
          orderedQuantity: 1,
          unitCostPaise: 5000,
          discountPaise: 6000, // Exceeds ₹50.00
        },
      ])
    ).toThrow(/Discount cannot exceed line subtotal/i);
  });

  it('should return zero totals when items list is empty (draft initialization)', () => {
    const result = computePurchaseTotals([]);
    expect(result.subtotalPaise).toBe(0);
    expect(result.totalDiscountPaise).toBe(0);
    expect(result.totalTaxPaise).toBe(0);
    expect(result.grandTotalPaise).toBe(0);
    expect(result.lineCalculations).toHaveLength(0);
  });

  it('should correctly sum multiple line items with different tax rates and discounts', () => {
    const result = computePurchaseTotals(
      [
        { orderedQuantity: 2, unitCostPaise: 10000, taxRatePct: 0, discountPaise: 1000 }, // net: 19000, tax: 0, total: 19000
        { orderedQuantity: 1, unitCostPaise: 20000, taxRatePct: 18, discountPaise: 0 },  // net: 20000, tax: 3600, total: 23600
      ],
      'exclusive'
    );

    expect(result.subtotalPaise).toBe(40000); // 20000 + 20000
    expect(result.totalDiscountPaise).toBe(1000);
    expect(result.totalTaxPaise).toBe(3600);
    expect(result.grandTotalPaise).toBe(42600); // (40000 - 1000) + 3600 = 42600
  });
});
