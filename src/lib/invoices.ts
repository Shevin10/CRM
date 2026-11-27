export type InvoiceType = "sales" | "purchase";

export type PaymentStatusType = "Unpaid" | "Partially Paid" | "Paid" | "Overdue";
export type InvoiceWorkflowStatus = "Draft" | "Sent" | "Approved" | "Cancelled";

export type LineItem = {
  productId: string;
  description: string;
  sku: string;
  hsnCode?: string;
  gstRate?: number;
  availableStock?: number;
  quantity: number;
  rate: number;
  discountPercent?: number;
  discountAmount?: number;
  amount: number;
  unit?: string;
};

export type Invoice = {
  id: string;
  invoiceNumber: string;
  type: InvoiceType;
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

  // Phase 2 Charges
  freightCharges?: number;
  handlingCharges?: number;
  otherCharges?: number;
  totalCharges?: number;

  total: number;

  // Phase 2 Payment Tracking
  amountPaid?: number;
  balanceDue?: number;
  paymentStatus?: PaymentStatusType;

  // Phase 2 Transport Details
  transporterName?: string;
  vehicleNumber?: string;
  lrNumber?: string;
  ewayBillNumber?: string;

  // Phase 3 Transport Additions
  transportDate?: string;
  destination?: string;

  // Phase 3 Activity Log
  activities?: InvoiceActivity[];

  notes: string;
  status: string; // Workflow status (Draft, Sent, Approved, Cancelled)
  sourceOrderId?: string;
  sourceOrderCollection?: string;
  inventoryAdjusted?: boolean;
};

export type InvoiceActivity = {
  id: string;
  timestamp: string;
  action: string;
  performedBy?: string;
  details?: string;
};

export const COMPANY = {
  name: "Shevin CRM",
  tagline: "",
  address: "Indiranagar, Bengaluru, Karnataka 560038",
  phone: "+91 98765 43210",
  email: "contact@crm.in",
  gstin: "29AAAAA0000A1Z5",
  state: "Karnataka",
};

export const PAYMENT_TERMS_OPTIONS = [
  "Advance Payment",
  "7 Days",
  "15 Days",
  "30 Days",
  "45 Days",
  "Custom",
] as const;

export function calculateDueDate(
  invoiceDateStr: string,
  terms: string,
  customDays?: number
): string {
  if (!invoiceDateStr) return "";
  if (terms === "Advance Payment") return invoiceDateStr;

  let days = 0;
  if (terms === "7 Days") days = 7;
  else if (terms === "15 Days") days = 15;
  else if (terms === "30 Days") days = 30;
  else if (terms === "45 Days") days = 45;
  else if (terms === "Custom" && customDays !== undefined && !isNaN(customDays)) {
    days = customDays;
  } else {
    return "";
  }

  const date = new Date(`${invoiceDateStr}T00:00:00`);
  date.setDate(date.getDate() + days);
  return date.toISOString().slice(0, 10);
}

export function createEmptyLineItem(): LineItem {
  return {
    productId: "",
    description: "",
    sku: "",
    hsnCode: "",
    gstRate: 0,
    quantity: 1,
    rate: 0,
    discountPercent: 0,
    discountAmount: 0,
    amount: 0,
  };
}

export function calculateLineAmount(
  quantity: number,
  rate: number,
  discountPercent: number = 0
): number {
  const qty = Number(quantity) || 0;
  const r = Number(rate) || 0;
  const disc = Math.max(0, Math.min(100, Number(discountPercent) || 0));
  const gross = qty * r;
  const net = gross * (1 - disc / 100);
  return Math.round(net * 100) / 100;
}

export function normalizeLineItem(item: Partial<LineItem>): LineItem {
  const quantity = Number(item.quantity) || 0;
  const rate = Number(item.rate) || 0;
  const discountPercent = Math.max(0, Math.min(100, Number(item.discountPercent) || 0));
  const discountAmount = Math.round(quantity * rate * (discountPercent / 100) * 100) / 100;

  // Firestore rejects `undefined` values — use safe defaults for all fields.
  // availableStock is UI-only (used for stock warnings); never write it to Firestore.
  return {
    productId: String(item.productId ?? ""),
    description: String(item.description ?? ""),
    sku: String(item.sku ?? ""),
    hsnCode: String(item.hsnCode ?? ""),
    gstRate: Number(item.gstRate) || 0,
    quantity,
    rate,
    discountPercent,
    discountAmount,
    amount: calculateLineAmount(quantity, rate, discountPercent),
    unit: String(item.unit ?? ""),
  };
}

export function computePaymentStatus(
  balanceDue: number,
  amountPaid: number,
  dueDate: string,
  workflowStatus: string
): PaymentStatusType {
  if (workflowStatus === "Cancelled") {
    return "Unpaid";
  }

  if (balanceDue <= 0) {
    return "Paid";
  }

  if (amountPaid > 0 && balanceDue > 0) {
    return "Partially Paid";
  }

  if (dueDate) {
    const todayStr = new Date().toISOString().slice(0, 10);
    if (dueDate < todayStr && balanceDue > 0) {
      return "Overdue";
    }
  }

  return "Unpaid";
}

