import {
  collection,
  doc,
  getDocs,
  runTransaction,
  serverTimestamp,
  type DocumentReference,
} from "firebase/firestore";

import { auth, db } from "@/lib/firebase";
import { applyStockAdjustmentInTransaction } from "@/lib/inventoryMovements";
import type { InvoiceActivity, LineItem } from "@/lib/invoices";
import { normalizePurchaseUnit } from "@/lib/purchaseUnits";
import {
  computeCustomerTotalsUpdates,
  readCustomerTotalsSnapshots,
  writeCustomerTotalsUpdates,
  type CustomerTotalsDelta,
  type SalePartyState,
} from "@/lib/salePartyTotals";

const SALE_STOCK_STATUS = "Completed";
const PURCHASE_STOCK_STATUS = "Received";

/**
 * Removes any undefined-valued top-level keys from a plain object before
 * passing it to Firestore. Firestore rejects `undefined` values entirely.
 */
function sanitizeForFirestore<T extends Record<string, unknown>>(obj: T): T {
  const result = {} as Record<string, unknown>;
  for (const key of Object.keys(obj)) {
    if (obj[key] !== undefined) {
      result[key] = obj[key];
    }
  }
  return result as T;
}

/**
 * Strips the UI-only `availableStock` field from a line item array so
 * it is never persisted to Firestore.
 */
function toFirestoreLineItems(
  items: LineItem[]
): Omit<LineItem, "availableStock">[] {
  return items.map(({ availableStock: _drop, ...rest }) => rest);
}

export type InvoiceSavePayload = {
  invoiceNumber: string;
  type: "sales" | "purchase";
  invoiceDate: string;
  dueDate: string;
  paymentTerms?: string;
  customerId?: string;
  salesOrderId?: string;
  partyName: string;
  partyAddress: string;
  shippingAddress?: string;
  partyPhone: string;
  partyEmail: string;
  partyGstin: string;
  customerState?: string;
  lineItems: LineItem[];
  subtotal: number;
  discountAmount?: number;
  discountPercent?: number;
  taxableAmount?: number;
  taxType?: "intra" | "inter";
  taxRate: number;
  cgstRate?: number;
  cgstAmount?: number;
  sgstRate?: number;
  sgstAmount?: number;
  igstRate?: number;
  igstAmount?: number;
  taxAmount: number;
  freightCharges?: number;
  handlingCharges?: number;
  otherCharges?: number;
  totalCharges?: number;
  total: number;
  amountPaid?: number;
  balanceDue?: number;
  paymentStatus?: string;
  transporterName?: string;
  vehicleNumber?: string;
  lrNumber?: string;
  ewayBillNumber?: string;
  transportDate?: string;
  destination?: string;
  activities?: InvoiceActivity[];
  notes: string;
  status: string;
};

type ResolvedParties = {
  customerId: string | null;
  retailerId: string | null;
  supplierId: string | null;
};

function mergeCustomerUpdates(
  target: Map<string, CustomerTotalsDelta>,
  source: Map<string, CustomerTotalsDelta>
) {
  source.forEach((delta, customerId) => {
    const existing = target.get(customerId) ?? {
      ordersDelta: 0,
      spentDelta: 0,
    };

    target.set(customerId, {
      ordersDelta: existing.ordersDelta + delta.ordersDelta,
      spentDelta: existing.spentDelta + delta.spentDelta,
    });
  });
}

async function resolvePartiesByName(partyName: string): Promise<ResolvedParties> {
  const normalized = partyName.trim().toLowerCase();

  if (!normalized) {
    return { customerId: null, retailerId: null, supplierId: null };
  }

  const [customers, retailers, suppliers] = await Promise.all([
    getDocs(collection(db, "customers")),
    getDocs(collection(db, "retailers")),
    getDocs(collection(db, "suppliers")),
  ]);

  const customerId =
    customers.docs.find(
      (document) =>
        String(document.data().name ?? "").trim().toLowerCase() === normalized
    )?.id ?? null;

  const retailerId =
    retailers.docs.find(
      (document) =>
        String(document.data().storeName ?? "").trim().toLowerCase() ===
        normalized
    )?.id ?? null;

  const supplierId =
    suppliers.docs.find(
      (document) =>
        String(document.data().name ?? "").trim().toLowerCase() === normalized
    )?.id ?? null;

  return { customerId, retailerId, supplierId };
}

