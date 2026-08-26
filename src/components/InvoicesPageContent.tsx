"use client";

import { useEffect, useMemo, useState } from "react";
import {
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  serverTimestamp,
  updateDoc,
} from "firebase/firestore";
import {
  CreditCard,
  Download,
  FileDown,
  History,
  Mail,
  MessageSquare,
  Plus,
  Printer,
  Search,
  Trash2,
  X,
  CheckCircle,
  Clock,
  Activity,
} from "lucide-react";

import { db } from "@/lib/firebase";
import { createDirectInvoiceWithLinkedOrders } from "@/lib/invoiceOrderSync";
import { mapInventoryDoc, type InventoryProduct } from "@/lib/inventory";
import { downloadInvoicePdf } from "@/lib/invoicePdf";
import {
  calculateDueDate,
  calculateInvoiceTotals,
  calculateLineAmount,
  COMPANY,
  computePaymentStatus,
  createActivityRecord,
  createEmptyLineItem,
  formatCurrency,
  formatDate,
  generateInvoiceEmailLink,
  generateInvoiceNumber,
  generateInvoiceWhatsAppLink,
  normalizeLineItem,
  PAYMENT_TERMS_OPTIONS,
  type Invoice,
  type InvoiceActivity,
  type InvoiceType,
  type LineItem,
  type PaymentStatusType,
} from "@/lib/invoices";
import {
  fetchAllPayments,
  fetchPaymentsForInvoice,
  recordInvoicePayment,
  type PaymentMethod,
  type PaymentRecord,
} from "@/lib/payments";

function getTodayDate() {
  const now = new Date();
  return now.toISOString().slice(0, 10);
}

type OutstandingAnalytics = {
  totalOutstanding: number;
  overdueAmount: number;
  dueThisWeek: number;
  dueThisMonth: number;
  paymentsThisMonth: number;
};

function computeOutstandingAnalytics(
  invoices: Invoice[],
  invoiceType: InvoiceType,
  allPayments: PaymentRecord[]
): OutstandingAnalytics {
  const today = new Date();
  const todayStr = getTodayDate();
  const dayOfWeek = today.getDay();
  const distanceToMonday = (dayOfWeek + 6) % 7;
  const startOfWeek = new Date(today);
  startOfWeek.setDate(today.getDate() - distanceToMonday);
  const endOfWeek = new Date(startOfWeek);
  endOfWeek.setDate(startOfWeek.getDate() + 6);

  const startOfWeekStr = startOfWeek.toISOString().slice(0, 10);
  const endOfWeekStr = endOfWeek.toISOString().slice(0, 10);
  const currentMonthPrefix = todayStr.slice(0, 7);

  let totalOutstanding = 0;
  let overdueAmount = 0;
  let dueThisWeek = 0;
  let dueThisMonth = 0;

  const invoiceIdsOfType = new Set<string>();

  invoices.forEach((inv) => {
    if (inv.type !== invoiceType) return;

    invoiceIdsOfType.add(inv.id);

    if (inv.status === "Cancelled") return;

    const balance =
      inv.balanceDue ?? Math.max(0, inv.total - (inv.amountPaid || 0));
    if (balance <= 0) return;

    totalOutstanding += balance;

    if (inv.dueDate && inv.dueDate < todayStr) {
      overdueAmount += balance;
    }

    if (
      inv.dueDate &&
      inv.dueDate >= startOfWeekStr &&
      inv.dueDate <= endOfWeekStr
    ) {
      dueThisWeek += balance;
    }

    if (inv.dueDate && inv.dueDate.startsWith(currentMonthPrefix)) {
      dueThisMonth += balance;
    }
  });

  const paymentsThisMonth = allPayments
    .filter(
      (payment) =>
        invoiceIdsOfType.has(payment.invoiceId) &&
        payment.paymentDate.startsWith(currentMonthPrefix)
    )
    .reduce((sum, payment) => sum + (Number(payment.amount) || 0), 0);

  return {
    totalOutstanding,
    overdueAmount,
    dueThisWeek,
    dueThisMonth,
    paymentsThisMonth,
  };
}

