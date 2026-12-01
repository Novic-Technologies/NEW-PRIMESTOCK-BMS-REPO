import { doc, runTransaction } from 'firebase/firestore';
import { db } from '../firebase';
import { localDb } from '../services/db';
import { Product, StockDeltaOperation } from '../types';
import { applyBranchStockDelta } from './branchStock';
import { stripUndefined } from './firestoreUtils';
import { deductFefoBatches, restoreFefoBatches } from './inventoryMath';

/**
 * Pure computation of updated stock fields given a product snapshot and a quantity delta.
 * Applying deltas on top of the latest authoritative state prevents concurrent cashiers
 * or delayed offline syncs from clobbering each other's stock counts.
 */
export function computeUpdatedProductFromDelta(
  product: Product,
  op: StockDeltaOperation
): Product {
  const delta = Number(op.qtyDelta) || 0;
  if (delta === 0) return product;

  const stockUpdate = applyBranchStockDelta(product, op.branchId, delta, op.branchIds);
  const useFefo = op.useFefo !== false;

  let nextBatches = product.batches;
  if (useFefo && delta < 0 && Array.isArray(product.batches) && product.batches.length > 0) {
    const deducted = deductFefoBatches(product.batches, Math.abs(delta), op.branchId);
    nextBatches = deducted.updatedBatches;
  } else if (useFefo && delta > 0 && Array.isArray(product.batches) && product.batches.length > 0) {
    const restored = restoreFefoBatches(
      product.batches,
      delta,
      op.branchId,
      op.fallbackBatch
    );
    nextBatches = restored.updatedBatches;
  }

  return stripUndefined({
    ...product,
    currentStock: stockUpdate.currentStock,
    ...(stockUpdate.branchStock !== undefined ? { branchStock: stockUpdate.branchStock } : {}),
    ...(nextBatches !== undefined ? { batches: nextBatches } : {}),
  });
}

/**
 * Collapses multiple stock_delta operations on the same product against any starting
 * server/local snapshot (used both during offline queue reconciliation and tests).
 */
export function applyStockDeltaBatchToProduct(
  product: Product,
  ops: StockDeltaOperation[]
): Product {
  let current = product;
  for (const op of ops) {
    if (op.id === product.id) {
      current = computeUpdatedProductFromDelta(current, op);
    }
  }
  return current;
}

/**
 * Applies a list of stock deltas atomically inside a single Dexie read-write transaction.
 */
export async function applyLocalProductStockDeltas(
  ops: StockDeltaOperation[]
): Promise<Product[]> {
  if (ops.length === 0) return [];
  const results = new Map<string, Product>();

  await localDb.transaction('rw', [localDb.products], async () => {
    for (const op of ops) {
      const existing = results.get(op.id) || (await localDb.products.get(op.id)) || op.fallbackSnapshot;
      if (!existing) continue;
      const next = computeUpdatedProductFromDelta(existing, op);
      results.set(op.id, next);
    }
    const list = Array.from(results.values());
    if (list.length > 0) {
      await localDb.products.bulkPut(list);
    }
  });

  return Array.from(results.values());
}

/**
 * Executes an atomic Firestore transaction to apply a stock delta onto the latest server
 * Product document. Only updates fields permitted for all authenticated POS/inventory
 * staff in firestore.rules (`currentStock`, `branchStock`, `batches`), then syncs Dexie.
 */
export async function applyProductStockDeltaTransaction(
  tenantId: string,
  op: StockDeltaOperation
): Promise<Product | null> {
  const delta = Number(op.qtyDelta) || 0;
  if (!tenantId || !op.id) return null;

  const productRef = doc(db, `tenants/${tenantId}/products`, op.id);

  const updatedProduct = await runTransaction(db, async (tx) => {
    const snap = await tx.get(productRef);
    if (!snap.exists()) {
      if (!op.fallbackSnapshot) return null;
      const created = computeUpdatedProductFromDelta(op.fallbackSnapshot, op);
      tx.set(productRef, stripUndefined(created));
      return created;
    }

    const remoteProd = snap.data() as Product;
    if (delta === 0) return remoteProd;

    const nextProd = computeUpdatedProductFromDelta(remoteProd, op);

    // Strictly touch only stock fields so cashiers pass firestore.rules
    // incoming().diff(existing()).affectedKeys().hasOnly(['currentStock', 'branchStock', 'batches'])
    const patch: Record<string, unknown> = {
      currentStock: nextProd.currentStock,
    };
    if (nextProd.branchStock !== undefined) {
      patch.branchStock = stripUndefined(nextProd.branchStock);
    }
    if (nextProd.batches !== undefined) {
      patch.batches = stripUndefined(nextProd.batches);
    }

    tx.update(productRef, patch);
    return nextProd;
  });

  if (updatedProduct) {
    await localDb.products.put(stripUndefined(updatedProduct));
  }

  return updatedProduct;
}