export async function createDirectInvoiceWithLinkedOrders(
  payload: InvoiceSavePayload,
  invoiceRef: DocumentReference
) {
  const validLineItems = payload.lineItems.filter(
    (item) => item.productId && item.quantity > 0
  );

  if (validLineItems.length === 0) {
    throw new Error("Add at least one line item with a product and quantity.");
  }

  const performedBy = auth.currentUser?.email ?? auth.currentUser?.uid ?? "";
  const parties = await resolvePartiesByName(payload.partyName);

  await runTransaction(db, async (transaction) => {
    const sourceOrderIds: string[] = [];

    if (payload.type === "sales") {
      const partyType = parties.customerId
        ? "customer"
        : parties.retailerId
          ? "retailer"
          : "customer";
      const partyId = parties.customerId ?? parties.retailerId ?? "";
      const customerName = payload.partyName.trim();
      const customerUpdates = new Map<string, CustomerTotalsDelta>();

      // Check if linked to an existing Sales Order
      if (payload.salesOrderId) {
        const existingSaleRef = doc(db, "sales", payload.salesOrderId);
        const existingSaleSnap = await transaction.get(existingSaleRef);

        if (existingSaleSnap.exists()) {
          const existingData = existingSaleSnap.data() ?? {};
          const isAlreadyAdjusted = existingData.inventoryAdjusted === true;

          if (!isAlreadyAdjusted) {
            // Adjust inventory if it wasn't adjusted yet
            for (const item of validLineItems) {
              const inventoryRef = doc(db, "inventory", item.productId);
              const inventorySnapshot = await transaction.get(inventoryRef);

              if (inventorySnapshot.exists()) {
                const inventoryData = inventorySnapshot.data() ?? {};
                const currentStock = Number(inventoryData.currentStock ?? 0);
                if (currentStock < item.quantity) {
                  throw new Error(
                    `Insufficient stock for product "${item.description}". Requested: ${item.quantity}, Available: ${currentStock}.`
                  );
                }
                const movementRef = doc(collection(db, "inventoryMovements"));
                applyStockAdjustmentInTransaction(
                  transaction,
                  inventoryRef,
                  inventoryData,
                  movementRef,
                  {
                    productId: item.productId,
                    productName: item.description,
                    quantityChange: -item.quantity,
                    movementType: "Sale",
                    relatedDocumentId: existingSaleRef.id,
                    relatedCollection: "sales",
                    performedBy,
                    unitsSoldDelta: item.quantity,
                  }
                );
              }
            }
          }

          transaction.update(existingSaleRef, {
            invoiceId: invoiceRef.id,
            inventoryAdjusted: true,
            gstin: payload.partyGstin,
            taxRate: payload.taxRate,
            updatedAt: serverTimestamp(),
          });

          sourceOrderIds.push(payload.salesOrderId);
        }
      }

      // If no existing sales order was linked, create new sales records & adjust inventory
      if (sourceOrderIds.length === 0) {
        for (const item of validLineItems) {
          const inventoryRef = doc(db, "inventory", item.productId);
          const inventorySnapshot = await transaction.get(inventoryRef);

          if (!inventorySnapshot.exists()) {
            throw new Error(
              `Inventory product "${item.description}" no longer exists.`
            );
          }

          const inventoryData = inventorySnapshot.data() ?? {};
          const currentStock = Number(inventoryData.currentStock ?? 0);
          if (currentStock < item.quantity) {
            throw new Error(
              `Insufficient stock for product "${item.description}". Requested: ${item.quantity}, Available: ${currentStock}.`
            );
          }

          const saleRef = doc(collection(db, "sales"));
          const movementRef = doc(collection(db, "inventoryMovements"));
          const saleState: SalePartyState = {
            partyType,
            partyId,
            status: SALE_STOCK_STATUS,
            quantity: item.quantity,
            rate: item.rate,
            taxRate: payload.taxRate,
          };

          mergeCustomerUpdates(
            customerUpdates,
            computeCustomerTotalsUpdates({}, saleState)
          );

          const stockResult = applyStockAdjustmentInTransaction(
            transaction,
            inventoryRef,
            inventoryData,
            movementRef,
            {
              productId: item.productId,
              productName: item.description,
              quantityChange: -item.quantity,
              movementType: "Sale",
              relatedDocumentId: saleRef.id,
              relatedCollection: "sales",
              performedBy,
              unitsSoldDelta: item.quantity,
            }
          );

          transaction.set(saleRef, {
            partyType,
            partyId,
            customer: partyType === "customer" ? customerName : "",
            retailer: partyType === "retailer" ? customerName : "",
            product: item.description,
            productId: item.productId,
            quantity: item.quantity,
            rate: item.rate,
            previousStock: stockResult.previousStock,
            saleDate: payload.invoiceDate,
            status: SALE_STOCK_STATUS,
            notes: [payload.notes, `Created from invoice ${payload.invoiceNumber}`]
              .filter(Boolean)
              .join("\n"),
            gstin: payload.partyGstin,
            taxRate: payload.taxRate,
            invoiceId: invoiceRef.id,
            inventoryAdjusted: true,
            createdFromInvoice: true,
            createdAt: serverTimestamp(),
          });

          sourceOrderIds.push(saleRef.id);
        }

        if (customerUpdates.size > 0) {
          const { customerRefs, snapshots } = await readCustomerTotalsSnapshots(
            transaction,
            customerUpdates
          );

          writeCustomerTotalsUpdates(
            transaction,
            customerRefs,
            snapshots,
            customerUpdates
          );
        }
      }

      transaction.set(invoiceRef, sanitizeForFirestore({
        ...payload,
        lineItems: toFirestoreLineItems(validLineItems),
        inventoryAdjusted: false,
        sourceOrderId: payload.salesOrderId || (sourceOrderIds[0] ?? ""),
        sourceOrderIds,
        sourceOrderCollection: "sales",
        createdAt: serverTimestamp(),
      }));

      return;
    }

    for (const item of validLineItems) {
      const inventoryRef = doc(db, "inventory", item.productId);
      const inventorySnapshot = await transaction.get(inventoryRef);

      if (!inventorySnapshot.exists()) {
        throw new Error(
          `Inventory product "${item.description}" no longer exists.`
        );
      }

      const inventoryData = inventorySnapshot.data() ?? {};
      const purchaseRef = doc(collection(db, "purchases"));
      const movementRef = doc(collection(db, "inventoryMovements"));
      const unit = normalizePurchaseUnit(item.unit);

      applyStockAdjustmentInTransaction(
        transaction,
        inventoryRef,
        inventoryData,
        movementRef,
        {
          productId: item.productId,
          productName: item.description,
          quantityChange: item.quantity,
          movementType: "Purchase",
          relatedDocumentId: purchaseRef.id,
          relatedCollection: "purchases",
          performedBy,
        }
      );

      transaction.set(purchaseRef, {
        supplier: payload.partyName.trim(),
        supplierId: parties.supplierId ?? "",
        product: item.description,
        productId: item.productId,
        quantity: item.quantity,
        rate: item.rate,
        unit,
        purchaseDate: payload.invoiceDate,
        status: PURCHASE_STOCK_STATUS,
        notes: [payload.notes, `Created from invoice ${payload.invoiceNumber}`]
          .filter(Boolean)
          .join("\n"),
        gstin: payload.partyGstin,
        taxRate: payload.taxRate,
        invoiceId: invoiceRef.id,
        inventoryAdjusted: true,
        createdFromInvoice: true,
        createdAt: serverTimestamp(),
      });

      sourceOrderIds.push(purchaseRef.id);
    }

    transaction.set(invoiceRef, sanitizeForFirestore({
      ...payload,
      lineItems: toFirestoreLineItems(validLineItems),
      inventoryAdjusted: false,
      sourceOrderId: sourceOrderIds[0] ?? "",
      sourceOrderIds,
      sourceOrderCollection: "purchases",
      createdAt: serverTimestamp(),
    }));
  });
}