/**
 * Removes any undefined-valued keys from a plain object before passing to
 * Firestore updateDoc / set. Firestore rejects `undefined` values entirely.
 * This is intentionally shallow — nested arrays (lineItems, activities) are
 * handled explicitly elsewhere.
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

function normalizeLineItems(items: LineItem[]): LineItem[] {
  return items.map((item) => normalizeLineItem(item));
}

type CustomerOption = {
  id: string;
  name: string;
  phone?: string;
  email?: string;
  city?: string;
  address?: string;
  billingAddress?: string;
  shippingAddress?: string;
  gstin?: string;
  paymentTerms?: string;
  state?: string;
};

type RetailerOption = {
  id: string;
  name?: string;
  storeName?: string;
  city?: string;
  state?: string;
  address?: string;
  location?: string;
  phone?: string;
  mobile?: string;
  email?: string;
  gstin?: string;
};

type SupplierOption = {
  id: string;
  name: string;
  phone?: string;
  email?: string;
  city?: string;
  address?: string;
  billingAddress?: string;
  shippingAddress?: string;
  gstin?: string;
  paymentTerms?: string;
  state?: string;
};

type SaleOption = {
  id: string;
  customer?: string;
  retailer?: string;
  partyId?: string;
  product: string;
  productId?: string;
  quantity: number;
  rate?: number;
  taxRate?: number;
  gstin?: string;
  notes?: string;
  invoiceId?: string;
  inventoryAdjusted?: boolean;
};

function buildInvoiceFromForm(
  id: string,
  invoiceNumber: string,
  type: InvoiceType,
  invoiceDate: string,
  dueDate: string,
  paymentTerms: string,
  customerId: string,
  salesOrderId: string,
  partyName: string,
  partyAddress: string,
  shippingAddress: string,
  partyPhone: string,
  partyEmail: string,
  partyGstin: string,
  customerState: string,
  lineItems: LineItem[],
  taxRate: number,
  invoiceDiscountAmount: number,
  taxType: "intra" | "inter",
  freightCharges: number,
  handlingCharges: number,
  otherCharges: number,
  amountPaid: number,
  transporterName: string,
  vehicleNumber: string,
  lrNumber: string,
  ewayBillNumber: string,
  transportDate: string,
  destination: string,
  notes: string,
  status: string,
  existingActivities: InvoiceActivity[] = []
): Invoice {
  const normalizedItems = normalizeLineItems(lineItems);
  const totals = calculateInvoiceTotals(
    normalizedItems,
    taxRate,
    invoiceDiscountAmount,
    taxType,
    freightCharges,
    handlingCharges,
    otherCharges,
    amountPaid,
    dueDate,
    status
  );

  return {
    id,
    invoiceNumber,
    type,
    invoiceDate,
    dueDate,
    paymentTerms,
    customerId,
    salesOrderId,
    partyName: partyName.trim(),
    partyAddress: partyAddress.trim(),
    shippingAddress: shippingAddress.trim(),
    partyPhone: partyPhone.trim(),
    partyEmail: partyEmail.trim(),
    partyGstin: partyGstin.trim(),
    customerState: customerState.trim(),
    lineItems: normalizedItems,
    subtotal: totals.subtotal,
    discountAmount: totals.discountAmount,
    taxableAmount: totals.taxableAmount,
    taxType,
    taxRate: totals.taxRate,
    cgstRate: totals.cgstRate,
    cgstAmount: totals.cgstAmount,
    sgstRate: totals.sgstRate,
    sgstAmount: totals.sgstAmount,
    igstRate: totals.igstRate,
    igstAmount: totals.igstAmount,
    taxAmount: totals.taxAmount,
    freightCharges: totals.freightCharges,
    handlingCharges: totals.handlingCharges,
    otherCharges: totals.otherCharges,
    totalCharges: totals.totalCharges,
    total: totals.total,
    amountPaid: totals.amountPaid,
    balanceDue: totals.balanceDue,
    paymentStatus: totals.paymentStatus,
    transporterName: transporterName.trim(),
    vehicleNumber: vehicleNumber.trim(),
    lrNumber: lrNumber.trim(),
    ewayBillNumber: ewayBillNumber.trim(),
    transportDate: transportDate.trim(),
    destination: destination.trim(),
    activities: existingActivities,
    notes: notes.trim(),
    status,
  };
}

type InvoicesPageInnerProps = {
  lockedType?: InvoiceType;
  pageTitle?: string;
  pageDescription?: string;
};

export function InvoicesPageInner({
  lockedType,
  pageTitle = "Invoices",
  pageDescription = "Create sales and purchase invoices, track payment status, send email/WhatsApp notices, and manage receivables.",
}: InvoicesPageInnerProps = {}) {
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [allPayments, setAllPayments] = useState<PaymentRecord[]>([]);
  const [inventoryProducts, setInventoryProducts] = useState<InventoryProduct[]>([]);
  const [customers, setCustomers] = useState<CustomerOption[]>([]);
  const [retailers, setRetailers] = useState<RetailerOption[]>([]);
  const [suppliers, setSuppliers] = useState<SupplierOption[]>([]);
  const [salesOrders, setSalesOrders] = useState<SaleOption[]>([]);

  // Filters & Search
  const [filterType, setFilterType] = useState<"all" | InvoiceType>(lockedType ?? "all");
  const [filterReceivablesCategory, setFilterReceivablesCategory] = useState<string>("all");
  const [filterDateRange, setFilterDateRange] = useState<string>("all");
  const [searchTerm, setSearchTerm] = useState("");

  // Form State
  const [type, setType] = useState<InvoiceType>(lockedType ?? "sales");
  const [invoiceNumber, setInvoiceNumber] = useState("");
  const [invoiceDate, setInvoiceDate] = useState(getTodayDate());
  const [paymentTerms, setPaymentTerms] = useState("30 Days");
  const [partyType, setPartyType] = useState<"customer" | "retailer">("customer");
  const [selectedRetailerId, setSelectedRetailerId] = useState("");
  const [customDays, setCustomDays] = useState("");
  const [dueDate, setDueDate] = useState(() =>
    calculateDueDate(getTodayDate(), "30 Days")
  );

  const [selectedCustomerId, setSelectedCustomerId] = useState("");
  const [selectedSupplierId, setSelectedSupplierId] = useState("");
  const [selectedSalesOrderId, setSelectedSalesOrderId] = useState("");

  const [partyName, setPartyName] = useState("");
  const [partyAddress, setPartyAddress] = useState("");
  const [shippingAddress, setShippingAddress] = useState("");
  const [partyPhone, setPartyPhone] = useState("");
  const [partyEmail, setPartyEmail] = useState("");
  const [partyGstin, setPartyGstin] = useState("");
  const [customerState, setCustomerState] = useState("");

  const [lineItems, setLineItems] = useState<LineItem[]>([createEmptyLineItem()]);
  const [invoiceDiscount, setInvoiceDiscount] = useState("0");
  const [taxRate, setTaxRate] = useState("18");
  const [taxType, setTaxType] = useState<"intra" | "inter">("intra");

  // Phase 2 & 3 Charges and Transport
  const [freightCharges, setFreightCharges] = useState("0");
  const [handlingCharges, setHandlingCharges] = useState("0");
  const [otherCharges, setOtherCharges] = useState("0");

  const [amountPaidState, setAmountPaidState] = useState("0");
  const [transporterName, setTransporterName] = useState("");
  const [vehicleNumber, setVehicleNumber] = useState("");
  const [lrNumber, setLrNumber] = useState("");
  const [ewayBillNumber, setEwayBillNumber] = useState("");
  const [transportDate, setTransportDate] = useState("");
  const [destination, setDestination] = useState("");

  const [notes, setNotes] = useState("");
  const [status, setStatus] = useState("Draft");
  const [editingId, setEditingId] = useState<string | null>(null);

  // Active Invoice Modals
  const [activePaymentInvoice, setActivePaymentInvoice] = useState<Invoice | null>(null);
  const [paymentInputAmount, setPaymentInputAmount] = useState("");
  const [paymentInputDate, setPaymentInputDate] = useState(getTodayDate());
  const [paymentInputMethod, setPaymentInputMethod] = useState<PaymentMethod>("Bank Transfer");
  const [paymentInputNotes, setPaymentInputNotes] = useState("");
  const [invoicePaymentsHistory, setInvoicePaymentsHistory] = useState<PaymentRecord[]>([]);

  // Activity Log Drawer State
  const [activeActivityInvoice, setActiveActivityInvoice] = useState<Invoice | null>(null);

  // Load Inventory
  useEffect(() => {
    const unsubscribe = onSnapshot(
      collection(db, "inventory"),
      (snapshot) => {
        const productList = snapshot.docs
          .map((document) => mapInventoryDoc(document.id, document.data()))
          .filter((product) => product.productName.trim() !== "")
          .sort((a, b) => a.productName.localeCompare(b.productName));

        setInventoryProducts(productList);
      },
      (error) => console.error("Error loading inventory:", error)
    );
    return () => unsubscribe();
  }, []);

  // Load Customers
useEffect(() => {
  const unsubscribeCustomers = onSnapshot(
    collection(db, "customers"),
    (snapshot) => {
      const customerList = snapshot.docs.map((document) => {
        const data = document.data();

        return {
          id: document.id,
          name: String(data.name ?? ""),
          phone: String(data.phone ?? ""),
          email: String(data.email ?? ""),
          city: String(data.city ?? ""),
          address: String(data.address ?? ""),
          billingAddress: String(data.billingAddress ?? ""),
          shippingAddress: String(data.shippingAddress ?? ""),
          gstin: String(data.gstin ?? ""),
          paymentTerms: String(data.paymentTerms ?? ""),
          state: String(data.state ?? ""),
        } satisfies CustomerOption;
      });

      customerList.sort((a, b) => a.name.localeCompare(b.name));
      setCustomers(customerList);
    },
    (error) => console.error("Error loading customers:", error)
  );

  const unsubscribeRetailers = onSnapshot(
    collection(db, "retailers"),
    (snapshot) => {
      const retailerList = snapshot.docs.map((document) => {
        const data = document.data();

        return {
          id: document.id,
          name: String(data.name ?? ""),
          storeName: String(data.storeName ?? ""),
          city: String(data.city ?? ""),
          state: String(data.state ?? ""),
          address: String(data.address ?? ""),
          location: String(data.location ?? ""),
          phone: String(data.phone ?? ""),
          mobile: String(data.mobile ?? ""),
          email: String(data.email ?? ""),
          gstin: String(data.gstin ?? ""),
        } satisfies RetailerOption;
      });

      retailerList.sort((a, b) =>
        (a.storeName || a.name || "").localeCompare(
          b.storeName || b.name || ""
        )
      );

      setRetailers(retailerList);
    },
    (error) => console.error("Error loading retailers:", error)
  );

  const unsubscribeSuppliers = onSnapshot(
    collection(db, "suppliers"),
    (snapshot) => {
      const supplierList = snapshot.docs.map((document) => {
        const data = document.data();

        return {
          id: document.id,
          name: String(data.name ?? ""),
          phone: String(data.phone ?? ""),
          email: String(data.email ?? ""),
          city: String(data.city ?? ""),
          address: String(data.address ?? ""),
          billingAddress: String(data.billingAddress ?? ""),
          shippingAddress: String(data.shippingAddress ?? ""),
          gstin: String(data.gstin ?? ""),
          paymentTerms: String(data.paymentTerms ?? ""),
          state: String(data.state ?? ""),
        } satisfies SupplierOption;
      });

      supplierList.sort((a, b) => a.name.localeCompare(b.name));
      setSuppliers(supplierList);
    },
    (error) => console.error("Error loading suppliers:", error)
  );

  return () => {
    unsubscribeCustomers();
    unsubscribeRetailers();
    unsubscribeSuppliers();
  };
}, []);

  // Load Sales Orders
  useEffect(() => {
    const unsubscribe = onSnapshot(
      collection(db, "sales"),
      (snapshot) => {
        const saleList = snapshot.docs.map((document) => {
          const data = document.data();
          return {
            id: document.id,
            customer: String(data.customer ?? ""),
            retailer: String(data.retailer ?? ""),
            partyId: String(data.partyId ?? ""),
            product: String(data.product ?? ""),
            productId: String(data.productId ?? ""),
            quantity: Number(data.quantity ?? 0),
            rate: Number(data.rate ?? 0),
            taxRate: Number(data.taxRate ?? 0),
            gstin: String(data.gstin ?? ""),
            notes: String(data.notes ?? ""),
            invoiceId: String(data.invoiceId ?? ""),
            inventoryAdjusted: Boolean(data.inventoryAdjusted),
          } satisfies SaleOption;
        });

        setSalesOrders(saleList);
      },
      (error) => console.error("Error loading sales orders:", error)
    );
    return () => unsubscribe();
  }, []);

  // Load All Payments (For Collected This Month Metric)
  useEffect(() => {
    async function loadPayments() {
      try {
        const data = await fetchAllPayments();
        setAllPayments(data);
      } catch (err) {
        console.error("Error loading all payments:", err);
      }
    }
    loadPayments();
  }, [invoices]);

  // Load Invoices
  useEffect(() => {
    const unsubscribe = onSnapshot(
      collection(db, "invoices"),
      (snapshot) => {
        const invoiceList = snapshot.docs.map((document) => {
          const data = document.data();
          const total = Number(data.total ?? 0);
          const paid = Number(data.amountPaid ?? 0);
          const balance = Math.max(0, Math.round((total - paid) * 100) / 100);
          const dueDateStr = String(data.dueDate ?? "");
          const workflowStatusStr = String(data.status ?? "Draft");

          const computedStatus =
            (data.paymentStatus as PaymentStatusType) ||
            computePaymentStatus(balance, paid, dueDateStr, workflowStatusStr);

          return {
            id: document.id,
            invoiceNumber: String(data.invoiceNumber ?? ""),
            type: (data.type === "purchase" ? "purchase" : "sales") as InvoiceType,
            invoiceDate: String(data.invoiceDate ?? ""),
            dueDate: dueDateStr,
            paymentTerms: String(data.paymentTerms ?? ""),
            customerId: String(data.customerId ?? ""),
            salesOrderId: String(data.salesOrderId ?? data.sourceOrderId ?? ""),
            partyName: String(data.partyName ?? ""),
            partyAddress: String(data.partyAddress ?? ""),
            shippingAddress: String(data.shippingAddress ?? ""),
            partyPhone: String(data.partyPhone ?? ""),
            partyEmail: String(data.partyEmail ?? ""),
            partyGstin: String(data.partyGstin ?? ""),
            customerState: String(data.customerState ?? ""),
            lineItems: normalizeLineItems(
              Array.isArray(data.lineItems)
                ? data.lineItems.map((item) =>
                    normalizeLineItem(item as Partial<LineItem>)
                  )
                : []
            ),
            subtotal: Number(data.subtotal ?? 0),
            discountAmount: Number(data.discountAmount ?? 0),
            taxableAmount: Number(data.taxableAmount ?? 0),
            taxType: (data.taxType === "inter" ? "inter" : "intra") as "intra" | "inter",
            taxRate: Number(data.taxRate ?? 0),
            cgstRate: Number(data.cgstRate ?? 0),
            cgstAmount: Number(data.cgstAmount ?? 0),
            sgstRate: Number(data.sgstRate ?? 0),
            sgstAmount: Number(data.sgstAmount ?? 0),
            igstRate: Number(data.igstRate ?? 0),
            igstAmount: Number(data.igstAmount ?? 0),
            taxAmount: Number(data.taxAmount ?? 0),
            freightCharges: Number(data.freightCharges ?? 0),
            handlingCharges: Number(data.handlingCharges ?? 0),
            otherCharges: Number(data.otherCharges ?? 0),
            totalCharges: Number(data.totalCharges ?? 0),
            total,
            amountPaid: paid,
            balanceDue: balance,
            paymentStatus: computedStatus,
            transporterName: String(data.transporterName ?? ""),
            vehicleNumber: String(data.vehicleNumber ?? ""),
            lrNumber: String(data.lrNumber ?? ""),
            ewayBillNumber: String(data.ewayBillNumber ?? ""),
            transportDate: String(data.transportDate ?? ""),
            destination: String(data.destination ?? ""),
            activities: Array.isArray(data.activities) ? (data.activities as InvoiceActivity[]) : [],
            notes: String(data.notes ?? ""),
            status: workflowStatusStr,
          } satisfies Invoice;
        });

        invoiceList.sort((a, b) => b.invoiceDate.localeCompare(a.invoiceDate));
        setInvoices(invoiceList);
      },
      (error) => console.error("Error loading invoices:", error)
    );
    return () => unsubscribe();
  }, []);

  const previewTotals = useMemo(
    () =>
      calculateInvoiceTotals(
        lineItems,
        Number(taxRate) || 0,
        Number(invoiceDiscount) || 0,
        taxType,
        Number(freightCharges) || 0,
        Number(handlingCharges) || 0,
        Number(otherCharges) || 0,
        Number(amountPaidState) || 0,
        dueDate,
        status
      ),
    [
      lineItems,
      taxRate,
      invoiceDiscount,
      taxType,
      freightCharges,
      handlingCharges,
      otherCharges,
      amountPaidState,
      dueDate,
      status,
    ]
  );

  const salesAnalytics = useMemo(
    () => computeOutstandingAnalytics(invoices, "sales", allPayments),
    [invoices, allPayments]
  );

  const purchaseAnalytics = useMemo(
    () => computeOutstandingAnalytics(invoices, "purchase", allPayments),
    [invoices, allPayments]
  );

  const activeAnalytics =
    lockedType === "purchase" ? purchaseAnalytics : salesAnalytics;

  // Phase 3 Receivables Filters
  const filteredInvoices = useMemo(() => {
    const today = new Date();
    const todayStr = getTodayDate();
    const dayOfWeek = today.getDay();
    const distanceToMonday = (dayOfWeek + 6) % 7;
    const startOfWeek = new Date(today);
    startOfWeek.setDate(today.getDate() - distanceToMonday);
    const endOfWeek = new Date(startOfWeek);
    endOfWeek.setDate(startOfWeek.getDate() + 6);

    const startOfWeekStr = startOfWeek.toISOString().slice(0, 10);
    const endOfWeekStr = endOfWeek.toISOString().slice(0, 10);
    const currentMonthPrefix = todayStr.slice(0, 7);

    const prevDate = new Date(today.getFullYear(), today.getMonth() - 1, 1);
    const lastMonthPrefix = prevDate.toISOString().slice(0, 7);

    return invoices.filter((inv) => {
      if (filterType !== "all" && inv.type !== filterType) return false;

      // Receivables Category / Status Filter
      if (filterReceivablesCategory === "outstanding") {
        if (inv.status === "Cancelled" || (inv.balanceDue ?? inv.total) <= 0) return false;
      } else if (filterReceivablesCategory === "overdue") {
        if (
          inv.status === "Cancelled" ||
          (inv.balanceDue ?? inv.total) <= 0 ||
          !inv.dueDate ||
          inv.dueDate >= todayStr
        )
          return false;
      } else if (filterReceivablesCategory === "due_this_week") {
        if (
          inv.status === "Cancelled" ||
          (inv.balanceDue ?? inv.total) <= 0 ||
          !inv.dueDate ||
          inv.dueDate < startOfWeekStr ||
          inv.dueDate > endOfWeekStr
        )
          return false;
      } else if (filterReceivablesCategory === "due_this_month") {
        if (
          inv.status === "Cancelled" ||
          (inv.balanceDue ?? inv.total) <= 0 ||
          !inv.dueDate ||
          !inv.dueDate.startsWith(currentMonthPrefix)
        )
          return false;
      } else if (
        filterReceivablesCategory === "Paid" ||
        filterReceivablesCategory === "Unpaid" ||
        filterReceivablesCategory === "Partially Paid"
      ) {
        if (inv.paymentStatus !== filterReceivablesCategory) return false;
      }

      // Date Range Filter
      if (filterDateRange === "this_month") {
        if (!inv.invoiceDate.startsWith(currentMonthPrefix)) return false;
      } else if (filterDateRange === "last_month") {
        if (!inv.invoiceDate.startsWith(lastMonthPrefix)) return false;
      }

      // Case-Insensitive Search
      if (searchTerm.trim()) {
        const term = searchTerm.toLowerCase().trim();
        const matchNumber = inv.invoiceNumber.toLowerCase().includes(term);
        const matchParty = inv.partyName.toLowerCase().includes(term);
        const matchGstin = inv.partyGstin.toLowerCase().includes(term);
        if (!matchNumber && !matchParty && !matchGstin) return false;
      }

      return true;
    });
  }, [invoices, filterType, filterReceivablesCategory, filterDateRange, searchTerm]);

  function resetForm() {
    setType(lockedType ?? "sales");
    setInvoiceNumber("");
    setInvoiceDate(getTodayDate());
    setPaymentTerms("30 Days");
    setCustomDays("");
    setDueDate(calculateDueDate(getTodayDate(), "30 Days"));
    setSelectedCustomerId("");
    setSelectedSupplierId("");
    setSelectedSalesOrderId("");
    setPartyName("");
    setPartyAddress("");
    setShippingAddress("");
    setPartyPhone("");
    setPartyEmail("");
    setPartyGstin("");
    setCustomerState("");
    setLineItems([createEmptyLineItem()]);
    setInvoiceDiscount("0");
    setTaxRate("18");
    setTaxType("intra");
    setFreightCharges("0");
    setHandlingCharges("0");
    setOtherCharges("0");
    setAmountPaidState("0");
    setTransporterName("");
    setVehicleNumber("");
    setLrNumber("");
    setEwayBillNumber("");
    setTransportDate("");
    setDestination("");
    setNotes("");
    setStatus("Draft");
    setEditingId(null);
  }

  function handleTypeChange(nextType: InvoiceType) {
    if (lockedType) return;
    setType(nextType);
    if (!editingId) {
      const count = invoices.filter((invoice) => invoice.type === nextType).length;
      setInvoiceNumber(generateInvoiceNumber(nextType, count));
      setLineItems([createEmptyLineItem()]);
    }
  }

  useEffect(() => {
    if (!editingId && !invoiceNumber) {
      const count = invoices.filter((invoice) => invoice.type === type).length;
      setInvoiceNumber(generateInvoiceNumber(type, count));
    }
  }, [editingId, invoiceNumber, invoices, type]);

  function handleDateOrTermsChange(nextDate: string, nextTerms: string, nextCustomDays?: string) {
    setInvoiceDate(nextDate);
    setPaymentTerms(nextTerms);
    const parsedCustom = nextCustomDays !== undefined ? Number(nextCustomDays) : Number(customDays);
    const calculated = calculateDueDate(nextDate, nextTerms, parsedCustom);
    if (calculated) {
      setDueDate(calculated);
    }
  }

  function handleCustomerSelect(customerId: string) {
    setSelectedCustomerId(customerId);
    if (!customerId) return;

    const cust = customers.find((c) => c.id === customerId);
    if (cust) {
      setPartyName(cust.name || "");
      const billing = cust.billingAddress || cust.address || cust.city || "";
      setPartyAddress(billing);
      setShippingAddress(cust.shippingAddress || billing);
      setPartyPhone(cust.phone || "");
      setPartyEmail(cust.email || "");
      setPartyGstin(cust.gstin || "");

      if (cust.paymentTerms) {
        handleDateOrTermsChange(invoiceDate, cust.paymentTerms);
      }

      if (cust.state) {
        setCustomerState(cust.state);
        const isSameState = cust.state.trim().toLowerCase() === COMPANY.state.toLowerCase();
        setTaxType(isSameState ? "intra" : "inter");
      }
    }
  }

  function handleSupplierSelect(supplierId: string) {
    setSelectedSupplierId(supplierId);

    if (!supplierId) {
      setPartyName("");
      setPartyAddress("");
      setShippingAddress("");
      setPartyPhone("");
      setPartyEmail("");
      setPartyGstin("");
      setCustomerState("");
      return;
    }

    const supplier = suppliers.find((s) => s.id === supplierId);
    if (!supplier) return;

    setPartyName(supplier.name || "");

    const billing =
      supplier.billingAddress || supplier.address || supplier.city || "";

    setPartyAddress(billing);
    setShippingAddress(supplier.shippingAddress || billing);
    setPartyPhone(supplier.phone || "");
    setPartyEmail(supplier.email || "");
    setPartyGstin(supplier.gstin || "");
    setCustomerState(supplier.state || "");

    if (supplier.paymentTerms) {
      handleDateOrTermsChange(invoiceDate, supplier.paymentTerms);
    }

    if (supplier.state) {
      const isSameState =
        supplier.state.trim().toLowerCase() === COMPANY.state.toLowerCase();
      setTaxType(isSameState ? "intra" : "inter");
    }
  }

  function handleSalesOrderSelect(orderId: string) {
    setSelectedSalesOrderId(orderId);
    if (!orderId) return;

    const so = salesOrders.find((s) => s.id === orderId);
    if (so) {
      if (so.invoiceId) {
        alert(`Note: This Sales Order already has an invoice linked (${so.invoiceId}).`);
      }

      if (so.partyId) {
        const cust = customers.find((c) => c.id === so.partyId);
        if (cust) {
          handleCustomerSelect(cust.id);
        } else {
          setPartyName(so.customer || so.retailer || "");
          setPartyGstin(so.gstin || "");
        }
      } else {
        setPartyName(so.customer || so.retailer || "");
        setPartyGstin(so.gstin || "");
      }

      const matchedProduct = inventoryProducts.find(
        (p) => p.id === so.productId || p.productName.toLowerCase() === so.product.toLowerCase()
      );

      const newItem: LineItem = normalizeLineItem({
        productId: matchedProduct?.id || so.productId || "",
        description: matchedProduct?.productName || so.product || "",
        sku: matchedProduct?.sku || "",
        hsnCode: matchedProduct?.hsnCode || "",
        gstRate: matchedProduct?.gstRate ?? so.taxRate ?? 0,
        availableStock: matchedProduct?.currentStock,
        quantity: so.quantity || 1,
        rate: so.rate || 0,
        discountPercent: 0,
      });

      setLineItems([newItem]);

      if (so.taxRate) {
        setTaxRate(String(so.taxRate));
      }
      if (so.notes) {
        const soNotes = so.notes;
        setNotes((prev) => (prev ? `${prev}\n${soNotes}` : soNotes));
      }
    }
  }

  function updateLineItem(index: number, field: keyof LineItem, value: string) {
    setLineItems((current) =>
      current.map((item, itemIndex) => {
        if (itemIndex !== index) return item;

        const nextItem = { ...item };

        if (field === "description" || field === "sku" || field === "hsnCode") {
          nextItem[field] = value;
        } else if (field === "productId") {
          const product = inventoryProducts.find(
            (inventoryProduct) => inventoryProduct.id === value
          );

          nextItem.productId = value;
          nextItem.description = product?.productName ?? "";
          nextItem.sku = product?.sku ?? "";
          nextItem.hsnCode = product?.hsnCode ?? "";
          nextItem.gstRate = product?.gstRate ?? 0;
          nextItem.availableStock = product?.currentStock;

          if (product?.gstRate && (!taxRate || taxRate === "0")) {
            setTaxRate(String(product.gstRate));
          }
        } else if (field === "unit") {
          nextItem.unit = value;
        } else if (
          field === "quantity" ||
          field === "rate" ||
          field === "discountPercent" ||
          field === "gstRate"
        ) {
          const numericValue = Number(value);
          const safeVal = Number.isFinite(numericValue) ? numericValue : 0;

          if (field === "quantity") nextItem.quantity = safeVal;
          if (field === "rate") nextItem.rate = safeVal;
          if (field === "discountPercent") nextItem.discountPercent = safeVal;
          if (field === "gstRate") nextItem.gstRate = safeVal;

          nextItem.discountAmount =
            Math.round(
              nextItem.quantity *
                nextItem.rate *
                ((nextItem.discountPercent || 0) / 100) *
                100
            ) / 100;
          nextItem.amount = calculateLineAmount(
            nextItem.quantity,
            nextItem.rate,
            nextItem.discountPercent || 0
          );
        }

        return nextItem;
      })
    );
  }

  function addLineItem() {
    setLineItems((current) => [...current, createEmptyLineItem()]);
  }

  function removeLineItem(index: number) {
    setLineItems((current) => {
      if (current.length === 1) return current;
      return current.filter((_, itemIndex) => itemIndex !== index);
    });
  }

  function validateForm() {
    if (!partyName.trim()) {
      alert(type === "sales" ? "Customer name is required." : "Vendor name is required.");
      return false;
    }

    if (!invoiceDate) {
      alert("Invoice date is required.");
      return false;
    }

    const validItems = lineItems.filter((item) => {
      if (type === "sales" || type === "purchase") {
        return item.productId && item.quantity > 0;
      }
      return item.description.trim() && item.quantity > 0;
    });

    if (validItems.length === 0) {
      alert("Add at least one line item with a product and quantity.");
      return false;
    }

    if (type === "sales") {
      const selectedSo = salesOrders.find((s) => s.id === selectedSalesOrderId);
      const isAlreadyAdjusted = selectedSo?.inventoryAdjusted === true;

      if (!isAlreadyAdjusted) {
        for (const item of validItems) {
          const invProduct = inventoryProducts.find((p) => p.id === item.productId);
          const currentStock = invProduct?.currentStock ?? item.availableStock ?? 0;

          if (item.quantity > currentStock) {
            alert(
              `Insufficient Inventory for product "${item.description}".\nRequested: ${item.quantity}\nAvailable Stock: ${currentStock}`
            );
            return false;
          }
        }
      }
    }

    return true;
  }

  function getFormInvoice(id = editingId ?? "preview") {
    const existingInv = invoices.find((inv) => inv.id === editingId);
    const existingActs = existingInv?.activities || [];

    return buildInvoiceFromForm(
      id,
      invoiceNumber,
      type,
      invoiceDate,
      dueDate,
      paymentTerms,
      selectedCustomerId,
      selectedSalesOrderId,
      partyName,
      partyAddress,
      shippingAddress,
      partyPhone,
      partyEmail,
      partyGstin,
      customerState,
      lineItems,
      Number(taxRate) || 0,
      Number(invoiceDiscount) || 0,
      taxType,
      Number(freightCharges) || 0,
      Number(handlingCharges) || 0,
      Number(otherCharges) || 0,
      Number(amountPaidState) || 0,
      transporterName,
      vehicleNumber,
      lrNumber,
      ewayBillNumber,
      transportDate,
      destination,
      notes,
      status,
      existingActs
    );
  }

  async function saveInvoice() {
  if (!validateForm()) return;

  const invoice = getFormInvoice();

  const validLineItems = invoice.lineItems.filter(
    (item) => item.productId && item.quantity > 0
  );

  const isNew = !editingId;

  const initialActivity = isNew
    ? [
        createActivityRecord(
          "Invoice Created",
          "User",
          `Initial total: ${formatCurrency(invoice.total)}`
        ),
      ]
    : [
        createActivityRecord(
          "Invoice Updated",
          "User",
          `Updated total: ${formatCurrency(invoice.total)}`
        ),
        ...(invoice.activities || []),
      ];

  const firestoreLineItems = validLineItems.map(
    ({ availableStock: _drop, ...rest }) => rest
  );

  const payload = sanitizeForFirestore({
    invoiceNumber: invoice.invoiceNumber,
    type: invoice.type,
    invoiceDate: invoice.invoiceDate,
    dueDate: invoice.dueDate ?? "",
    paymentTerms: invoice.paymentTerms ?? "",
    customerId: invoice.customerId ?? "",
    salesOrderId: invoice.salesOrderId ?? "",
    partyName: invoice.partyName,
    partyAddress: invoice.partyAddress,
    shippingAddress: invoice.shippingAddress ?? "",
    partyPhone: invoice.partyPhone,
    partyEmail: invoice.partyEmail,
    partyGstin: invoice.partyGstin,
    customerState: invoice.customerState ?? "",
    lineItems: firestoreLineItems,
    subtotal: invoice.subtotal,
    discountAmount: invoice.discountAmount ?? 0,
    taxableAmount: invoice.taxableAmount ?? 0,
    taxType: invoice.taxType ?? "intra",
    taxRate: invoice.taxRate,
    cgstRate: invoice.cgstRate ?? 0,
    cgstAmount: invoice.cgstAmount ?? 0,
    sgstRate: invoice.sgstRate ?? 0,
    sgstAmount: invoice.sgstAmount ?? 0,
    igstRate: invoice.igstRate ?? 0,
    igstAmount: invoice.igstAmount ?? 0,
    taxAmount: invoice.taxAmount,
    freightCharges: invoice.freightCharges ?? 0,
    handlingCharges: invoice.handlingCharges ?? 0,
    otherCharges: invoice.otherCharges ?? 0,
    totalCharges: invoice.totalCharges ?? 0,
    total: invoice.total,
    amountPaid: invoice.amountPaid ?? 0,
    balanceDue: invoice.balanceDue ?? invoice.total,
    paymentStatus: invoice.paymentStatus ?? "Unpaid",
    transporterName: invoice.transporterName ?? "",
    vehicleNumber: invoice.vehicleNumber ?? "",
    lrNumber: invoice.lrNumber ?? "",
    ewayBillNumber: invoice.ewayBillNumber ?? "",
    transportDate: invoice.transportDate ?? "",
    destination: invoice.destination ?? "",
    activities: initialActivity,
    notes: invoice.notes,
    status: invoice.status,
  });

  try {
    if (editingId) {
      // Existing invoice: NEVER generate a new number.
      await updateDoc(doc(db, "invoices", editingId), {
        ...payload,
        updatedAt: serverTimestamp(),
      });
    } else {
      // New invoice: invoice number will be assigned atomically
      // inside createDirectInvoiceWithLinkedOrders().
      const invoiceRef = doc(collection(db, "invoices"));

      await createDirectInvoiceWithLinkedOrders(
        payload,
        invoiceRef
      );
    }

    resetForm();
    alert("Invoice saved successfully.");
  } catch (error) {
    console.error("Error saving invoice:", error);
    alert(
      error instanceof Error
        ? error.message
        : "Could not save invoice."
    );
  }
}

  async function updateInvoiceStatus(invoice: Invoice, nextStatus: string) {
    try {
      const activity = createActivityRecord(`Invoice Status set to ${nextStatus}`, "User");
      const updatedActivities = [activity, ...(invoice.activities || [])];

      await updateDoc(doc(db, "invoices", invoice.id), {
        status: nextStatus,
        activities: updatedActivities,
        updatedAt: serverTimestamp(),
      });

      alert(`Invoice #${invoice.invoiceNumber} status set to ${nextStatus}.`);
    } catch (err) {
      console.error("Error updating invoice status:", err);
      alert("Could not update status.");
    }
  }

  function startEditing(invoice: Invoice) {
    if (invoice.status === "Cancelled") {
      alert("Cancelled invoices cannot be edited.");
      return;
    }

    setEditingId(invoice.id);
    setType(invoice.type);
    setInvoiceNumber(invoice.invoiceNumber);
    setInvoiceDate(invoice.invoiceDate);
    setPaymentTerms(invoice.paymentTerms || "30 Days");
    setDueDate(invoice.dueDate);
    setSelectedCustomerId(invoice.customerId || "");
    setSelectedSupplierId(
      invoice.type === "purchase"
        ? suppliers.find(
            (supplier) =>
              supplier.name.trim().toLowerCase() ===
              invoice.partyName.trim().toLowerCase()
          )?.id || ""
        : ""
    );
    setSelectedSalesOrderId(invoice.salesOrderId || "");
    setPartyName(invoice.partyName);
    setPartyAddress(invoice.partyAddress);
    setShippingAddress(invoice.shippingAddress || "");
    setPartyPhone(invoice.partyPhone);
    setPartyEmail(invoice.partyEmail);
    setPartyGstin(invoice.partyGstin);
    setCustomerState(invoice.customerState || "");
    setLineItems(
      invoice.lineItems.length > 0 ? invoice.lineItems : [createEmptyLineItem()]
    );
    setInvoiceDiscount(String(invoice.discountAmount || 0));
    setTaxRate(String(invoice.taxRate));
    setTaxType(invoice.taxType || "intra");
    setFreightCharges(String(invoice.freightCharges || 0));
    setHandlingCharges(String(invoice.handlingCharges || 0));
    setOtherCharges(String(invoice.otherCharges || 0));
    setAmountPaidState(String(invoice.amountPaid || 0));
    setTransporterName(invoice.transporterName || "");
    setVehicleNumber(invoice.vehicleNumber || "");
    setLrNumber(invoice.lrNumber || "");
    setEwayBillNumber(invoice.ewayBillNumber || "");
    setTransportDate(invoice.transportDate || "");
    setDestination(invoice.destination || "");
    setNotes(invoice.notes);
    setStatus(invoice.status);

    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function deleteInvoice(id: string) {
    const confirmed = window.confirm("Are you sure you want to delete this invoice?");
    if (!confirmed) return;

    try {
      await deleteDoc(doc(db, "invoices", id));
      if (editingId === id) resetForm();
    } catch (error) {
      console.error("Error deleting invoice:", error);
      alert("Could not delete invoice.");
    }
  }

  async function logInvoiceActivity(invoiceId: string, action: string, details?: string) {
    try {
      const invRef = doc(db, "invoices", invoiceId);
      const targetInv = invoices.find((i) => i.id === invoiceId);
      const existingActs = targetInv?.activities || [];
      const newAct = createActivityRecord(action, "User", details);

      await updateDoc(invRef, {
        activities: [newAct, ...existingActs],
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      console.error("Error logging activity:", err);
    }
  }

  async function handleDownloadPdf(invoice: Invoice) {
    await downloadInvoicePdf(invoice);
    await logInvoiceActivity(invoice.id, "PDF Downloaded");
  }

  function handleEmailInvoice(invoice: Invoice) {
    let targetEmail = invoice.partyEmail;

    if (invoice.type === "sales") {
      const cust = customers.find((c) => c.id === invoice.customerId);
      targetEmail = cust?.email || invoice.partyEmail;
    } else {
      const supplier = suppliers.find(
        (entry) =>
          entry.name.trim().toLowerCase() ===
          invoice.partyName.trim().toLowerCase()
      );
      targetEmail = supplier?.email || invoice.partyEmail;
    }

    const { url, error } = generateInvoiceEmailLink(invoice, targetEmail);

    if (error) {
      alert(error);
      return;
    }

    logInvoiceActivity(invoice.id, "Invoice Shared via Email", `Sent to ${targetEmail}`);
    window.location.href = url;
  }

  function handleWhatsAppInvoice(invoice: Invoice) {
    let targetPhone = invoice.partyPhone;

    if (invoice.type === "sales") {
      const cust = customers.find((c) => c.id === invoice.customerId);
      targetPhone = cust?.phone || invoice.partyPhone;
    } else {
      const supplier = suppliers.find(
        (entry) =>
          entry.name.trim().toLowerCase() ===
          invoice.partyName.trim().toLowerCase()
      );
      targetPhone = supplier?.phone || invoice.partyPhone;
    }

    const { url, error } = generateInvoiceWhatsAppLink(invoice, targetPhone);

    if (error) {
      alert(error);
      return;
    }

    logInvoiceActivity(invoice.id, "Invoice Shared via WhatsApp", `Sent to ${targetPhone}`);
    window.open(url, "_blank", "noopener,noreferrer");
  }

  // Payment Recording Modal Handler
  async function openPaymentModal(invoice: Invoice) {
    if (invoice.status === "Cancelled") {
      alert("Cannot record payment on a cancelled invoice.");
      return;
    }

    setActivePaymentInvoice(invoice);
    const balance = Number(invoice.balanceDue ?? invoice.total);
    setPaymentInputAmount(String(balance > 0 ? balance : ""));
    setPaymentInputDate(getTodayDate());
    setPaymentInputMethod("Bank Transfer");
    setPaymentInputNotes("");

    try {
      const history = await fetchPaymentsForInvoice(invoice.id);
      setInvoicePaymentsHistory(history);
    } catch (err) {
      console.error("Error loading payment history:", err);
      setInvoicePaymentsHistory([]);
    }
  }

  async function handleSavePayment() {
    if (!activePaymentInvoice) return;

    const amt = Number(paymentInputAmount);
    const balance = Number(activePaymentInvoice.balanceDue ?? activePaymentInvoice.total);

    if (!Number.isFinite(amt) || amt <= 0) {
      alert("Payment amount must be greater than 0.");
      return;
    }

    if (amt > balance + 0.01) {
      alert(`Payment amount (₹${amt}) exceeds the remaining balance (₹${balance}).`);
      return;
    }

    try {
      await recordInvoicePayment({
        invoiceId: activePaymentInvoice.id,
        amount: amt,
        paymentDate: paymentInputDate,
        paymentMethod: paymentInputMethod,
        notes: paymentInputNotes,
      });

      alert(`Payment of ₹${amt} recorded successfully.`);
      setActivePaymentInvoice(null);
    } catch (error) {
      console.error("Error recording payment:", error);
      alert(error instanceof Error ? error.message : "Could not record payment.");
    }
  }

  const isPurchaseView = lockedType === "purchase";
  const partyColumnLabel = isPurchaseView ? "Supplier / Vendor" : "Customer / Party";
  const listTitle = isPurchaseView
    ? "Invoices & Payables List"
    : "Invoices & Receivables List";
  const exportButtonLabel = isPurchaseView
    ? "Export Payables CSV"
    : "Export Collections CSV";
  const searchPlaceholder = isPurchaseView
    ? "Search Supplier, Invoice #, GSTIN..."
    : "Search Customer, Invoice #, GSTIN...";
  const filterCategoryLabel = isPurchaseView
    ? "All Payables & Statuses"
    : "All Receivables & Statuses";
  const outstandingSubtitle = isPurchaseView
    ? "Amount payable to suppliers"
    : "Active balances";
  const lastKpiLabel = isPurchaseView ? "Paid This Month" : "Collected This Month";

  function exportBalancesCsv() {
    if (filteredInvoices.length === 0) {
      alert("No invoices available to export.");
      return;
    }

    const headers = [
      isPurchaseView ? "Supplier / Vendor" : "Customer / Party",
      "Invoice Number",
      "Invoice Date",
      "Due Date",
      "Invoice Amount (INR)",
      "Paid Amount (INR)",
      "Balance Due (INR)",
      "Payment Status",
    ];

    const rows = filteredInvoices.map((inv) => [
      `"${inv.partyName.replace(/"/g, '""')}"`,
      `"${inv.invoiceNumber.replace(/"/g, '""')}"`,
      `"${inv.invoiceDate}"`,
      `"${inv.dueDate || ""}"`,
      inv.total.toFixed(2),
      (inv.amountPaid || 0).toFixed(2),
      (inv.balanceDue ?? inv.total).toFixed(2),
      `"${inv.paymentStatus || "Unpaid"}"`,
    ]);

    const csvContent =
      "data:text/csv;charset=utf-8," +
      [headers.join(","), ...rows.map((e) => e.join(","))].join("\n");

    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute(
      "download",
      `CRM_${isPurchaseView ? "Payables" : "Collections"}_${new Date().toISOString().slice(0, 10)}.csv`
    );
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  }

  const partyLabel = type === "sales" ? "Customer" : "Vendor";

  return (
    <div>
      {/* HEADER */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold">{pageTitle}</h1>
          <p className="mt-1 text-gray-500">{pageDescription}</p>
        </div>

        <div className="flex items-center gap-3">
          <button
            onClick={exportBalancesCsv}
            className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700"
          >
            <Download size={16} />
            {exportButtonLabel}
          </button>
        </div>
      </div>

      {/* Outstanding balances analytics (5 KPIs) */}
      <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <div className="rounded-xl border border-gray-200 bg-white p-4 shadow-sm">
          <span className="text-xs font-semibold uppercase tracking-wider text-gray-500">
            Total Outstanding
          </span>
          <div className="mt-1 text-xl font-bold text-gray-900">
            {formatCurrency(activeAnalytics.totalOutstanding)}
          </div>
          <span className="text-xs text-gray-400">{outstandingSubtitle}</span>
        </div>

        <div className="rounded-xl border border-red-200 bg-red-50/50 p-4 shadow-sm">
          <span className="text-xs font-semibold uppercase tracking-wider text-red-600">
            Overdue
          </span>
          <div className="mt-1 text-xl font-bold text-red-600">
            {formatCurrency(activeAnalytics.overdueAmount)}
          </div>
          <span className="text-xs text-red-400">Past due date</span>
        </div>

        <div className="rounded-xl border border-amber-200 bg-amber-50/50 p-4 shadow-sm">
          <span className="text-xs font-semibold uppercase tracking-wider text-amber-700">
            Due This Week
          </span>
          <div className="mt-1 text-xl font-bold text-amber-700">
            {formatCurrency(activeAnalytics.dueThisWeek)}
          </div>
          <span className="text-xs text-amber-500">Current calendar week</span>
        </div>

        <div className="rounded-xl border border-indigo-200 bg-indigo-50/50 p-4 shadow-sm">
          <span className="text-xs font-semibold uppercase tracking-wider text-indigo-700">
            Due This Month
          </span>
          <div className="mt-1 text-xl font-bold text-indigo-700">
            {formatCurrency(activeAnalytics.dueThisMonth)}
          </div>
          <span className="text-xs text-indigo-400">Current month total</span>
        </div>

        <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-4 shadow-sm">
          <span className="text-xs font-semibold uppercase tracking-wider text-emerald-700">
            {lastKpiLabel}
          </span>
          <div className="mt-1 text-xl font-bold text-emerald-700">
            {formatCurrency(activeAnalytics.paymentsThisMonth)}
          </div>
          <span className="text-xs text-emerald-500">Payments recorded</span>
        </div>
      </div>

      {/* Create / Edit Invoice Form */}
      <div className="mt-8 min-w-0 max-w-5xl overflow-hidden rounded-xl border border-gray-200 bg-white p-4 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <h2 className="text-lg font-semibold">
            {editingId ? "Edit Invoice" : "Create Invoice"}
          </h2>

          {!lockedType && (
            <div className="flex rounded-lg border border-gray-200 p-1">
              <button
                type="button"
                onClick={() => handleTypeChange("sales")}
                className={`rounded-md px-4 py-2 text-sm font-medium transition ${
                  type === "sales"
                    ? "bg-indigo-600 text-white"
                    : "text-gray-600 hover:bg-gray-50"
                }`}
              >
                Sales Invoice
              </button>
              <button
                type="button"
                onClick={() => handleTypeChange("purchase")}
                className={`rounded-md px-4 py-2 text-sm font-medium transition ${
                  type === "purchase"
                    ? "bg-indigo-600 text-white"
                    : "text-gray-600 hover:bg-gray-50"
                }`}
              >
                Purchase Invoice
              </button>
            </div>
          )}
        </div>

        {/* Master Selectors */}
       <div className="mt-5 grid gap-4 md:grid-cols-2">
  {type === "sales" && (
    <>
      {/* Party Type */}
      <div>
        <label className="mb-1 block text-xs font-medium text-gray-500">
          Party Type
        </label>

        <select
          value={partyType}
          onChange={(e) => {
            const nextType = e.target.value as "customer" | "retailer";

            setPartyType(nextType);

            // Clear the other selection
            if (nextType === "customer") {
              setSelectedRetailerId("");
            } else {
              setSelectedCustomerId("");
            }

            // Clear party details
            setPartyName("");
            setPartyAddress("");
            setShippingAddress("");
            setPartyPhone("");
            setPartyEmail("");
            setPartyGstin("");
            setCustomerState("");
          }}
          className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm"
        >
          <option value="customer">Customer</option>
          <option value="retailer">Retailer</option>
        </select>
      </div>

      {/* Customer / Retailer Master Integration */}
      <div>
        <label className="mb-1 block text-xs font-medium text-gray-500">
          {partyType === "customer"
            ? "Customer Master Integration"
            : "Retailer Master Integration"}
        </label>

        {partyType === "customer" ? (
          <select
            value={selectedCustomerId}
            onChange={(e) => handleCustomerSelect(e.target.value)}
            className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm"
          >
            <option value="">-- Select Customer --</option>

            {customers.map((cust) => (
              <option key={cust.id} value={cust.id}>
                {cust.name} {cust.city ? `(${cust.city})` : ""}
              </option>
            ))}
          </select>
        ) : (
          <select
            value={selectedRetailerId}
            onChange={(e) => {
              const retailerId = e.target.value;

              setSelectedRetailerId(retailerId);

              const retailer = retailers.find(
                (r) => r.id === retailerId
              );

              if (!retailer) {
                setPartyName("");
                setPartyAddress("");
                setShippingAddress("");
                setPartyPhone("");
                setPartyEmail("");
                setPartyGstin("");
                setCustomerState("");
                return;
              }

              setPartyName(
                retailer.storeName ||
                  retailer.name ||
                  ""
              );

              setPartyAddress(
                retailer.address ||
                  retailer.location ||
                  ""
              );

              setShippingAddress(
                retailer.address ||
                  retailer.location ||
                  ""
              );

              setPartyPhone(
                retailer.phone ||
                  retailer.mobile ||
                  ""
              );

              setPartyEmail(
                retailer.email ||
                  ""
              );

              setPartyGstin(
                retailer.gstin ||
                  ""
              );

              setCustomerState(
                retailer.state ||
                  ""
              );
            }}
            className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm"
          >
            <option value="">-- Select Retailer --</option>

            {retailers.map((retailer) => (
              <option key={retailer.id} value={retailer.id}>
                {retailer.storeName || retailer.name || "Unnamed Retailer"}
                {retailer.city ? ` (${retailer.city})` : ""}
              </option>
            ))}
          </select>
        )}
      </div>

      {/* Sales Order Integration */}
      <div className="md:col-span-2">
        <label className="mb-1 block text-xs font-medium text-gray-500">
          Sales Order Integration
        </label>

        <select
          value={selectedSalesOrderId}
          onChange={(e) => handleSalesOrderSelect(e.target.value)}
          className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm"
        >
          <option value="">-- Select Sales Order --</option>

          {salesOrders
            .filter((so) => {
              if (partyType === "customer") {
                return !!so.customer;
              }

              return !!so.retailer;
            })
            .map((so) => (
              <option key={so.id} value={so.id}>
                Order #{so.id.slice(0, 6)} —{" "}
                {so.customer || so.retailer || "Guest"}{" "}
                ({so.product} x {so.quantity})
                {so.invoiceId ? " [Invoiced]" : ""}
              </option>
            ))}
        </select>
      </div>
    </>
  )}

  {type === "purchase" && (
    <div className="md:col-span-2">
      <label className="mb-1 block text-xs font-medium text-gray-500">
        Supplier Master Integration
      </label>

      <select
        value={selectedSupplierId}
        onChange={(e) => handleSupplierSelect(e.target.value)}
        className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm"
      >
        <option value="">-- Select Supplier --</option>

        {suppliers.map((supplier) => (
          <option key={supplier.id} value={supplier.id}>
            {supplier.name} {supplier.city ? `(${supplier.city})` : ""}
          </option>
        ))}
      </select>
    </div>
  )}
