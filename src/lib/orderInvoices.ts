import {
  addDoc,
  collection,
  doc,
  getDoc,
  getDocs,
  serverTimestamp,
  updateDoc,
} from "firebase/firestore";

import { db } from "@/lib/firebase";
import {
  calculateDueDate,
  calculateInvoiceTotals,
  generateInvoiceNumber,
  normalizeLineItem,
  type InvoiceType,
} from "@/lib/invoices";

export type PartyDetails = {
  partyName: string;
  partyAddress: string;
  partyPhone: string;
  partyEmail: string;
  partyGstin: string;
};

async function getInvoiceCount(type: InvoiceType) {
  const snapshot = await getDocs(collection(db, "invoices"));

  return snapshot.docs.filter(
    (document) => document.data().type === type
  ).length;
}

export async function fetchPartyDetailsForSale(sale: {
  partyType?: "customer" | "retailer";
  partyId?: string;
  customer?: string;
  retailer?: string;
}): Promise<PartyDetails> {
  const partyName = sale.customer || sale.retailer || "";
  const fallback: PartyDetails = {
    partyName,
    partyAddress: "",
    partyPhone: "",
    partyEmail: "",
    partyGstin: "",
  };

  if (!sale.partyId) {
    return fallback;
  }

  const collectionName =
    sale.partyType === "customer" ? "customers" : "retailers";
  const snapshot = await getDoc(doc(db, collectionName, sale.partyId));

  if (!snapshot.exists()) {
    return fallback;
  }

  const data = snapshot.data();

  if (sale.partyType === "customer") {
    return {
      partyName: String(data.name ?? partyName),
      partyAddress: String(data.city ?? ""),
      partyPhone: String(data.phone ?? ""),
      partyEmail: String(data.email ?? ""),
      partyGstin: "",
    };
  }

  return {
    partyName: String(data.storeName ?? partyName),
    partyAddress: String(data.location ?? ""),
    partyPhone: String(data.phone ?? ""),
    partyEmail: String(data.email ?? ""),
    partyGstin: "",
  };
}

export async function fetchPartyDetailsForPurchase(purchase: {
  supplierId?: string;
  supplier?: string;
}): Promise<PartyDetails> {
  const partyName = purchase.supplier || "";
  const fallback: PartyDetails = {
    partyName,
    partyAddress: "",
    partyPhone: "",
    partyEmail: "",
    partyGstin: "",
  };

  if (!purchase.supplierId) {
    return fallback;
  }

  const snapshot = await getDoc(doc(db, "suppliers", purchase.supplierId));

  if (!snapshot.exists()) {
    return fallback;
  }

  const data = snapshot.data();

  return {
    partyName: String(data.name ?? partyName),
    partyAddress: String(data.address ?? ""),
    partyPhone: String(data.phone ?? ""),
    partyEmail: String(data.email ?? ""),
    partyGstin: String(data.gstin ?? ""),
  };
}

