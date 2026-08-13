import {
  doc,
  serverTimestamp,
  type DocumentReference,
  type Transaction,
} from "firebase/firestore";

import { db } from "@/lib/firebase";
import {
  calculateInvoiceTotals,
  normalizeLineItem,
} from "@/lib/invoices";

export const SALE_COUNTED_STATUS = "Completed";

export type SalePartyState = {
  partyType?: string;
  partyId?: string;
  status?: string;
  quantity?: number;
  rate?: number;
  taxRate?: number;
};

export function shouldCountSaleForPartyTotals(state: SalePartyState): boolean {
  return (
    state.partyType === "customer" &&
    Boolean(String(state.partyId ?? "").trim()) &&
    String(state.status ?? "") === SALE_COUNTED_STATUS &&
    Number(state.quantity ?? 0) > 0
  );
}

export function calculateSaleOrderTotal(
  quantity: number,
  rate: number,
  taxRate = 0
): number {
  const lineItem = normalizeLineItem({
    productId: "",
    description: "",
    sku: "",
    quantity: Number(quantity) || 0,
    rate: Number(rate) || 0,
  });

  return calculateInvoiceTotals([lineItem], Number(taxRate) || 0).total;
}

export function saleDataToPartyState(
  data: Record<string, unknown>
): SalePartyState {
  return {
    partyType: String(data.partyType ?? ""),
    partyId: String(data.partyId ?? ""),
    status: String(data.status ?? ""),
    quantity: Number(data.quantity ?? 0),
    rate: Number(data.rate ?? 0),
    taxRate: Number(data.taxRate ?? 0),
  };
}

export type CustomerTotalsDelta = {
  ordersDelta: number;
  spentDelta: number;
};

export function computeCustomerTotalsUpdates(
  oldState: SalePartyState,
  newState: SalePartyState
): Map<string, CustomerTotalsDelta> {
  const updates = new Map<string, CustomerTotalsDelta>();

  function addDelta(
    customerId: string,
    ordersDelta: number,
    spentDelta: number
  ) {
    if (!customerId) {
      return;
    }

    const existing = updates.get(customerId) ?? {
      ordersDelta: 0,
      spentDelta: 0,
    };

    updates.set(customerId, {
      ordersDelta: existing.ordersDelta + ordersDelta,
      spentDelta: existing.spentDelta + spentDelta,
    });
  }

  if (shouldCountSaleForPartyTotals(oldState)) {
    const customerId = String(oldState.partyId ?? "").trim();
    const total = calculateSaleOrderTotal(
      Number(oldState.quantity ?? 0),
      Number(oldState.rate ?? 0),
      Number(oldState.taxRate ?? 0)
    );

    addDelta(customerId, -1, -total);
  }

  if (shouldCountSaleForPartyTotals(newState)) {
    const customerId = String(newState.partyId ?? "").trim();
    const total = calculateSaleOrderTotal(
      Number(newState.quantity ?? 0),
      Number(newState.rate ?? 0),
      Number(newState.taxRate ?? 0)
    );

    addDelta(customerId, 1, total);
  }

  for (const [customerId, delta] of updates) {
    if (delta.ordersDelta === 0 && delta.spentDelta === 0) {
      updates.delete(customerId);
    }
  }

  return updates;
}

export async function readCustomerTotalsSnapshots(
  transaction: Transaction,
  updates: Map<string, CustomerTotalsDelta>
) {
  const customerRefs = new Map<string, DocumentReference>();
  const snapshots = new Map<
    string,
    Awaited<ReturnType<Transaction["get"]>>
  >();

  for (const customerId of updates.keys()) {
    const customerRef = doc(db, "customers", customerId);
    customerRefs.set(customerId, customerRef);
    snapshots.set(customerId, await transaction.get(customerRef));
  }

  return { customerRefs, snapshots };
}

export function writeCustomerTotalsUpdates(
  transaction: Transaction,
  customerRefs: Map<string, DocumentReference>,
  snapshots: Map<string, Awaited<ReturnType<Transaction["get"]>>>,
  updates: Map<string, CustomerTotalsDelta>
) {
  for (const [customerId, delta] of updates) {
    const customerRef = customerRefs.get(customerId);
    const snapshot = snapshots.get(customerId);

    if (!customerRef || !snapshot?.exists()) {
      continue;
    }

    const data = (snapshot.data() ?? {}) as Record<string, unknown>;
    const currentOrders = Number(data.totalOrders ?? 0);
    const currentSpent = Number(data.totalSpent ?? 0);
    const newOrders = Math.max(0, currentOrders + delta.ordersDelta);
    const newSpent =
      Math.round(Math.max(0, currentSpent + delta.spentDelta) * 100) / 100;

    transaction.update(customerRef, {
      totalOrders: newOrders,
      totalSpent: newSpent,
      updatedAt: serverTimestamp(),
    });
  }
}

export async function applyCustomerTotalsUpdatesInTransaction(
  transaction: Transaction,
  updates: Map<string, CustomerTotalsDelta>
) {
  if (updates.size === 0) {
    return;
  }

  const { customerRefs, snapshots } = await readCustomerTotalsSnapshots(
    transaction,
    updates
  );

  writeCustomerTotalsUpdates(
    transaction,
    customerRefs,
    snapshots,
    updates
  );
}
