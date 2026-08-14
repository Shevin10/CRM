"use client";

import { useEffect, useMemo, useState } from "react";
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  serverTimestamp,
  updateDoc,
} from "firebase/firestore";
import { Download, FileText, Mail, MessageSquare, X } from "lucide-react";

import { db } from "@/lib/firebase";
import {
  exportToGoogleSheets,
  importFromGoogleSheets,
} from "@/lib/googleSheets";
import { downloadInvoicePdf } from "@/lib/invoicePdf";
import {
  formatCurrency,
  formatDate,
  generateInvoiceEmailLink,
  generateInvoiceWhatsAppLink,
  type Invoice,
} from "@/lib/invoices";

type Customer = {
  id: string;
  name: string;
  phone: string;
  email: string;
  city: string;
  source: string;
  totalOrders: number;
  totalSpent: number;
  status: string;
  notes: string;
  gstin?: string;
  paymentTerms?: string;
};

export default function CustomersPage() {
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [invoices, setInvoices] = useState<Invoice[]>([]);

  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [city, setCity] = useState("");
  const [source, setSource] = useState("");
  const [totalOrders, setTotalOrders] = useState("");
  const [totalSpent, setTotalSpent] = useState("");
  const [status, setStatus] = useState("Active");
  const [notes, setNotes] = useState("");

  const [editingId, setEditingId] = useState<string | null>(null);

  // Selected customer for Receivables & History Modal
  const [activeHistoryCustomer, setActiveHistoryCustomer] = useState<Customer | null>(null);

  // READ CUSTOMERS
  useEffect(() => {
    const unsubscribe = onSnapshot(
      collection(db, "customers"),
      (snapshot) => {
        const customerList = snapshot.docs.map((document) => ({
          id: document.id,
          ...document.data(),
        })) as Customer[];

        setCustomers(customerList);
      },
      (error) => {
        console.error("Error loading customers:", error);
      }
    );

    return () => unsubscribe();
  }, []);

  // READ INVOICES FOR RECEIVABLES & HISTORY
  useEffect(() => {
    const unsubscribe = onSnapshot(
      collection(db, "invoices"),
      (snapshot) => {
        const list = snapshot.docs.map((document) => {
          const data = document.data();
          const total = Number(data.total ?? 0);
          const paid = Number(data.amountPaid ?? 0);
          const balance = Math.max(0, Math.round((total - paid) * 100) / 100);

          return {
            id: document.id,
            invoiceNumber: String(data.invoiceNumber ?? ""),
            type: data.type === "purchase" ? "purchase" : "sales",
            invoiceDate: String(data.invoiceDate ?? ""),
            dueDate: String(data.dueDate ?? ""),
            paymentTerms: String(data.paymentTerms ?? ""),
            customerId: String(data.customerId ?? ""),
            salesOrderId: String(data.salesOrderId ?? ""),
            partyName: String(data.partyName ?? ""),
            partyAddress: String(data.partyAddress ?? ""),
            shippingAddress: String(data.shippingAddress ?? ""),
            partyPhone: String(data.partyPhone ?? ""),
            partyEmail: String(data.partyEmail ?? ""),
            partyGstin: String(data.partyGstin ?? ""),
            lineItems: Array.isArray(data.lineItems) ? data.lineItems : [],
            subtotal: Number(data.subtotal ?? 0),
            discountAmount: Number(data.discountAmount ?? 0),
            taxRate: Number(data.taxRate ?? 0),
            taxAmount: Number(data.taxAmount ?? 0),
            total,
            amountPaid: paid,
            balanceDue: balance,
            paymentStatus: data.paymentStatus || "Unpaid",
            notes: String(data.notes ?? ""),
            status: String(data.status ?? "Draft"),
          } as Invoice;
        });

        setInvoices(list);
      },
      (error) => console.error("Error loading invoices for customer history:", error)
    );

    return () => unsubscribe();
  }, []);

  function resetForm() {
    setName("");
    setPhone("");
    setEmail("");
    setCity("");
    setSource("");
    setTotalOrders("");
    setTotalSpent("");
    setStatus("Active");
    setNotes("");
    setEditingId(null);
  }

  // CREATE
  async function addCustomer() {
    if (!name.trim()) {
      alert("Customer name is required.");
      return;
    }

    try {
      await addDoc(collection(db, "customers"), {
        name: name.trim(),
        phone: phone.trim(),
        email: email.trim(),
        city: city.trim(),
        source: source.trim(),
        totalOrders: Number(totalOrders) || 0,
        totalSpent: Number(totalSpent) || 0,
        status,
        notes: notes.trim(),
        createdAt: serverTimestamp(),
      });

      resetForm();
    } catch (error) {
      console.error("Error adding customer:", error);
      alert("Could not add customer.");
    }
  }

  // LOAD CUSTOMER INTO FORM
  function startEditing(customer: Customer) {
    setEditingId(customer.id);

    setName(customer.name);
    setPhone(customer.phone);
    setEmail(customer.email);
    setCity(customer.city);
    setSource(customer.source);
    setTotalOrders(String(customer.totalOrders));
    setTotalSpent(String(customer.totalSpent));
    setStatus(customer.status);
    setNotes(customer.notes);

    window.scrollTo({
      top: 0,
      behavior: "smooth",
    });
  }

  // UPDATE
  async function updateCustomer() {
    if (!editingId) return;

    if (!name.trim()) {
      alert("Customer name is required.");
      return;
    }

    try {
      await updateDoc(doc(db, "customers", editingId), {
        name: name.trim(),
        phone: phone.trim(),
        email: email.trim(),
        city: city.trim(),
        source: source.trim(),
        totalOrders: Number(totalOrders) || 0,
        totalSpent: Number(totalSpent) || 0,
        status,
        notes: notes.trim(),
        updatedAt: serverTimestamp(),
      });

      resetForm();
    } catch (error) {
      console.error("Error updating customer:", error);
      alert("Could not update customer.");
    }
  }

  // DELETE
  async function deleteCustomer(id: string) {
    const confirmed = window.confirm(
      "Are you sure you want to delete this customer?"
    );

    if (!confirmed) return;

    try {
      await deleteDoc(doc(db, "customers", id));

      if (editingId === id) {
        resetForm();
      }
    } catch (error) {
      console.error("Error deleting customer:", error);
      alert("Could not delete customer.");
    }
  }

  async function handleExport() {
    try {
      await exportToGoogleSheets("Customers", customers);
      alert("Customers exported to Google Sheets!");
    } catch (error) {
      console.error("Export failed:", error);
      alert("Could not export customers.");
    }
  }

  async function handleImport() {
    const confirmed = window.confirm(
      "Import changes from Google Sheets into Firebase?"
    );

    if (!confirmed) return;

    try {
      const rows = await importFromGoogleSheets("Customers");
      let updated = 0;

      for (const row of rows) {
        if (!row.id) continue;
        const customerRef = doc(db, "customers", row.id);

        await updateDoc(customerRef, {
          name: String(row.name ?? ""),
          phone: String(row.phone ?? ""),
          email: String(row.email ?? ""),
          city: String(row.city ?? ""),
          source: String(row.source ?? ""),
          totalOrders: Number(row.totalOrders ?? 0),
          totalSpent: Number(row.totalSpent ?? 0),
          status: String(row.status ?? "Active"),
          notes: String(row.notes ?? ""),
          updatedAt: serverTimestamp(),
        });

        updated++;
      }

      alert(`${updated} customers imported from Google Sheets!`);
    } catch (error) {
      console.error("Import failed:", error);
      alert("Could not import customers.");
    }
  }

  // Customer Receivables Calculations
  const activeCustomerInvoices = useMemo(() => {
    if (!activeHistoryCustomer) return [];
    const custNameNorm = activeHistoryCustomer.name.trim().toLowerCase();
    const custId = activeHistoryCustomer.id;

    return invoices.filter(
      (inv) =>
        inv.type === "sales" &&
        inv.status !== "Cancelled" &&
        (inv.customerId === custId ||
          inv.partyName.trim().toLowerCase() === custNameNorm)
    );
  }, [activeHistoryCustomer, invoices]);

  const activeCustomerMetrics = useMemo(() => {
    const todayStr = new Date().toISOString().slice(0, 10);
    let totalInvoiced = 0;
    let totalPaid = 0;
    let outstanding = 0;
    let overdueAmount = 0;

    activeCustomerInvoices.forEach((inv) => {
      totalInvoiced += inv.total;
      const paid = Number(inv.amountPaid ?? 0);
      totalPaid += paid;

      const bal = inv.balanceDue ?? Math.max(0, inv.total - paid);
      if (bal > 0) {
        outstanding += bal;
        if (inv.dueDate && inv.dueDate < todayStr) {
          overdueAmount += bal;
        }
      }
    });

    return { totalInvoiced, totalPaid, outstanding, overdueAmount };
  }, [activeCustomerInvoices]);

  function handleEmailInvoice(inv: Invoice) {
    const custEmail = activeHistoryCustomer?.email || inv.partyEmail;
    const { url, error } = generateInvoiceEmailLink(inv, custEmail);
    if (error) {
      alert(error);
      return;
    }
    window.location.href = url;
  }

  function handleWhatsAppInvoice(inv: Invoice) {
    const custPhone = activeHistoryCustomer?.phone || inv.partyPhone;
    const { url, error } = generateInvoiceWhatsAppLink(inv, custPhone);
    if (error) {
      alert(error);
      return;
    }
    window.open(url, "_blank", "noopener,noreferrer");
  }

  return (
    <div>
      {/* HEADER */}
      <div className="flex items-start justify-between">
        <div>
          <h1 className="text-2xl font-bold">Customers</h1>
          <p className="mt-1 text-gray-500">
            Manage customer master records and track customer receivables history.
          </p>
        </div>

        <div className="flex gap-3">
          <button
            onClick={handleImport}
            className="rounded-xl border border-indigo-600 bg-white px-4 py-2 text-sm font-medium text-indigo-600 transition hover:bg-indigo-50"
          >
            Import Changes
          </button>

          <button
            onClick={handleExport}
            className="rounded-xl bg-emerald-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-emerald-700"
          >
            Export to Google Sheets
          </button>
        </div>
      </div>

      {/* FORM */}
      <div className="mt-8 max-w-4xl rounded-xl border border-gray-200 bg-white p-6">
        <h2 className="text-lg font-semibold">
          {editingId ? "Edit Customer" : "Add Customer"}
        </h2>

        <div className="mt-5 grid gap-4 md:grid-cols-2">
          <input
            type="text"
            placeholder="Customer Name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="rounded-lg border border-gray-300 px-3 py-2"
          />

          <input
            type="text"
            placeholder="Phone"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            className="rounded-lg border border-gray-300 px-3 py-2"
          />

          <input
            type="email"
            placeholder="Email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="rounded-lg border border-gray-300 px-3 py-2"
          />

          <input
            type="text"
            placeholder="City"
            value={city}
            onChange={(e) => setCity(e.target.value)}
            className="rounded-lg border border-gray-300 px-3 py-2"
          />

          <select
            value={source}
            onChange={(e) => setSource(e.target.value)}
            className="rounded-lg border border-gray-300 bg-white px-3 py-2"
          >
            <option value="">Customer Source</option>
            <option value="Website">Website</option>
            <option value="Instagram">Instagram</option>
            <option value="Retail Store">Retail Store</option>
            <option value="Event">Event</option>
            <option value="Referral">Referral</option>
            <option value="Sampling">Sampling</option>
            <option value="Other">Other</option>
          </select>

          <select
            value={status}
            onChange={(e) => setStatus(e.target.value)}
            className="rounded-lg border border-gray-300 bg-white px-3 py-2"
          >
            <option value="Active">Active</option>
            <option value="New">New</option>
            <option value="Repeat Customer">Repeat Customer</option>
            <option value="Inactive">Inactive</option>
          </select>

          <input
            type="number"
            min="0"
            placeholder="Total Orders"
            value={totalOrders}
            onChange={(e) => setTotalOrders(e.target.value)}
            className="rounded-lg border border-gray-300 px-3 py-2"
          />

          <input
            type="number"
            min="0"
            placeholder="Total Spent"
            value={totalSpent}
            onChange={(e) => setTotalSpent(e.target.value)}
            className="rounded-lg border border-gray-300 px-3 py-2"
          />

          <textarea
            placeholder="Notes"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            className="min-h-24 rounded-lg border border-gray-300 px-3 py-2 md:col-span-2"
          />
        </div>

        <div className="mt-5 flex gap-3">
          <button
            onClick={editingId ? updateCustomer : addCustomer}
            className="rounded-lg bg-black px-4 py-2 text-sm font-medium text-white hover:bg-gray-800"
          >
            {editingId ? "Save Changes" : "Add Customer"}
          </button>

          {editingId && (
            <button
              onClick={resetForm}
              className="rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium hover:bg-gray-50"
            >
              Cancel
            </button>
          )}
        </div>
      </div>

      {/* TABLE */}
      <div className="mt-8 overflow-hidden rounded-xl border border-gray-200 bg-white">
        <div className="flex items-center justify-between border-b border-gray-200 px-6 py-4">
          <h2 className="font-semibold">Customers Master Database</h2>
          <span className="text-sm text-gray-500">{customers.length} total</span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-gray-50 text-gray-500">
              <tr>
                <th className="px-6 py-3">Customer</th>
                <th className="px-6 py-3">Contact</th>
                <th className="px-6 py-3">City</th>
                <th className="px-6 py-3">Source</th>
                <th className="px-6 py-3">Orders</th>
                <th className="px-6 py-3">Spent</th>
                <th className="px-6 py-3">Status</th>
                <th className="px-6 py-3">Actions</th>
              </tr>
            </thead>

            <tbody>
              {customers.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-6 py-10 text-center text-gray-500">
                    No customers added yet.
                  </td>
                </tr>
              ) : (
                customers.map((customer) => (
                  <tr key={customer.id} className="border-t border-gray-100">
                    <td className="px-6 py-4">
                      <div className="font-medium text-gray-900">{customer.name}</div>
                      {customer.notes && (
                        <div className="mt-1 max-w-48 truncate text-xs text-gray-500">
                          {customer.notes}
                        </div>
                      )}
                    </td>

                    <td className="px-6 py-4">
                      <div>{customer.phone || "—"}</div>
                      {customer.email && (
                        <div className="text-xs text-gray-500">{customer.email}</div>
                      )}
                    </td>

                    <td className="px-6 py-4">{customer.city || "—"}</td>

                    <td className="px-6 py-4">{customer.source || "—"}</td>

                    <td className="px-6 py-4">{customer.totalOrders || 0}</td>

                    <td className="whitespace-nowrap px-6 py-4 font-medium">
                      ₹{Number(customer.totalSpent || 0).toLocaleString("en-IN")}
                    </td>

                    <td className="px-6 py-4">
                      <span className="whitespace-nowrap rounded-full bg-gray-100 px-2.5 py-1 text-xs font-medium">
                        {customer.status}
                      </span>
                    </td>

                    <td className="px-6 py-4">
                      <div className="flex items-center gap-3">
                        <button
                          onClick={() => setActiveHistoryCustomer(customer)}
                          className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-600 hover:text-emerald-800"
                        >
                          <FileText size={14} /> History
                        </button>

                        <button
                          onClick={() => startEditing(customer)}
                          className="text-xs font-medium text-blue-600 hover:text-blue-800"
                        >
                          Edit
                        </button>

                        <button
                          onClick={() => deleteCustomer(customer.id)}
                          className="text-xs font-medium text-red-600 hover:text-red-800"
                        >
                          Delete
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Customer Receivables & History Modal */}
      {activeHistoryCustomer && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="max-h-[90vh] w-full max-w-4xl overflow-y-auto rounded-2xl bg-white p-6 shadow-2xl">
            <div className="flex items-center justify-between border-b border-gray-100 pb-4">
              <div>
                <h3 className="text-xl font-bold text-gray-900">
                  {activeHistoryCustomer.name}
                </h3>
                <p className="mt-0.5 text-xs text-gray-500">
                  Customer Receivables Summary & Sales Invoice History
                </p>
              </div>

              <button
                onClick={() => setActiveHistoryCustomer(null)}
                className="rounded-lg p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-600"
              >
                <X size={20} />
              </button>
            </div>

            {/* Receivables Summary Cards */}
            <div className="mt-5 grid grid-cols-2 gap-4 sm:grid-cols-4">
              <div className="rounded-xl border border-gray-200 bg-gray-50 p-4">
                <span className="text-xs font-semibold uppercase tracking-wider text-gray-500">
                  Total Invoiced
                </span>
                <div className="mt-1 text-xl font-bold text-gray-900">
                  {formatCurrency(activeCustomerMetrics.totalInvoiced)}
                </div>
              </div>

              <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-4">
                <span className="text-xs font-semibold uppercase tracking-wider text-emerald-700">
                  Total Paid
                </span>
                <div className="mt-1 text-xl font-bold text-emerald-700">
                  {formatCurrency(activeCustomerMetrics.totalPaid)}
                </div>
              </div>

              <div className="rounded-xl border border-amber-200 bg-amber-50/50 p-4">
                <span className="text-xs font-semibold uppercase tracking-wider text-amber-700">
                  Outstanding
                </span>
                <div className="mt-1 text-xl font-bold text-amber-700">
                  {formatCurrency(activeCustomerMetrics.outstanding)}
                </div>
              </div>

              <div className="rounded-xl border border-red-200 bg-red-50/50 p-4">
                <span className="text-xs font-semibold uppercase tracking-wider text-red-600">
                  Overdue Amount
                </span>
                <div className="mt-1 text-xl font-bold text-red-600">
                  {formatCurrency(activeCustomerMetrics.overdueAmount)}
                </div>
              </div>
            </div>

            {/* Customer Invoice History Table */}
            <div className="mt-6 overflow-hidden rounded-xl border border-gray-200 bg-white">
              <div className="border-b border-gray-100 bg-gray-50 px-4 py-3 text-xs font-bold uppercase tracking-wider text-gray-600">
                Invoice History ({activeCustomerInvoices.length})
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="bg-gray-50 text-xs font-semibold text-gray-500">
                    <tr>
                      <th className="px-4 py-3">Invoice No</th>
                      <th className="px-4 py-3">Date</th>
                      <th className="px-4 py-3">Due Date</th>
                      <th className="px-4 py-3 text-right">Amount</th>
                      <th className="px-4 py-3 text-right">Paid</th>
                      <th className="px-4 py-3 text-right">Balance</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3 text-center">Actions</th>
                    </tr>
                  </thead>

                  <tbody>
                    {activeCustomerInvoices.length === 0 ? (
                      <tr>
                        <td colSpan={8} className="px-4 py-8 text-center text-gray-500">
                          No invoices recorded for this customer yet.
                        </td>
                      </tr>
                    ) : (
                      activeCustomerInvoices.map((inv) => {
                        const bal = inv.balanceDue ?? inv.total;
                        const payStatus = inv.paymentStatus || "Unpaid";

                        return (
                          <tr key={inv.id} className="border-t border-gray-100">
                            <td className="px-4 py-3 font-semibold text-indigo-600">
                              {inv.invoiceNumber}
                            </td>
                            <td className="whitespace-nowrap px-4 py-3 text-xs text-gray-600">
                              {formatDate(inv.invoiceDate)}
                            </td>
                            <td className="whitespace-nowrap px-4 py-3 text-xs text-gray-600">
                              {formatDate(inv.dueDate)}
                            </td>
                            <td className="px-4 py-3 text-right font-medium">
                              {formatCurrency(inv.total)}
                            </td>
                            <td className="px-4 py-3 text-right text-emerald-600 font-medium">
                              {formatCurrency(inv.amountPaid || 0)}
                            </td>
                            <td className="px-4 py-3 text-right font-bold text-gray-900">
                              <span className={bal > 0 ? "text-red-600" : "text-emerald-600"}>
                                {formatCurrency(bal)}
                              </span>
                            </td>
                            <td className="px-4 py-3">
                              <span
                                className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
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
                            <td className="px-4 py-3 text-center">
                              <div className="flex items-center justify-center gap-2">
                                <button
                                  onClick={() => downloadInvoicePdf(inv)}
                                  className="rounded p-1 text-indigo-600 hover:bg-indigo-50"
                                  title="Download PDF"
                                >
                                  <Download size={15} />
                                </button>
                                <button
                                  onClick={() => handleEmailInvoice(inv)}
                                  className="rounded p-1 text-blue-600 hover:bg-blue-50"
                                  title="Email Invoice"
                                >
                                  <Mail size={15} />
                                </button>
                                <button
                                  onClick={() => handleWhatsAppInvoice(inv)}
                                  className="rounded p-1 text-emerald-600 hover:bg-emerald-50"
                                  title="WhatsApp Invoice"
                                >
                                  <MessageSquare size={15} />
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

            <div className="mt-6 flex justify-end">
              <button
                onClick={() => setActiveHistoryCustomer(null)}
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