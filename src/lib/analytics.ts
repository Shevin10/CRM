import { normalizeProductName } from "@/lib/inventory";
import { calculateSaleOrderTotal } from "@/lib/salePartyTotals";

export type DateRange =
  | "today"
  | "week"
  | "month"
  | "lastMonth"
  | "3months"
  | "year"
  | "all";

export type SaleRecord = {
  id: string;
  product?: string;
  quantity?: number;
  rate?: number;
  taxRate?: number;
  status?: string;
  saleDate?: string;
  partyType?: string;
  customer?: string;
  retailer?: string;
};

export type PurchaseRecord = {
  id: string;
  product?: string;
  quantity?: number;
  rate?: number;
  taxRate?: number;
  status?: string;
  purchaseDate?: string;
};

export type ExpenseRecord = {
  id: string;
  amount?: number;
  date?: string;
  dateKey?: string;
};

export type InvoiceRecord = {
  id: string;
  invoiceNumber?: string;
  type?: string;
  total?: number;
  status?: string;
  dueDate?: string;
  invoiceDate?: string;
};

export type InventoryRecord = {
  id: string;
  productName?: string;
  currentStock?: number;
  minStock?: number;
};

export type SampleRecord = {
  id: string;
  product?: string;
  quantity?: number;
  status?: string;
  sentDate?: string;
  followUpDate?: string;
};

export type MovementRecord = {
  id: string;
  productId?: string;
  productName?: string;
  movementType?: string;
  quantityChange?: number;
  createdAt?: unknown;
};

const SAMPLE_GIVEN_STATUSES = [
  "Sent",
  "Delivered",
  "Follow-up Required",
  "Completed",
];

export function normalizeAmount(value: unknown): number {
  if (typeof value === "string") {
    const cleaned = value.replace(/[₹,\s]/g, "").trim();
    const amount = Number(cleaned);
    return Number.isFinite(amount) ? amount : 0;
  }

  const amount = Number(value ?? 0);
  return Number.isFinite(amount) ? amount : 0;
}

export function normalizeExpenseDate(value: unknown): string {
  const parsed = parseAnalyticsDate(value);

  if (parsed) {
    return formatLocalDateKey(parsed);
  }

  const raw = String(value ?? "").trim();

  if (/^\d{4}-\d{2}(-\d{2})?$/.test(raw)) {
    return raw.length === 7 ? `${raw}-01` : raw.slice(0, 10);
  }

  return raw;
}

export function normalizeExpenseRecord(
  id: string,
  data: Record<string, unknown>
): ExpenseRecord {
  const rawDate = data.date ?? data.expenseDate ?? data.createdAt;
  const date = normalizeExpenseDate(rawDate);

  return {
    id,
    amount: normalizeAmount(data.amount),
    date,
    dateKey: date.slice(0, 7),
  };
}