export function calculateInvoiceTotals(
  lineItems: LineItem[],
  taxRate: number,
  invoiceDiscountAmount: number = 0,
  taxType: "intra" | "inter" = "intra",
  freightCharges: number = 0,
  handlingCharges: number = 0,
  otherCharges: number = 0,
  amountPaid: number = 0,
  dueDate: string = "",
  workflowStatus: string = "Draft"
) {
  const subtotal = lineItems.reduce(
    (sum, item) => sum + (Number(item.amount) || 0),
    0
  );
  const roundedSubtotal = Math.round(subtotal * 100) / 100;
  const discount = Math.max(0, Math.min(roundedSubtotal, Number(invoiceDiscountAmount) || 0));
  const taxableAmount = Math.round((roundedSubtotal - discount) * 100) / 100;

  const overallTaxRate = Number(taxRate) || 0;
  const totalTaxAmount = Math.round((taxableAmount * overallTaxRate) / 100 * 100) / 100;

  let cgstRate = 0;
  let cgstAmount = 0;
  let sgstRate = 0;
  let sgstAmount = 0;
  let igstRate = 0;
  let igstAmount = 0;

  if (taxType === "intra") {
    cgstRate = overallTaxRate / 2;
    sgstRate = overallTaxRate / 2;
    cgstAmount = Math.round((totalTaxAmount / 2) * 100) / 100;
    sgstAmount = Math.round((totalTaxAmount - cgstAmount) * 100) / 100;
  } else {
    igstRate = overallTaxRate;
    igstAmount = totalTaxAmount;
  }

  const f = Math.max(0, Number(freightCharges) || 0);
  const h = Math.max(0, Number(handlingCharges) || 0);
  const o = Math.max(0, Number(otherCharges) || 0);
  const totalCharges = Math.round((f + h + o) * 100) / 100;

  const total = Math.round((taxableAmount + totalTaxAmount + totalCharges) * 100) / 100;

  const safePaid = Math.max(0, Math.min(total, Number(amountPaid) || 0));
  const balanceDue = Math.round((total - safePaid) * 100) / 100;
  const paymentStatus = computePaymentStatus(balanceDue, safePaid, dueDate, workflowStatus);

  return {
    subtotal: roundedSubtotal,
    discountAmount: discount,
    taxableAmount,
    taxRate: overallTaxRate,
    taxAmount: totalTaxAmount,
    taxType,
    cgstRate,
    cgstAmount,
    sgstRate,
    sgstAmount,
    igstRate,
    igstAmount,
    freightCharges: f,
    handlingCharges: h,
    otherCharges: o,
    totalCharges,
    total,
    amountPaid: safePaid,
    balanceDue,
    paymentStatus,
  };
}

export function generateInvoiceNumber(
  type: InvoiceType,
  sequence: number
): string {
  const prefix = type === "sales" ? "SIR-S" : "SIR-P";
  const year = new Date().getFullYear();
  const formattedSequence = String(sequence).padStart(4, "0");

  return `${prefix}-${year}-${formattedSequence}`;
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

export function formatIndianPhoneNumber(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  if (!digits) return "";

  if (digits.startsWith("91") && digits.length === 12) {
    return digits;
  }
  if (digits.length === 10) {
    return `91${digits}`;
  }
  if (digits.startsWith("0") && digits.length === 11) {
    return `91${digits.slice(1)}`;
  }

  return digits;
}

export function generateInvoiceEmailLink(
  invoice: Invoice,
  customerEmail: string
): { url: string; error?: string } {
  const targetEmail = (customerEmail || invoice.partyEmail || "").trim();

  if (!targetEmail) {
    return {
      url: "",
      error: "No email address is available for this customer.",
    };
  }

  const subject = `Invoice ${invoice.invoiceNumber}`;

  const formattedAmount = formatCurrency(invoice.total);
  const formattedDueDate = invoice.dueDate
    ? formatDate(invoice.dueDate)
    : "As agreed";

  const payStatus = invoice.paymentStatus || "Unpaid";

  const bodyText = `Hi ${invoice.partyName || "Valued Customer"},

Please find the details of your invoice below:

Invoice Number: ${invoice.invoiceNumber}
Invoice Amount: ${formattedAmount}
Due Date: ${formattedDueDate}
Payment Status: ${payStatus}

Thank you for your business!

Regards,
${COMPANY.name}
${COMPANY.phone ? `Contact: ${COMPANY.phone}` : ""}`;

  const gmailUrl =
    `https://mail.google.com/mail/?view=cm&fs=1` +
    `&to=${encodeURIComponent(targetEmail)}` +
    `&su=${encodeURIComponent(subject)}` +
    `&body=${encodeURIComponent(bodyText)}`;

  return { url: gmailUrl };
}

export function generateInvoiceWhatsAppLink(invoice: Invoice, customerPhone: string): { url: string; error?: string } {
  const rawPhone = (customerPhone || invoice.partyPhone || "").trim();
  const formattedPhone = formatIndianPhoneNumber(rawPhone);

  if (!formattedPhone) {
    return { url: "", error: "No phone number is available for this customer." };
  }

  const formattedAmount = formatCurrency(invoice.total);
  const formattedDueDate = invoice.dueDate ? formatDate(invoice.dueDate) : "As agreed";
  const payStatus = invoice.paymentStatus || "Unpaid";

  const messageText = `Hi ${invoice.partyName || "Customer"},

Your ${COMPANY.name} invoice ${invoice.invoiceNumber} is ready.

Invoice Amount: ${formattedAmount}
Due Date: ${formattedDueDate}
Payment Status: ${payStatus}

Regards,
${COMPANY.name}`;

  const waUrl = `https://wa.me/${formattedPhone}?text=${encodeURIComponent(messageText)}`;
  return { url: waUrl };
}

export function createActivityRecord(
  action: string,
  performedBy: string = "System",
  details?: string
): InvoiceActivity {
  // Firestore rejects `undefined` values — only include optional fields when
  // they have an actual value.
  const record: InvoiceActivity = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    timestamp: new Date().toISOString(),
    action: action ?? "",
    performedBy: performedBy ?? "System",
  };
  if (details !== undefined && details !== "") {
    record.details = details;
  }
  return record;
}

