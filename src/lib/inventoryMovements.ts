import {
  serverTimestamp,
  type DocumentReference,
  type Transaction,
} from "firebase/firestore";

export type MovementType =
  | "Sale"
  | "Sales Invoice"
  | "Sampling"
  | "Purchase"
  | "Purchase Invoice";

export type InventoryMovement = {
  id: string;
  productId: string;
  productName: string;
  movementType: MovementType;
  quantityChange: number;
  previousStock: number;
  newStock: number;
  relatedDocumentId: string;
  relatedCollection: string;
  performedBy: string;
  createdAt?: unknown;
};

export type StockAdjustmentInput = {
  productId: string;
  productName: string;
  quantityChange: number;
  movementType: MovementType;
  relatedDocumentId: string;
  relatedCollection: string;
  performedBy?: string;
  unitsSoldDelta?: number;
  unitsSampledDelta?: number;
};

export type StockAdjustmentResult = {
  previousStock: number;
  newStock: number;
};

export function applyStockAdjustmentInTransaction(
  transaction: Transaction,
  inventoryRef: DocumentReference,
  inventoryData: Record<string, unknown>,
  movementRef: DocumentReference,
  adjustment: StockAdjustmentInput
): StockAdjustmentResult {
  const previousStock = Number(inventoryData.currentStock ?? 0);
  const newStock = previousStock + adjustment.quantityChange;

  if (newStock < 0) {
    throw new Error(
      `Not enough stock for ${adjustment.productName}. Available stock: ${previousStock}.`
    );
  }

  const updatePayload: Record<string, number> = {
    currentStock: newStock,
  };

  if (adjustment.unitsSoldDelta !== undefined) {
    updatePayload.unitsSold =
      Number(inventoryData.unitsSold ?? 0) + adjustment.unitsSoldDelta;
  }

  if (adjustment.unitsSampledDelta !== undefined) {
    updatePayload.unitsSampled =
      Number(inventoryData.unitsSampled ?? 0) + adjustment.unitsSampledDelta;
  }

  transaction.update(inventoryRef, updatePayload);
  transaction.set(movementRef, {
    productId: adjustment.productId,
    productName: adjustment.productName,
    movementType: adjustment.movementType,
    quantityChange: adjustment.quantityChange,
    previousStock,
    newStock,
    relatedDocumentId: adjustment.relatedDocumentId,
    relatedCollection: adjustment.relatedCollection,
    performedBy: adjustment.performedBy ?? "",
    createdAt: serverTimestamp(),
  });

  return { previousStock, newStock };
}
