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
import type { LineItem } from "@/lib/invoices";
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

export type InvoiceSavePayload = {
  invoiceNumber: string;
  type: "sales" | "purchase";
  invoiceDate: string;
  dueDate: string;
  partyName: string;
  partyAddress: string;
  partyPhone: string;
  partyEmail: string;
  partyGstin: string;
  lineItems: LineItem[];
  subtotal: number;
  taxRate: number;
  taxAmount: number;
  total: number;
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

      for (const item of validLineItems) {
        const inventoryRef = doc(db, "inventory", item.productId);
        const inventorySnapshot = await transaction.get(inventoryRef);

        if (!inventorySnapshot.exists()) {
          throw new Error(
            `Inventory product "${item.description}" no longer exists.`
          );
        }

        const inventoryData = inventorySnapshot.data() ?? {};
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

      transaction.set(invoiceRef, {
        ...payload,
        lineItems: validLineItems,
        inventoryAdjusted: false,
        sourceOrderId: sourceOrderIds[0] ?? "",
        sourceOrderIds,
        sourceOrderCollection: "sales",
        createdAt: serverTimestamp(),
      });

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

    transaction.set(invoiceRef, {
      ...payload,
      lineItems: validLineItems,
      inventoryAdjusted: false,
      sourceOrderId: sourceOrderIds[0] ?? "",
      sourceOrderIds,
      sourceOrderCollection: "purchases",
      createdAt: serverTimestamp(),
    });
  });
}
