import { describe, expect, it } from 'vitest';
import {
  applyStockDeltaBatchToProduct,
  computeUpdatedProductFromDelta,
} from '../atomicStockSync';
import { Product } from '../../types';

describe('Atomic Stock Delta Sync', () => {
  const baseProduct: Product = {
    id: 'prod-sugar-1',
    tenantId: 'tenant-1',
    name: 'Kakira Sugar 1kg',
    category: 'Groceries',
    buyingPrice: 3200,
    sellingPrice: 4000,
    currentStock: 50,
    branchStock: {
      'branch-kampala': 30,
      'branch-entebbe': 20,
    },
    minStockLevel: 10,
    unit: 'pcs',
    batches: [
      {
        id: 'lot-1',
        batchNumber: 'LOT-AUG',
        expiryDate: '2026-08-15',
        quantity: 12,
        branchId: 'branch-kampala',
      },
      {
        id: 'lot-2',
        batchNumber: 'LOT-NOV',
        expiryDate: '2026-11-30',
        quantity: 18,
        branchId: 'branch-kampala',
      },
    ],
    status: 'active',
    createdAt: '2026-01-01T00:00:00.000Z',
  };

  it('prevents concurrent branch checkouts from overwriting each other when replayed via deltas', () => {
    // Counter 1 in Kampala sells 4 bags while offline or concurrently
    const afterKampala = computeUpdatedProductFromDelta(baseProduct, {
      id: 'prod-sugar-1',
      branchId: 'branch-kampala',
      branchIds: ['branch-kampala', 'branch-entebbe'],
      qtyDelta: -4,
    });

    // Counter 2 in Entebbe sells 3 bags against the latest server state (not overwriting Kampala)
    const afterBoth = computeUpdatedProductFromDelta(afterKampala, {
      id: 'prod-sugar-1',
      branchId: 'branch-entebbe',
      branchIds: ['branch-kampala', 'branch-entebbe'],
      qtyDelta: -3,
    });

    expect(afterBoth.branchStock?.['branch-kampala']).toBe(26);
    expect(afterBoth.branchStock?.['branch-entebbe']).toBe(17);
    expect(afterBoth.currentStock).toBe(43);
  });

  it('applies multiple queued offline deltas cleanly in sequence and deducts FEFO lots accurately', () => {
    const finalProd = applyStockDeltaBatchToProduct(baseProduct, [
      {
        id: 'prod-sugar-1',
        branchId: 'branch-kampala',
        branchIds: ['branch-kampala', 'branch-entebbe'],
        qtyDelta: -10,
      },
      {
        id: 'prod-sugar-1',
        branchId: 'branch-kampala',
        branchIds: ['branch-kampala', 'branch-entebbe'],
        qtyDelta: -5,
      },
      {
        id: 'prod-sugar-1',
        branchId: 'branch-kampala',
        branchIds: ['branch-kampala', 'branch-entebbe'],
        qtyDelta: 2, // Refund / return of 2 units
      },
    ]);

    expect(finalProd.branchStock?.['branch-kampala']).toBe(17);
    expect(finalProd.branchStock?.['branch-entebbe']).toBe(20);
    expect(finalProd.currentStock).toBe(37);

    // First lot had 12; -10 -> 2 left; -5 empties lot-1 and takes 3 from lot-2 -> 15 left; +2 returns to lot-2 -> 17
    expect(finalProd.batches?.find((b) => b.id === 'lot-1')).toBeUndefined();
    expect(finalProd.batches?.find((b) => b.id === 'lot-2')?.quantity).toBe(17);
  });

  it('respects useFefo: false for manual non-batch stock transfers/adjustments', () => {
    const adjusted = computeUpdatedProductFromDelta(baseProduct, {
      id: 'prod-sugar-1',
      branchId: 'branch-kampala',
      branchIds: ['branch-kampala', 'branch-entebbe'],
      qtyDelta: -5,
      useFefo: false,
    });

    expect(adjusted.branchStock?.['branch-kampala']).toBe(25);
    expect(adjusted.batches?.find((b) => b.id === 'lot-1')?.quantity).toBe(12);
  });
});