</div>

        {/* Header Controls */}
        <div className="mt-5 grid gap-4 md:grid-cols-4">
          <div>
            <label className="mb-1 block text-xs font-medium text-gray-500">
              Invoice Number
            </label>
            <input
              type="text"
              placeholder="Invoice Number"
              value={invoiceNumber}
              onChange={(event) => setInvoiceNumber(event.target.value)}
              className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-gray-500">
              Invoice Date
            </label>
            <input
              type="date"
              value={invoiceDate}
              onChange={(event) =>
                handleDateOrTermsChange(event.target.value, paymentTerms)
              }
              className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-gray-500">
              Payment Terms
            </label>
            <select
              value={paymentTerms}
              onChange={(event) =>
                handleDateOrTermsChange(invoiceDate, event.target.value)
              }
              className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm"
            >
              {PAYMENT_TERMS_OPTIONS.map((term) => (
                <option key={term} value={term}>
                  {term}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-gray-500">
              Due Date {paymentTerms === "Custom" ? "(Editable)" : "(Auto-calculated)"}
            </label>
            {paymentTerms === "Custom" ? (
              <div className="flex gap-2">
                <input
                  type="number"
                  placeholder="Days"
                  value={customDays}
                  onChange={(e) => {
                    setCustomDays(e.target.value);
                    handleDateOrTermsChange(invoiceDate, "Custom", e.target.value);
                  }}
                  className="w-20 rounded-lg border border-gray-300 px-2 py-2 text-sm"
                />
                <input
                  type="date"
                  value={dueDate}
                  onChange={(event) => setDueDate(event.target.value)}
                  className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
                />
              </div>
            ) : (
              <input
                type="date"
                value={dueDate}
                onChange={(event) => setDueDate(event.target.value)}
                className="w-full rounded-lg border border-gray-300 bg-gray-50 px-3 py-2 text-sm"
              />
            )}
          </div>
        </div>

        <div className="mt-4 grid gap-4 md:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-medium text-gray-500">
              Invoice Status (Workflow)
            </label>
            <select
              value={status}
              onChange={(event) => setStatus(event.target.value)}
              className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm"
            >
              <option value="Draft">Draft</option>
              <option value="Sent">Sent</option>
              <option value="Approved">Approved</option>
              <option value="Cancelled">Cancelled</option>
            </select>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-gray-500">
              GST Tax Type (Intra / Inter State)
            </label>
            <select
              value={taxType}
              onChange={(event) =>
                setTaxType(event.target.value as "intra" | "inter")
              }
              className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm"
            >
              <option value="intra">Intra-State (CGST + SGST)</option>
              <option value="inter">Inter-State (IGST)</option>
            </select>
          </div>
        </div>

        {/* Party Details */}
        <div className="mt-6">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-gray-500">
            {partyLabel} Details
          </h3>

          <div className="mt-3 grid gap-4 md:grid-cols-2">
            <input
              type="text"
              placeholder={`${partyLabel} Name`}
              value={partyName}
              onChange={(event) => setPartyName(event.target.value)}
              className="rounded-lg border border-gray-300 px-3 py-2 text-sm md:col-span-2"
            />

            <textarea
              placeholder="Billing Address"
              value={partyAddress}
              onChange={(event) => setPartyAddress(event.target.value)}
              className="min-h-20 rounded-lg border border-gray-300 px-3 py-2 text-sm"
            />

            <textarea
              placeholder="Shipping Address (Optional)"
              value={shippingAddress}
              onChange={(event) => setShippingAddress(event.target.value)}
              className="min-h-20 rounded-lg border border-gray-300 px-3 py-2 text-sm"
            />

            <input
              type="text"
              placeholder="Phone"
              value={partyPhone}
              onChange={(event) => setPartyPhone(event.target.value)}
              className="rounded-lg border border-gray-300 px-3 py-2 text-sm"
            />

            <input
              type="email"
              placeholder="Email"
              value={partyEmail}
              onChange={(event) => setPartyEmail(event.target.value)}
              className="rounded-lg border border-gray-300 px-3 py-2 text-sm"
            />

            <input
              type="text"
              placeholder="GSTIN (Optional)"
              value={partyGstin}
              onChange={(event) => setPartyGstin(event.target.value)}
              className="rounded-lg border border-gray-300 px-3 py-2 text-sm"
            />

            <input
              type="text"
              placeholder="State / Region (e.g. Karnataka)"
              value={customerState}
              onChange={(event) => setCustomerState(event.target.value)}
              className="rounded-lg border border-gray-300 px-3 py-2 text-sm"
            />
          </div>
        </div>

        {/* Phase 3 Transport & E-Way Bill Details */}
        <div className="mt-6">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-gray-500">
            Transport & E-Way Bill Details (Optional)
          </h3>

          <div className="mt-3 grid gap-4 sm:grid-cols-2 md:grid-cols-3">
            <input
              type="text"
              placeholder="Transporter Name"
              value={transporterName}
              onChange={(e) => setTransporterName(e.target.value)}
              className="rounded-lg border border-gray-300 px-3 py-2 text-sm"
            />
            <input
              type="text"
              placeholder="Vehicle Number (e.g. KA01AB1234)"
              value={vehicleNumber}
              onChange={(e) => setVehicleNumber(e.target.value)}
              className="rounded-lg border border-gray-300 px-3 py-2 text-sm"
            />
            <input
              type="text"
              placeholder="LR Number"
              value={lrNumber}
              onChange={(e) => setLrNumber(e.target.value)}
              className="rounded-lg border border-gray-300 px-3 py-2 text-sm"
            />
            <input
              type="text"
              placeholder="E-Way Bill Number"
              value={ewayBillNumber}
              onChange={(e) => setEwayBillNumber(e.target.value)}
              className="rounded-lg border border-gray-300 px-3 py-2 text-sm"
            />
            <input
              type="date"
              placeholder="Transport Date"
              value={transportDate}
              onChange={(e) => setTransportDate(e.target.value)}
              className="rounded-lg border border-gray-300 px-3 py-2 text-sm"
            />
            <input
              type="text"
              placeholder="Destination / Delivery Location"
              value={destination}
              onChange={(e) => setDestination(e.target.value)}
              className="rounded-lg border border-gray-300 px-3 py-2 text-sm"
            />
          </div>
        </div>

        {/* Line Items */}
        <div className="mt-6">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-gray-500">
              Line Items
            </h3>

            <button
              type="button"
              onClick={addLineItem}
              className="inline-flex items-center gap-2 rounded-lg border border-gray-300 px-3 py-2 text-sm font-medium hover:bg-gray-50"
            >
              <Plus size={16} />
              Add Item
            </button>
          </div>

          <div className="mt-3 min-w-0 space-y-3">
            <div className="hidden px-1 text-xs font-medium uppercase tracking-wide text-gray-500 lg:grid lg:grid-cols-[minmax(0,1.2fr)_5rem_5rem_4.5rem_5.5rem_4.5rem_6.5rem_2.5rem] lg:gap-2 lg:px-4">
              <span>Product</span>
              <span>SKU</span>
              <span>HSN</span>
              <span className="text-right">Qty</span>
              <span className="text-right">Rate</span>
              <span className="text-right">Disc %</span>
              <span className="text-right">Amount</span>
              <span className="sr-only">Remove</span>
            </div>

            {lineItems.map((item, index) => {
              const matchedProduct = inventoryProducts.find((p) => p.id === item.productId);
              const availableStock = matchedProduct?.currentStock ?? item.availableStock;
              const isLowStock =
                type === "sales" &&
                availableStock !== undefined &&
                item.quantity > availableStock;

              return (
                <div
                  key={index}
                  className={`grid grid-cols-1 gap-3 rounded-lg border p-4 sm:grid-cols-2 lg:grid-cols-[minmax(0,1.2fr)_5rem_5rem_4.5rem_5.5rem_4.5rem_6.5rem_2.5rem] lg:items-center lg:gap-2 ${
                    isLowStock ? "border-red-300 bg-red-50/50" : "border-gray-200"
                  }`}
                >
                  <div className="min-w-0 sm:col-span-2 lg:col-span-1">
                    {type === "sales" || type === "purchase" ? (
                      <select
                        value={item.productId}
                        onChange={(event) =>
                          updateLineItem(index, "productId", event.target.value)
                        }
                        className="w-full min-w-0 truncate rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm"
                      >
                        <option value="">Select Product</option>
                        {item.productId &&
                          !inventoryProducts.some(
                            (product) => product.id === item.productId
                          ) && (
                            <option value={item.productId}>
                              {item.description || "Unknown product"}
                            </option>
                          )}
                        {inventoryProducts.map((product) => (
                          <option key={product.id} value={product.id}>
                            {product.productName}
                            {product.sku ? ` (${product.sku})` : ""} —{" "}
                            {product.currentStock} in stock
                          </option>
                        ))}
                      </select>
                    ) : (
                      <input
                        type="text"
                        placeholder="Description"
                        value={item.description}
                        onChange={(event) =>
                          updateLineItem(index, "description", event.target.value)
                        }
                        className="w-full min-w-0 rounded-lg border border-gray-300 px-3 py-2 text-sm"
                      />
                    )}
                  </div>

                  <div className="min-w-0">
                    <input
                      type="text"
                      placeholder="SKU"
                      value={item.sku || ""}
                      onChange={(event) =>
                        updateLineItem(index, "sku", event.target.value)
                      }
                      className="w-full min-w-0 rounded-lg border border-gray-300 px-2 py-2 text-xs text-gray-600"
                    />
                  </div>

                  <div className="min-w-0">
                    <input
                      type="text"
                      placeholder="HSN"
                      value={item.hsnCode || ""}
                      onChange={(event) =>
                        updateLineItem(index, "hsnCode", event.target.value)
                      }
                      className="w-full min-w-0 rounded-lg border border-gray-300 px-2 py-2 text-xs text-gray-600"
                    />
                  </div>

                  <div className="min-w-0">
                    <input
                      type="number"
                      min="0"
                      step="1"
                      placeholder="Qty"
                      value={item.quantity || ""}
                      onChange={(event) =>
                        updateLineItem(index, "quantity", event.target.value)
                      }
                      className="w-full min-w-0 rounded-lg border border-gray-300 px-2 py-2 text-right text-sm"
                    />
                  </div>

                  <div className="min-w-0">
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      placeholder="Rate"
                      value={item.rate || ""}
                      onChange={(event) =>
                        updateLineItem(index, "rate", event.target.value)
                      }
                      className="w-full min-w-0 rounded-lg border border-gray-300 px-2 py-2 text-right text-sm"
                    />
                  </div>

                  <div className="min-w-0">
                    <input
                      type="number"
                      min="0"
                      max="100"
                      step="0.1"
                      placeholder="0%"
                      value={item.discountPercent || ""}
                      onChange={(event) =>
                        updateLineItem(index, "discountPercent", event.target.value)
                      }
                      className="w-full min-w-0 rounded-lg border border-gray-300 px-2 py-2 text-right text-sm"
                    />
                  </div>

                  <div className="min-w-0">
                    <div className="flex min-w-0 items-center justify-end overflow-hidden rounded-lg border border-gray-200 bg-gray-50 px-2 py-2 text-sm font-medium">
                      <span className="truncate">{formatCurrency(item.amount)}</span>
                    </div>
                  </div>

                  <div className="flex items-end sm:col-span-2 lg:col-span-1 lg:items-center lg:justify-center">
                    <button
                      type="button"
                      onClick={() => removeLineItem(index)}
                      disabled={lineItems.length === 1}
                      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-red-600 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>

                  <div className="col-span-full flex flex-wrap items-center justify-between text-xs text-gray-500">
                    <div>
                      {item.sku ? `SKU: ${item.sku} ` : ""}
                      {item.hsnCode ? `| HSN: ${item.hsnCode} ` : ""}
                      {item.gstRate !== undefined ? `| GST: ${item.gstRate}% ` : ""}
                      {availableStock !== undefined ? `| Stock: ${availableStock}` : ""}
                    </div>
                    {isLowStock && (
                      <span className="font-semibold text-red-600">
                        Insufficient Inventory (Stock: {availableStock})
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Totals & Charges */}
        <div className="mt-6 grid gap-4 md:grid-cols-[1fr_340px]">
          <textarea
            placeholder="Notes / Bank Instructions"
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            className="min-h-32 rounded-lg border border-gray-300 px-3 py-2 text-sm"
          />

          <div className="rounded-xl border border-gray-200 bg-gray-50 p-4">
            <div className="flex items-center justify-between text-sm text-gray-600">
              <span>Subtotal</span>
              <span className="font-medium">{formatCurrency(previewTotals.subtotal)}</span>
            </div>

            <div className="mt-3 flex items-center justify-between gap-3 text-sm text-gray-600">
              <span>Invoice Discount (₹)</span>
              <input
                type="number"
                min="0"
                step="1"
                value={invoiceDiscount}
                onChange={(event) => setInvoiceDiscount(event.target.value)}
                className="w-28 rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-right font-medium text-gray-900"
              />
            </div>

            {previewTotals.discountAmount > 0 && (
              <div className="mt-2 flex items-center justify-between border-t border-gray-200 pt-2 text-sm text-gray-600">
                <span>Taxable Amount</span>
                <span className="font-medium">{formatCurrency(previewTotals.taxableAmount)}</span>
              </div>
            )}

            <div className="mt-3 flex items-center justify-between gap-3 text-sm text-gray-600">
              <span>Tax Rate (%)</span>
              <input
                type="number"
                min="0"
                step="0.01"
                value={taxRate}
                onChange={(event) => setTaxRate(event.target.value)}
                className="w-28 rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-right font-medium text-gray-900"
              />
            </div>

            {taxType === "intra" ? (
              <>
                <div className="mt-1.5 flex items-center justify-between text-xs text-gray-500">
                  <span>CGST ({previewTotals.cgstRate}%)</span>
                  <span>{formatCurrency(previewTotals.cgstAmount)}</span>
                </div>
                <div className="mt-1 flex items-center justify-between text-xs text-gray-500">
                  <span>SGST ({previewTotals.sgstRate}%)</span>
                  <span>{formatCurrency(previewTotals.sgstAmount)}</span>
                </div>
              </>
            ) : (
              <div className="mt-1.5 flex items-center justify-between text-xs text-gray-500">
                <span>IGST ({previewTotals.igstRate}%)</span>
                <span>{formatCurrency(previewTotals.igstAmount)}</span>
              </div>
            )}

            <div className="mt-3 border-t border-gray-200 pt-3 space-y-2 text-xs text-gray-600">
              <div className="flex items-center justify-between gap-2">
                <span>Freight Charges (₹)</span>
                <input
                  type="number"
                  min="0"
                  value={freightCharges}
                  onChange={(e) => setFreightCharges(e.target.value)}
                  className="w-24 rounded border border-gray-300 bg-white px-2 py-1 text-right"
                />
              </div>
              <div className="flex items-center justify-between gap-2">
                <span>Handling Charges (₹)</span>
                <input
                  type="number"
                  min="0"
                  value={handlingCharges}
                  onChange={(e) => setHandlingCharges(e.target.value)}
                  className="w-24 rounded border border-gray-300 bg-white px-2 py-1 text-right"
                />
              </div>
              <div className="flex items-center justify-between gap-2">
                <span>Other Charges (₹)</span>
                <input
                  type="number"
                  min="0"
                  value={otherCharges}
                  onChange={(e) => setOtherCharges(e.target.value)}
                  className="w-24 rounded border border-gray-300 bg-white px-2 py-1 text-right"
                />
              </div>
            </div>

            <div className="mt-4 flex items-center justify-between border-t border-gray-200 pt-3 text-base font-semibold text-gray-900">
              <span>Grand Total</span>
              <span>{formatCurrency(previewTotals.total)}</span>
            </div>

            {editingId && (
              <div className="mt-2 border-t border-gray-200 pt-2 text-xs text-gray-600 space-y-1">
                <div className="flex justify-between">
                  <span>Amount Paid:</span>
                  <span className="font-medium text-emerald-600">
                    {formatCurrency(previewTotals.amountPaid)}
                  </span>
                </div>
                <div className="flex justify-between font-semibold text-gray-900">
                  <span>Balance Due:</span>
                  <span className={previewTotals.balanceDue > 0 ? "text-red-600" : "text-emerald-600"}>
                    {formatCurrency(previewTotals.balanceDue)}
                  </span>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Action Buttons */}
        <div className="mt-5 flex flex-wrap gap-3">
          <button
            type="button"
            onClick={saveInvoice}
            className="rounded-lg bg-black px-4 py-2 text-sm font-medium text-white hover:bg-gray-800"
          >
            {editingId ? "Save Changes" : "Save Invoice"}
          </button>

          <button
            type="button"
            onClick={() => handleDownloadPdf(getFormInvoice())}
            className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700"
          >
            <FileDown size={16} />
            Download PDF
          </button>

          {editingId && (
            <button
              type="button"
              onClick={resetForm}
              className="rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium hover:bg-gray-50"
            >
              Cancel
            </button>
          )}
        </div>
      </div>

      {/* Saved Invoices Table & Controls */}
      <div className="mt-8 overflow-hidden rounded-xl border border-gray-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-gray-200 px-6 py-4">
          <h2 className="font-semibold">{listTitle}</h2>

          <div className="flex flex-wrap items-center gap-3">
            {/* Search */}
            <div className="flex items-center gap-2 rounded-lg border border-gray-300 px-3 py-1.5 text-sm">
              <Search size={14} className="text-gray-400" />
              <input
                type="text"
                placeholder={searchPlaceholder}
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="w-52 bg-transparent text-xs focus:outline-none"
              />
            </div>

            {/* Type Filter */}
            {!lockedType && (
              <select
                value={filterType}
                onChange={(e) => setFilterType(e.target.value as "all" | InvoiceType)}
                className="rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-xs"
              >
                <option value="all">All Types</option>
                <option value="sales">Sales</option>
                <option value="purchase">Purchase</option>
              </select>
            )}

            {/* Receivables Category / Status Filter */}
            <select
              value={filterReceivablesCategory}
              onChange={(e) => setFilterReceivablesCategory(e.target.value)}
              className="rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-xs"
            >
              <option value="all">{filterCategoryLabel}</option>
              <option value="outstanding">Outstanding</option>
              <option value="overdue">Overdue</option>
              <option value="due_this_week">Due This Week</option>
              <option value="due_this_month">Due This Month</option>
              <option value="Paid">Paid</option>
              <option value="Partially Paid">Partially Paid</option>
              <option value="Unpaid">Unpaid</option>
            </select>

            {/* Date Range Filter */}
            <select
              value={filterDateRange}
              onChange={(e) => setFilterDateRange(e.target.value)}
              className="rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-xs"
            >
              <option value="all">All Time</option>
              <option value="this_month">This Month</option>
              <option value="last_month">Last Month</option>
            </select>

            <span className="text-xs text-gray-500 font-medium">
              {filteredInvoices.length} total
            </span>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-gray-50 text-gray-500">
              <tr>
                <th className="px-6 py-3">Invoice</th>
                <th className="px-6 py-3">Type</th>
                <th className="px-6 py-3">{partyColumnLabel}</th>
                <th className="px-6 py-3">Date</th>
                <th className="px-6 py-3">Due Date</th>
                <th className="px-6 py-3">Total</th>
                <th className="px-6 py-3">Balance</th>
                <th className="px-6 py-3">Workflow</th>
                <th className="px-6 py-3">Payment Status</th>
                <th className="px-6 py-3 text-center">Actions</th>
              </tr>
            </thead>

            <tbody>
              {filteredInvoices.length === 0 ? (
                <tr>
                  <td colSpan={10} className="px-6 py-10 text-center text-gray-500">
                    No matching invoices found.
                  </td>
                </tr>
              ) : (
                filteredInvoices.map((invoice) => {
                  const payStatus = invoice.paymentStatus || "Unpaid";
                  const balance = invoice.balanceDue ?? Math.max(0, invoice.total - (invoice.amountPaid || 0));
                  const isCancelled = invoice.status === "Cancelled";

                  return (
                    <tr key={invoice.id} className="border-t border-gray-100">
                      <td className="px-6 py-4 font-medium text-gray-900">
                        {invoice.invoiceNumber}
                      </td>

                      <td className="px-6 py-4">
                        <span
                          className={`whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium ${
                            invoice.type === "sales"
                              ? "bg-emerald-100 text-emerald-700"
                              : "bg-blue-100 text-blue-700"
                          }`}
                        >
                          {invoice.type === "sales" ? "Sales" : "Purchase"}
                        </span>
                      </td>

                      <td className="px-6 py-4">{invoice.partyName || "—"}</td>

                      <td className="whitespace-nowrap px-6 py-4 text-xs text-gray-600">
                        {formatDate(invoice.invoiceDate)}
                      </td>

                      <td className="whitespace-nowrap px-6 py-4 text-xs text-gray-600">
                        {formatDate(invoice.dueDate)}
                      </td>

                      <td className="px-6 py-4 font-medium text-gray-900">
                        {formatCurrency(invoice.total)}
                      </td>

                      <td className="px-6 py-4 font-semibold">
                        <span className={balance > 0 ? "text-red-600" : "text-emerald-600"}>
                          {formatCurrency(balance)}
                        </span>
                      </td>

                      <td className="px-6 py-4">
                        <span
                          className={`whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium ${
                            isCancelled
                              ? "bg-red-100 text-red-700"
                              : invoice.status === "Approved"
                              ? "bg-green-100 text-green-700"
                              : "bg-gray-100 text-gray-700"
                          }`}
                        >
                          {invoice.status}
                        </span>
                      </td>

                      <td className="px-6 py-4">
                        <span
                          className={`whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                            payStatus === "Paid"
                              ? "bg-emerald-100 text-emerald-800"
                              : payStatus === "Partially Paid"
                              ? "bg-amber-100 text-amber-800"
                              : payStatus === "Overdue"
                              ? "bg-red-100 text-red-800"
                              : "bg-gray-100 text-gray-700"
                          }`}
                        >
                          {payStatus}
                        </span>
                      </td>

                      <td className="px-6 py-4">
                        {/* Status-Aware Action Controls */}
                        <div className="flex items-center justify-center gap-2">
                          {/* Record Payment Button */}
                          {!isCancelled && payStatus !== "Paid" && (
                            <button
                              type="button"
                              onClick={() => openPaymentModal(invoice)}
                              className="inline-flex items-center gap-1 text-xs font-bold text-emerald-600 hover:text-emerald-800"
                              title="Record Payment"
                            >
                              <CreditCard size={14} /> Pay
                            </button>
                          )}

                          {/* Email Invoice Button */}
                          {!isCancelled && (
                            <button
                              type="button"
                              onClick={() => handleEmailInvoice(invoice)}
                              className="rounded p-1 text-blue-600 hover:bg-blue-50"
                              title="Email Invoice"
                            >
                              <Mail size={15} />
                            </button>
                          )}

                          {/* WhatsApp Invoice Button */}
                          {!isCancelled && (
                            <button
                              type="button"
                              onClick={() => handleWhatsAppInvoice(invoice)}
                              className="rounded p-1 text-emerald-600 hover:bg-emerald-50"
                              title="WhatsApp Invoice"
                            >
                              <MessageSquare size={15} />
                            </button>
                          )}

                          {/* PDF Download Button */}
                          <button
                            type="button"
                            onClick={() => handleDownloadPdf(invoice)}
                            className="rounded p-1 text-indigo-600 hover:bg-indigo-50"
                            title="Download PDF"
                          >
                            <FileDown size={15} />
                          </button>

                          {/* Activity History Log */}
                          <button
                            type="button"
                            onClick={() => setActiveActivityInvoice(invoice)}
                            className="rounded p-1 text-gray-600 hover:bg-gray-100"
                            title="View Activity Log"
                          >
                            <Activity size={15} />
                          </button>

                          {/* Workflow Approve (Draft -> Approved) */}
                          {invoice.status === "Draft" && (
                            <button
                              type="button"
                              onClick={() => updateInvoiceStatus(invoice, "Approved")}
                              className="inline-flex items-center gap-0.5 text-xs font-semibold text-green-700 hover:text-green-900"
                              title="Approve Invoice"
                            >
                              <CheckCircle size={14} /> Approve
                            </button>
                          )}

                          {/* Edit (Not allowed if Cancelled) */}
                          {!isCancelled && (
                            <button
                              type="button"
                              onClick={() => startEditing(invoice)}
                              className="text-xs font-medium text-blue-600 hover:text-blue-800"
                            >
                              Edit
                            </button>
                          )}

                          {/* Delete */}
                          <button
                            type="button"
                            onClick={() => deleteInvoice(invoice.id)}
                            className="text-xs font-medium text-red-600 hover:text-red-800"
                          >
                            Delete
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Payment Recording Modal */}
      {activePaymentInvoice && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between border-b border-gray-100 pb-4">
              <div>
                <h3 className="text-lg font-bold">Record Payment</h3>
                <p className="text-xs text-gray-500">
                  Invoice #{activePaymentInvoice.invoiceNumber} — {activePaymentInvoice.partyName}
                </p>
              </div>
              <button
                onClick={() => setActivePaymentInvoice(null)}
                className="rounded-lg p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-600"
              >
                <X size={18} />
              </button>
            </div>

            <div className="mt-4 grid grid-cols-3 gap-3 text-center rounded-xl bg-gray-50 p-3 text-xs">
              <div>
                <span className="text-gray-500">Total</span>
                <div className="font-semibold text-gray-900">
                  {formatCurrency(activePaymentInvoice.total)}
                </div>
              </div>
              <div>
                <span className="text-gray-500">Paid So Far</span>
                <div className="font-semibold text-emerald-600">
                  {formatCurrency(activePaymentInvoice.amountPaid || 0)}
                </div>
              </div>
              <div>
                <span className="text-gray-500">Balance Due</span>
                <div className="font-bold text-red-600">
                  {formatCurrency(
                    activePaymentInvoice.balanceDue ?? activePaymentInvoice.total
                  )}
                </div>
              </div>
            </div>

            <div className="mt-5 space-y-4">
              <div>
                <label className="mb-1 block text-xs font-medium text-gray-700">
                  Payment Amount (₹)
                </label>
                <input
                  type="number"
                  min="0.01"
                  step="0.01"
                  value={paymentInputAmount}
                  onChange={(e) => setPaymentInputAmount(e.target.value)}
                  placeholder="Enter amount"
                  className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm font-semibold"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-gray-700">
                    Payment Date
                  </label>
                  <input
                    type="date"
                    value={paymentInputDate}
                    onChange={(e) => setPaymentInputDate(e.target.value)}
                    className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-gray-700">
                    Payment Method
                  </label>
                  <select
                    value={paymentInputMethod}
                    onChange={(e) =>
                      setPaymentInputMethod(e.target.value as PaymentMethod)
                    }
                    className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm"
                  >
                    <option value="Bank Transfer">Bank Transfer</option>
                    <option value="UPI">UPI</option>
                    <option value="Cash">Cash</option>
                    <option value="Cheque">Cheque</option>
                    <option value="Other">Other</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-gray-700">
                  Notes / Reference No
                </label>
                <input
                  type="text"
                  placeholder="Transaction Ref, UTR, Cheque No..."
                  value={paymentInputNotes}
                  onChange={(e) => setPaymentInputNotes(e.target.value)}
                  className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
                />
              </div>
            </div>

            {/* Payment History Trace */}
            {invoicePaymentsHistory.length > 0 && (
              <div className="mt-5 border-t border-gray-100 pt-4">
                <h4 className="flex items-center gap-1 text-xs font-bold uppercase tracking-wider text-gray-500 mb-2">
                  <History size={14} /> Traceable Payment History ({invoicePaymentsHistory.length})
                </h4>
                <div className="max-h-32 overflow-y-auto space-y-1.5 text-xs">
                  {invoicePaymentsHistory.map((p) => (
                    <div
                      key={p.id}
                      className="flex items-center justify-between rounded-lg bg-gray-50 px-3 py-1.5"
                    >
                      <div>
                        <span className="font-semibold text-gray-900">
                          {formatCurrency(p.amount)}
                        </span>{" "}
                        via {p.paymentMethod}
                        {p.notes ? ` (${p.notes})` : ""}
                      </div>
                      <span className="text-gray-400">{formatDate(p.paymentDate)}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="mt-6 flex justify-end gap-3 border-t border-gray-100 pt-4">
              <button
                type="button"
                onClick={() => setActivePaymentInvoice(null)}
                className="rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium hover:bg-gray-50"
              >
                Cancel
              </button>

              <button
                type="button"
                onClick={handleSavePayment}
                className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700"
              >
                Confirm Payment
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Invoice Activity / Audit History Drawer */}
      {activeActivityInvoice && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between border-b border-gray-100 pb-4">
              <div>
                <h3 className="text-lg font-bold">Activity Audit History</h3>
                <p className="text-xs text-gray-500">
                  Invoice #{activeActivityInvoice.invoiceNumber} — {activeActivityInvoice.partyName}
                </p>
              </div>
              <button
                onClick={() => setActiveActivityInvoice(null)}
                className="rounded-lg p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-600"
              >
                <X size={18} />
              </button>
            </div>

            <div className="mt-4 max-h-80 overflow-y-auto space-y-3">
              {(!activeActivityInvoice.activities || activeActivityInvoice.activities.length === 0) ? (
                <p className="py-6 text-center text-xs text-gray-500">
                  No activity logged for this invoice yet.
                </p>
              ) : (
                activeActivityInvoice.activities.map((act) => (
                  <div key={act.id} className="rounded-lg border border-gray-100 bg-gray-50/70 p-3 text-xs">
                    <div className="flex items-center justify-between font-semibold text-gray-900">
                      <span>{act.action}</span>
                      <span className="flex items-center gap-1 font-normal text-gray-400">
                        <Clock size={12} /> {new Date(act.timestamp).toLocaleString("en-IN")}
                      </span>
                    </div>
                    {act.details && <p className="mt-1 text-gray-600">{act.details}</p>}
                    {act.performedBy && (
                      <span className="mt-1 block text-[10px] text-gray-400">
                        By: {act.performedBy}
                      </span>
                    )}
                  </div>
                ))
              )}
            </div>

            <div className="mt-6 flex justify-end border-t border-gray-100 pt-4">
              <button
                onClick={() => setActiveActivityInvoice(null)}
                className="rounded-lg bg-gray-900 px-4 py-2 text-sm font-medium text-white hover:bg-gray-800"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
