"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Download, Search } from "lucide-react";

import { formatCurrency, formatDate } from "@/lib/invoices";
import { fetchAllPayments, type PaymentRecord } from "@/lib/payments";

export default function PaymentsReceivedPage() {
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState("");
  const [methodFilter, setMethodFilter] = useState("all");

  useEffect(() => {
    async function loadPayments() {
      try {
        const data = await fetchAllPayments();
        setPayments(data);
      } catch (error) {
        console.error("Error loading payments:", error);
      } finally {
        setLoading(false);
      }
    }
    loadPayments();
  }, []);

  const filteredPayments = payments.filter((p) => {
    const matchesMethod =
      methodFilter === "all" || p.paymentMethod === methodFilter;
    const term = searchTerm.toLowerCase().trim();
    const matchesSearch =
      !term ||
      p.invoiceNumber.toLowerCase().includes(term) ||
      p.partyName.toLowerCase().includes(term) ||
      p.notes.toLowerCase().includes(term);

    return matchesMethod && matchesSearch;
  });

  const totalCollected = filteredPayments.reduce(
    (sum, p) => sum + (Number(p.amount) || 0),
    0
  );

  function exportPaymentsCsv() {
    if (filteredPayments.length === 0) {
      alert("No payments available to export.");
      return;
    }

    const headers = [
      "Invoice Number",
      "Customer / Party",
      "Payment Date",
      "Amount Paid (INR)",
      "Payment Method",
      "Notes",
    ];

    const rows = filteredPayments.map((p) => [
      `"${p.invoiceNumber.replace(/"/g, '""')}"`,
      `"${p.partyName.replace(/"/g, '""')}"`,
      `"${p.paymentDate}"`,
      p.amount.toFixed(2),
      `"${p.paymentMethod}"`,
      `"${(p.notes || "").replace(/"/g, '""')}"`,
    ]);

    const csvContent =
      "data:text/csv;charset=utf-8," +
      [headers.join(","), ...rows.map((e) => e.join(","))].join("\n");

    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", `SIRIK_Payments_Received_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  }

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold">Payments Received</h1>
          <p className="mt-1 text-gray-500">
            Track customer payments recorded against sales invoices.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <button
            onClick={exportPaymentsCsv}
            className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700"
          >
            <Download size={16} />
            Export Payments CSV
          </button>
          <Link
            href="/sales/invoices"
            className="rounded-lg bg-black px-4 py-2 text-sm font-medium text-white hover:bg-gray-800"
          >
            Manage Invoices
          </Link>
        </div>
      </div>

      {/* KPI Card */}
      <div className="mt-6 max-w-sm rounded-xl border border-gray-200 bg-white p-5">
        <span className="text-xs font-semibold uppercase tracking-wider text-gray-500">
          Total Payments Collected
        </span>
        <div className="mt-2 text-2xl font-bold text-emerald-600">
          {formatCurrency(totalCollected)}
        </div>
        <span className="mt-1 text-xs text-gray-400">
          {filteredPayments.length} transactions recorded
        </span>
      </div>

      {/* Search and Filters */}
      <div className="mt-6 flex flex-wrap items-center justify-between gap-4 rounded-xl border border-gray-200 bg-white p-4">
        <div className="flex min-w-[260px] flex-1 items-center gap-2 rounded-lg border border-gray-300 px-3 py-2">
          <Search size={16} className="text-gray-400" />
          <input
            type="text"
            placeholder="Search by invoice, customer, notes..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full bg-transparent text-sm focus:outline-none"
          />
        </div>

        <div className="flex items-center gap-3">
          <select
            value={methodFilter}
            onChange={(e) => setMethodFilter(e.target.value)}
            className="rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm"
          >
            <option value="all">All Payment Methods</option>
            <option value="Cash">Cash</option>
            <option value="Bank Transfer">Bank Transfer</option>
            <option value="UPI">UPI</option>
            <option value="Cheque">Cheque</option>
            <option value="Other">Other</option>
          </select>
        </div>
      </div>

      {/* Payments Table */}
      <div className="mt-6 overflow-hidden rounded-xl border border-gray-200 bg-white">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-gray-50 text-gray-500">
              <tr>
                <th className="px-6 py-3">Payment Date</th>
                <th className="px-6 py-3">Invoice No</th>
                <th className="px-6 py-3">Customer / Party</th>
                <th className="px-6 py-3">Method</th>
                <th className="px-6 py-3 text-right">Amount Paid</th>
                <th className="px-6 py-3">Notes</th>
              </tr>
            </thead>

            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={6} className="px-6 py-8 text-center text-gray-500">
                    Loading payments...
                  </td>
                </tr>
              ) : filteredPayments.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-6 py-8 text-center text-gray-500">
                    No payment records found.
                  </td>
                </tr>
              ) : (
                filteredPayments.map((payment) => (
                  <tr key={payment.id} className="border-t border-gray-100">
                    <td className="whitespace-nowrap px-6 py-4 font-medium">
                      {formatDate(payment.paymentDate)}
                    </td>
                    <td className="px-6 py-4 font-semibold text-indigo-600">
                      {payment.invoiceNumber}
                    </td>
                    <td className="px-6 py-4">{payment.partyName || "—"}</td>
                    <td className="px-6 py-4">
                      <span className="rounded-full bg-gray-100 px-2.5 py-1 text-xs font-medium text-gray-700">
                        {payment.paymentMethod}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-6 py-4 text-right font-bold text-emerald-600">
                      {formatCurrency(payment.amount)}
                    </td>
                    <td className="px-6 py-4 text-gray-500">
                      {payment.notes || "—"}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
