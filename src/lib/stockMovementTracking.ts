import {
  collection,
  doc,
  getDocs,
  serverTimestamp,
  setDoc,
  writeBatch,
  type Transaction,
} from "firebase/firestore";

import { movementTimestamp, type MovementRecord } from "@/lib/analytics";
import { db } from "@/lib/firebase";

export const STOCK_MOVEMENT_COLLECTION = "analyticsStockMovement";

export type StockMovementBaseline = {
  id: string;
  productId: string;
  productName: string;
  startingStock: number;
  baselineAt?: unknown;
};

export function getBaselineTimestamp(baseline: StockMovementBaseline): number {
  const createdAt = baseline.baselineAt;

  if (
    createdAt &&
    typeof createdAt === "object" &&
    "seconds" in createdAt
  ) {
    return (createdAt as { seconds: number }).seconds * 1000;
  }

  return 0;
}

export async function initializeStockMovementBaseline(params: {
  productId: string;
  productName: string;
  startingStock: number;
}) {
  await setDoc(doc(db, STOCK_MOVEMENT_COLLECTION, params.productId), {
    productId: params.productId,
    productName: params.productName.trim(),
    startingStock: Number(params.startingStock) || 0,
    baselineAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
}

export function createStockMovementBaselineInTransaction(
  transaction: Transaction,
  productId: string,
  productName: string,
  startingStock: number
) {
  transaction.set(doc(db, STOCK_MOVEMENT_COLLECTION, productId), {
    productId,
    productName: productName.trim(),
    startingStock: Number(startingStock) || 0,
    baselineAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
}

export function aggregateMovementsSinceBaseline(
  movements: MovementRecord[],
  baselineMs: number,
  productId: string
) {
  let purchases = 0;
  let sales = 0;
  let sampling = 0;

  if (baselineMs <= 0) {
    return { purchases, sales, sampling };
  }

  movements.forEach((movement) => {
    if (String(movement.productId ?? "") !== productId) {
      return;
    }

    if (movementTimestamp(movement) < baselineMs) {
      return;
    }

    const change = Number(movement.quantityChange ?? 0);
    const type = String(movement.movementType ?? "");

    if (type === "Purchase" || type === "Purchase Invoice") {
      purchases += Math.max(0, change);
    } else if (type === "Sale" || type === "Sales Invoice") {
      sales += Math.abs(Math.min(0, change));
    } else if (type === "Sampling") {
      sampling += Math.abs(Math.min(0, change));
    }
  });

  return { purchases, sales, sampling };
}

export type StockMovementRow = {
  productId: string;
  productName: string;
  startingStock: number;
  purchases: number;
  sales: number;
  sampling: number;
  currentStock: number;
};

export function buildStockMovementRows(params: {
  baselines: StockMovementBaseline[];
  movements: MovementRecord[];
  inventoryById: Map<string, { productName: string; currentStock: number }>;
}): StockMovementRow[] {
  return params.baselines
    .map((baseline) => {
      const inventory = params.inventoryById.get(baseline.productId);
      const baselineMs = getBaselineTimestamp(baseline);
      const totals = aggregateMovementsSinceBaseline(
        params.movements,
        baselineMs,
        baseline.productId
      );

      return {
        productId: baseline.productId,
        productName: inventory?.productName ?? baseline.productName,
        startingStock: Number(baseline.startingStock ?? 0),
        purchases: totals.purchases,
        sales: totals.sales,
        sampling: totals.sampling,
        currentStock: Number(inventory?.currentStock ?? baseline.startingStock ?? 0),
      };
    })
    .sort((a, b) => a.productName.localeCompare(b.productName));
}

export async function resetStockMovementBaselines(
  products: Array<{ id: string; productName: string; currentStock: number }>
) {
  const batch = writeBatch(db);
  const inventoryIds = new Set<string>();

  products.forEach((product) => {
    inventoryIds.add(product.id);

    batch.set(doc(db, STOCK_MOVEMENT_COLLECTION, product.id), {
      productId: product.id,
      productName: String(product.productName ?? "").trim(),
      startingStock: Number(product.currentStock) || 0,
      baselineAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  });

  const existingSnapshot = await getDocs(
    collection(db, STOCK_MOVEMENT_COLLECTION)
  );

  existingSnapshot.docs.forEach((document) => {
    if (!inventoryIds.has(document.id)) {
      batch.delete(document.ref);
    }
  });

  await batch.commit();
}
