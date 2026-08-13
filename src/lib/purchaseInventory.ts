import {
  collection,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  where,
  type DocumentReference,
  type Transaction,
} from "firebase/firestore";

import { db } from "@/lib/firebase";
import { createStockMovementBaselineInTransaction } from "@/lib/stockMovementTracking";

export function generatePurchaseSku(productName: string) {
  const slug = productName
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 20);

  return `PO-${slug || "ITEM"}-${Date.now().toString(36).slice(-4).toUpperCase()}`;
}

export async function findInventoryProductRef(productName: string) {
  const trimmed = productName.trim();

  if (!trimmed) {
    return null;
  }

  const snapshot = await getDocs(
    query(
      collection(db, "inventory"),
      where("productName", "==", trimmed),
      limit(2)
    )
  );

  if (snapshot.empty) {
    return null;
  }

  if (snapshot.size > 1) {
    throw new Error(`Multiple inventory records found for "${trimmed}".`);
  }

  const document = snapshot.docs[0];

  return {
    ref: document.ref,
    id: document.id,
    data: document.data(),
  };
}

export type ResolvedInventoryProduct = {
  ref: DocumentReference;
  id: string;
  data: Record<string, unknown> | null;
  isNew: boolean;
};

export async function resolveInventoryProduct(
  productName: string
): Promise<ResolvedInventoryProduct> {
  const trimmed = productName.trim();

  if (!trimmed) {
    throw new Error("Product name is required.");
  }

  const existing = await findInventoryProductRef(trimmed);

  if (existing) {
    return {
      ref: existing.ref,
      id: existing.id,
      data: existing.data,
      isNew: false,
    };
  }

  const ref = doc(collection(db, "inventory"));

  return {
    ref,
    id: ref.id,
    data: null,
    isNew: true,
  };
}

export function createInventoryProductInTransaction(
  transaction: Transaction,
  ref: DocumentReference,
  productName: string
) {
  transaction.set(ref, {
    productName: productName.trim(),
    sku: generatePurchaseSku(productName),
    category: "",
    currentStock: 0,
    minStock: 0,
    unitsSold: 0,
    unitsSampled: 0,
    createdAt: serverTimestamp(),
  });

  createStockMovementBaselineInTransaction(
    transaction,
    ref.id,
    productName,
    0
  );

  return {
    currentStock: 0,
    unitsSold: 0,
    unitsSampled: 0,
  };
}