export async function createSalesInvoiceFromOrder(params: {
  saleId: string;
  saleDate: string;
  productId: string;
  productName: string;
  sku: string;
  quantity: number;
  rate: number;
  notes: string;
  partyDetails: PartyDetails;
  partyGstin?: string;
  taxRate?: number;
  paymentTerms?: string;
}) {
  const lineItem = normalizeLineItem({
    productId: params.productId,
    description: params.productName,
    sku: params.sku,
    quantity: params.quantity,
    rate: params.rate,
  });
  const taxRate = Number(params.taxRate ?? 0) || 0;
  const terms = params.paymentTerms || "30 Days";
  const invoiceDate = params.saleDate || new Date().toISOString().slice(0, 10);
  const dueDate = calculateDueDate(invoiceDate, terms);
  const totals = calculateInvoiceTotals([lineItem], taxRate);
  const invoiceNumber = generateInvoiceNumber(
    "sales",
    await getInvoiceCount("sales")
  );
  const invoiceNotes = [params.notes, `Sales Order ID: ${params.saleId}`]
    .filter(Boolean)
    .join("\n");
  const partyGstin =
    params.partyGstin?.trim() || params.partyDetails.partyGstin;

  const invoiceRef = await addDoc(collection(db, "invoices"), {
    invoiceNumber,
    type: "sales",
    invoiceDate,
    dueDate,
    paymentTerms: terms,
    salesOrderId: params.saleId,
    partyName: params.partyDetails.partyName,
    partyAddress: params.partyDetails.partyAddress,
    partyPhone: params.partyDetails.partyPhone,
    partyEmail: params.partyDetails.partyEmail,
    partyGstin,
    lineItems: [lineItem],
    subtotal: totals.subtotal,
    discountAmount: totals.discountAmount,
    taxableAmount: totals.taxableAmount,
    taxType: totals.taxType,
    taxRate,
    cgstRate: totals.cgstRate,
    cgstAmount: totals.cgstAmount,
    sgstRate: totals.sgstRate,
    sgstAmount: totals.sgstAmount,
    igstRate: totals.igstRate,
    igstAmount: totals.igstAmount,
    taxAmount: totals.taxAmount,
    total: totals.total,
    notes: invoiceNotes,
    status: "Issued",
    sourceOrderId: params.saleId,
    sourceOrderCollection: "sales",
    inventoryAdjusted: false,
    createdAt: serverTimestamp(),
  });

  await updateDoc(doc(db, "sales", params.saleId), {
    invoiceId: invoiceRef.id,
    updatedAt: serverTimestamp(),
  });

  return { invoiceId: invoiceRef.id, invoiceNumber };
}

export async function createPurchaseInvoiceFromOrder(params: {
  purchaseId: string;
  purchaseDate: string;
  productId?: string;
  productName: string;
  sku?: string;
  quantity: number;
  rate: number;
  notes: string;
  partyDetails: PartyDetails;
  partyGstin?: string;
  taxRate?: number;
  unit?: string;
}) {
  const lineItem = normalizeLineItem({
    productId: params.productId ?? "",
    description: params.productName,
    sku: params.sku ?? "",
    quantity: params.quantity,
    rate: params.rate,
    unit: params.unit ?? "No Unit",
  });
  const taxRate = Number(params.taxRate ?? 0) || 0;
  const totals = calculateInvoiceTotals([lineItem], taxRate);
  const invoiceNumber = generateInvoiceNumber(
    "purchase",
    await getInvoiceCount("purchase")
  );
  const invoiceNotes = [
    params.notes,
    `Purchase Order ID: ${params.purchaseId}`,
  ]
    .filter(Boolean)
    .join("\n");
  const partyGstin =
    params.partyGstin?.trim() || params.partyDetails.partyGstin;

  const invoiceRef = await addDoc(collection(db, "invoices"), {
    invoiceNumber,
    type: "purchase",
    invoiceDate: params.purchaseDate || new Date().toISOString().slice(0, 10),
    dueDate: "",
    partyName: params.partyDetails.partyName,
    partyAddress: params.partyDetails.partyAddress,
    partyPhone: params.partyDetails.partyPhone,
    partyEmail: params.partyDetails.partyEmail,
    partyGstin,
    lineItems: [lineItem],
    subtotal: totals.subtotal,
    taxRate,
    taxAmount: totals.taxAmount,
    total: totals.total,
    notes: invoiceNotes,
    status: "Issued",
    sourceOrderId: params.purchaseId,
    sourceOrderCollection: "purchases",
    inventoryAdjusted: false,
    createdAt: serverTimestamp(),
  });

  await updateDoc(doc(db, "purchases", params.purchaseId), {
    invoiceId: invoiceRef.id,
    updatedAt: serverTimestamp(),
  });

  return { invoiceId: invoiceRef.id, invoiceNumber };
}
