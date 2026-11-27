import {
  collection,
  doc,
  getDocs,
  runTransaction,
  serverTimestamp,
  type DocumentReference,
} from "firebase/firestore";

import { generateInvoiceNumber } from "@/lib/invoices";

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

    // Persistent invoice counter. This is the source of truth for new
    // invoice numbers. The counter is read and updated inside the same
    // Firestore transaction so concurrent users cannot receive the same
    // invoice number.
    const counterRef = doc(db, "settings", "invoiceCounters");
    const counterSnap = await transaction.get(counterRef);
    const counterData = counterSnap.exists() ? counterSnap.data() : {};

    const counterField =
      payload.type === "sales" ? "salesNext" : "purchaseNext";

    const currentSequence = Math.max(
      1,
      Number(counterData[counterField] ?? 1)
    );

    const generatedInvoiceNumber = generateInvoiceNumber(
      payload.type,
      currentSequence
    );

    if (payload.type === "sales") {
      const partyType = parties.customerId
        ? "customer"
        : parties.retailerId
          ? "retailer"
          : "customer";
      const partyId = parties.customerId ?? parties.retailerId ?? "";
      const customerName = payload.partyName.trim();
      const customerUpdates = new Map<string, CustomerTotalsDelta>();

      // ============================================================
      // PHASE 1: READ EVERYTHING NEEDED BY THE TRANSACTION
      // Firestore requires every transaction read to happen before
      // any transaction write.
      // ============================================================

      let existingSaleRef: DocumentReference | null = null;
      let existingSaleSnap: Awaited<ReturnType<typeof transaction.get>> | null =
        null;

      if (payload.salesOrderId) {
        existingSaleRef = doc(db, "sales", payload.salesOrderId);
        existingSaleSnap = await transaction.get(existingSaleRef);
      }

      const inventoryRefs = validLineItems.map((item) =>
        doc(db, "inventory", item.productId)
      );

      const inventorySnapshots = [];
      for (const inventoryRef of inventoryRefs) {
        inventorySnapshots.push(await transaction.get(inventoryRef));
      }

      const hasExistingSalesOrder =
        !!existingSaleSnap && existingSaleSnap.exists();

      const existingSaleData: Record<string, unknown> =
        hasExistingSalesOrder
          ? (existingSaleSnap!.data() as Record<string, unknown> | undefined) ?? {}
          : {};

      const isAlreadyAdjusted =
        existingSaleData.inventoryAdjusted === true;

      // Read customer totals BEFORE any writes. Only direct invoice-created
      // sales need these totals; converting an existing sales order should not
      // count the same order twice.
      if (!hasExistingSalesOrder) {
        for (const item of validLineItems) {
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
        }
      }

      let customerTotalsReadData: {
        customerRefs: Awaited<
          ReturnType<typeof readCustomerTotalsSnapshots>
        >["customerRefs"];
        snapshots: Awaited<
          ReturnType<typeof readCustomerTotalsSnapshots>
        >["snapshots"];
      } | null = null;

      if (customerUpdates.size > 0) {
        customerTotalsReadData = await readCustomerTotalsSnapshots(
          transaction,
          customerUpdates
        );
      }

      // ============================================================
      // PHASE 2: VALIDATE EVERYTHING BEFORE WRITING
      // ============================================================

      for (let i = 0; i < validLineItems.length; i++) {
        const item = validLineItems[i];
        const inventorySnapshot = inventorySnapshots[i];

        if (!inventorySnapshot.exists()) {
          throw new Error(
            `Inventory product "${item.description}" no longer exists.`
          );
        }

        const inventoryData = inventorySnapshot.data() ?? {};
        const currentStock = Number(inventoryData.currentStock ?? 0);

        if (payload.type === "sales" && currentStock < item.quantity) {
          throw new Error(
            `Insufficient stock for product "${item.description}". Requested: ${item.quantity}, Available: ${currentStock}.`
          );
        }
      }

      // ============================================================
      // PHASE 3: ALL WRITES
      // No transaction.get() is allowed below this point.
      // ============================================================

      if (hasExistingSalesOrder) {
        if (!isAlreadyAdjusted) {
          for (let i = 0; i < validLineItems.length; i++) {
            const item = validLineItems[i];
            const inventoryRef = inventoryRefs[i];
            const inventorySnapshot = inventorySnapshots[i];
            const inventoryData = inventorySnapshot.data() ?? {};

            const movementRef = doc(
              collection(db, "inventoryMovements")
            );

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
                relatedDocumentId: existingSaleRef!.id,
                relatedCollection: "sales",
                performedBy,
                unitsSoldDelta: item.quantity,
              }
            );
          }
        }

        transaction.update(existingSaleRef!, {
          invoiceId: invoiceRef.id,
          inventoryAdjusted: true,
          gstin: payload.partyGstin,
          taxRate: payload.taxRate,
          updatedAt: serverTimestamp(),
        });

        sourceOrderIds.push(payload.salesOrderId!);
      } else {
        // No existing sales order: create sales records directly from
        // the invoice and adjust inventory.
        for (let i = 0; i < validLineItems.length; i++) {
          const item = validLineItems[i];
          const inventoryRef = inventoryRefs[i];
          const inventorySnapshot = inventorySnapshots[i];
          const inventoryData = inventorySnapshot.data() ?? {};

          const saleRef = doc(collection(db, "sales"));
          const movementRef = doc(
            collection(db, "inventoryMovements")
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
            customer:
              partyType === "customer" ? customerName : "",
            retailer:
              partyType === "retailer" ? customerName : "",
            product: item.description,
            productId: item.productId,
            quantity: item.quantity,
            rate: item.rate,
            previousStock: stockResult.previousStock,
            saleDate: payload.invoiceDate,
            status: SALE_STOCK_STATUS,
            notes: [
              payload.notes,
              `Created from invoice ${generatedInvoiceNumber}`,
            ]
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

        // Customer reads were completed in Phase 1, so this is now a write.
        if (customerUpdates.size > 0 && customerTotalsReadData) {
          writeCustomerTotalsUpdates(
            transaction,
            customerTotalsReadData.customerRefs,
            customerTotalsReadData.snapshots,
            customerUpdates
          );
        }
      }

      transaction.set(counterRef, {
        [counterField]: currentSequence + 1,
        updatedAt: serverTimestamp(),
      }, { merge: true });

      transaction.set(
        invoiceRef,
        sanitizeForFirestore({
          ...payload,
          invoiceNumber: generatedInvoiceNumber,
          lineItems: toFirestoreLineItems(validLineItems),
          inventoryAdjusted: false,
          sourceOrderId:
            payload.salesOrderId || (sourceOrderIds[0] ?? ""),
          sourceOrderIds,
          sourceOrderCollection: "sales",
          createdAt: serverTimestamp(),
        })
      );

      return;
    }

    // ============================================================
    // PURCHASE INVOICE
    // ============================================================

    // Phase 1: read all inventory documents first.
    const inventoryRefs = validLineItems.map((item) =>
      doc(db, "inventory", item.productId)
    );

    const inventorySnapshots = [];
    for (const inventoryRef of inventoryRefs) {
      inventorySnapshots.push(await transaction.get(inventoryRef));
    }

    // Phase 2: validate all inventory before any write.
    for (let i = 0; i < validLineItems.length; i++) {
      const item = validLineItems[i];
      const inventorySnapshot = inventorySnapshots[i];

      if (!inventorySnapshot.exists()) {
        throw new Error(
          `Inventory product "${item.description}" no longer exists.`
        );
      }
    }

    // Phase 3: all purchase writes.
    for (let i = 0; i < validLineItems.length; i++) {
      const item = validLineItems[i];
      const inventoryRef = inventoryRefs[i];
      const inventorySnapshot = inventorySnapshots[i];
      const inventoryData = inventorySnapshot.data() ?? {};

      const purchaseRef = doc(collection(db, "purchases"));
      const movementRef = doc(
        collection(db, "inventoryMovements")
      );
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
        notes: [
          payload.notes,
          `Created from invoice ${generatedInvoiceNumber}`,
        ]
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

    transaction.set(counterRef, {
      [counterField]: currentSequence + 1,
      updatedAt: serverTimestamp(),
    }, { merge: true });

    transaction.set(
      invoiceRef,
      sanitizeForFirestore({
        ...payload,
        invoiceNumber: generatedInvoiceNumber,
        lineItems: toFirestoreLineItems(validLineItems),
        inventoryAdjusted: false,
        sourceOrderId: sourceOrderIds[0] ?? "",
        sourceOrderIds,
        sourceOrderCollection: "purchases",
        createdAt: serverTimestamp(),
      })
    );
  });
}