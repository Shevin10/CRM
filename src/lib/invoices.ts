export type InvoiceType = "sales" | "purchase";

export type LineItem = {
  productId: string;
  description: string;
  sku: string;
  quantity: number;
  rate: number;
  amount: number;
  unit?: string;
};

export type Invoice = {
  id: string;
  invoiceNumber: string;
  type: InvoiceType;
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

export const COMPANY = {
  name: "SIRIK",
  tagline: "NOT YOUR NO.2",
  address: "India",
  phone: "",
  email: "",
  gstin: "",
};

export function createEmptyLineItem(): LineItem {
  return {
    productId: "",
    description: "",
    sku: "",
    quantity: 1,
    rate: 0,
    amount: 0,
  };
}

export function normalizeLineItem(item: Partial<LineItem>): LineItem {
  const quantity = Number(item.quantity) || 0;
  const rate = Number(item.rate) || 0;

  return {
    productId: String(item.productId ?? ""),
    description: String(item.description ?? ""),
    sku: String(item.sku ?? ""),
    quantity,
    rate,
    amount: calculateLineAmount(quantity, rate),
    unit: String(item.unit ?? ""),
  };
}

export function calculateLineAmount(quantity: number, rate: number): number {
  return Math.round(quantity * rate * 100) / 100;
}

export function calculateInvoiceTotals(
  lineItems: LineItem[],
  taxRate: number
) {
  const subtotal = lineItems.reduce(
    (sum, item) => sum + (Number(item.amount) || 0),
    0
  );

  const taxAmount =
    Math.round(subtotal * (Number(taxRate) || 0) * 100) / 10000;

  const total = Math.round((subtotal + taxAmount) * 100) / 100;

  return { subtotal, taxAmount, total };
}

export function generateInvoiceNumber(
  type: InvoiceType,
  existingCount: number
): string {
  const prefix = type === "sales" ? "SIR-S" : "SIR-P";
  const year = new Date().getFullYear();
  const sequence = String(existingCount + 1).padStart(4, "0");

  return `${prefix}-${year}-${sequence}`;
}

export function formatCurrency(amount: number): string {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: 2,
  }).format(amount);
}

/** PDF-safe currency formatting (jsPDF default fonts do not render ₹ correctly). */
export function formatCurrencyForPdf(amount: number): string {
  const formatted = new Intl.NumberFormat("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number(amount) || 0);

  return `Rs. ${formatted}`;
}

export function formatNumberForPdf(value: number): string {
  return new Intl.NumberFormat("en-IN", {
    maximumFractionDigits: 0,
  }).format(Number(value) || 0);
}

const GSTIN_PATTERN =
  /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;

export function isValidGstin(gstin: string): boolean {
  const trimmed = gstin.trim();

  if (!trimmed) {
    return true;
  }

  return GSTIN_PATTERN.test(trimmed.toUpperCase());
}

export function formatDate(date: string): string {
  if (!date) return "—";

  return new Date(`${date}T00:00:00`).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}