export function getMonthKeyFromDate(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

export function expenseMatchesDateRange(
  expense: ExpenseRecord,
  range: DateRange
): boolean {
  if (range === "month") {
    return expense.dateKey === getMonthKeyFromDate(new Date());
  }

  if (range === "lastMonth") {
    const lastMonth = new Date();
    lastMonth.setDate(1);
    lastMonth.setMonth(lastMonth.getMonth() - 1);
    return expense.dateKey === getMonthKeyFromDate(lastMonth);
  }

  return isDateInRange(expense.date, range);
}

export function formatLocalDateKey(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");

  return `${year}-${month}-${day}`;
}

export function parseAnalyticsDate(value: unknown): Date | null {
  if (!value) {
    return null;
  }

  if (typeof value === "object" && value !== null && "seconds" in value) {
    const date = new Date((value as { seconds: number }).seconds * 1000);
    return Number.isNaN(date.getTime()) ? null : date;
  }

  const raw = String(value).trim();

  if (!raw) {
    return null;
  }

  const isoMatch = raw.match(/^(\d{4}-\d{2}-\d{2})/);

  if (isoMatch) {
    const date = new Date(`${isoMatch[1]}T00:00:00`);
    return Number.isNaN(date.getTime()) ? null : date;
  }

  const parsed = new Date(raw);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export function normalizeRecordDate(value: unknown): string {
  const parsed = parseAnalyticsDate(value);
  return parsed ? formatLocalDateKey(parsed) : "";
}

function isParsedDateInRange(date: Date, range: DateRange): boolean {
  const { start, end } = getDateRangeBounds(range);

  if (!start || !end) {
    return true;
  }

  return date >= start && date <= end;
}

export function getDateRangeBounds(range: DateRange): {
  start: Date | null;
  end: Date | null;
} {
  const now = new Date();
  const end = new Date(now);
  end.setHours(23, 59, 59, 999);

  const start = new Date(now);
  start.setHours(0, 0, 0, 0);

  switch (range) {
    case "today":
      return { start, end };
    case "week": {
      const day = start.getDay();
      const diff = day === 0 ? 6 : day - 1;
      start.setDate(start.getDate() - diff);
      return { start, end };
    }
    case "month": {
      start.setDate(1);
      const monthEnd = new Date(
        start.getFullYear(),
        start.getMonth() + 1,
        0,
        23,
        59,
        59,
        999
      );
      return { start, end: monthEnd };
    }
    case "lastMonth": {
      start.setMonth(start.getMonth() - 1, 1);
      const lastEnd = new Date(
        start.getFullYear(),
        start.getMonth() + 1,
        0,
        23,
        59,
        59,
        999
      );
      return { start, end: lastEnd };
    }
    case "3months":
      start.setMonth(start.getMonth() - 3);
      return { start, end };
    case "year":
      start.setMonth(0, 1);
      return { start, end };
    case "all":
    default:
      return { start: null, end: null };
  }
}

export function isDateInRange(dateValue: unknown, range: DateRange): boolean {
  const date = parseAnalyticsDate(dateValue);

  if (!date) {
    return range === "all";
  }

  return isParsedDateInRange(date, range);
}

export function getOrderTotal(
  quantity: number,
  rate: number,
  taxRate = 0
): number {
  return calculateSaleOrderTotal(quantity, rate, taxRate);
}

export function getSaleTotal(sale: SaleRecord): number {
  return getOrderTotal(
    Number(sale.quantity ?? 0),
    Number(sale.rate ?? 0),
    Number(sale.taxRate ?? 0)
  );
}

export function getPurchaseTotal(purchase: PurchaseRecord): number {
  return getOrderTotal(
    Number(purchase.quantity ?? 0),
    Number(purchase.rate ?? 0),
    Number(purchase.taxRate ?? 0)
  );
}

export function isCompletedSale(sale: SaleRecord): boolean {
  return String(sale.status ?? "") === "Completed";
}

export function isCancelledSale(sale: SaleRecord): boolean {
  return String(sale.status ?? "") === "Cancelled";
}

export function isReceivedPurchase(purchase: PurchaseRecord): boolean {
  return String(purchase.status ?? "") === "Received";
}

export function isCancelledPurchase(purchase: PurchaseRecord): boolean {
  return String(purchase.status ?? "") === "Cancelled";
}

export function getCanonicalProductName(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) {
    return "Unknown";
  }

  return trimmed
    .split(/\s+/)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join(" ");
}

export function getProductKey(name: string): string {
  return normalizeProductName(name) || "unknown";
}

export function getSalePartyLabel(sale: SaleRecord): string {
  if (String(sale.partyType ?? "") === "customer") {
    return String(sale.customer ?? "Unknown Customer");
  }

  return String(sale.retailer ?? sale.customer ?? "Unknown Retailer");
}

export function movementTimestamp(movement: MovementRecord): number {
  const createdAt = movement.createdAt;

  if (
    createdAt &&
    typeof createdAt === "object" &&
    "seconds" in createdAt
  ) {
    return (createdAt as { seconds: number }).seconds * 1000;
  }

  return 0;
}

export function isOutstandingInvoice(invoice: InvoiceRecord): boolean {
  const status = String(invoice.status ?? "");
  return status !== "Paid" && status !== "Cancelled";
}

export function isSalesInvoice(invoice: InvoiceRecord): boolean {
  return String(invoice.type ?? "sales") === "sales";
}

export function isSampleGiven(sample: SampleRecord): boolean {
  return SAMPLE_GIVEN_STATUSES.includes(String(sample.status ?? ""));
}

export function isSampleCompleted(sample: SampleRecord): boolean {
  const status = String(sample.status ?? "");
  return status === "Delivered" || status === "Completed";
}

export function isSamplePendingFollowUp(sample: SampleRecord): boolean {
  const status = String(sample.status ?? "");

  if (status === "Follow-up Required") {
    return true;
  }

  if (status === "Completed" || status === "Cancelled" || status === "Planned") {
    return false;
  }

  const followUpDate = String(sample.followUpDate ?? "");

  if (!followUpDate) {
    return false;
  }

  const today = new Date();
  today.setHours(0, 0, 0, 0);

  return new Date(`${followUpDate}T00:00:00`) <= today;
}

export function formatInr(amount: number): string {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(Number(amount) || 0);
}

export function formatInrCompact(amount: number): string {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    notation: "compact",
    maximumFractionDigits: 1,
  }).format(Number(amount) || 0);
}
