"use client";

import Link from "next/link";

export default function PaymentsReceivedPage() {
  return (
    <div>
      <div>
        <h1 className="text-2xl font-bold">Payments Received</h1>
        <p className="mt-1 text-gray-500">
          Track customer payments against sales invoices.
        </p>
      </div>

      <div className="mt-8 max-w-3xl rounded-xl border border-gray-200 bg-white p-6">
        <h2 className="text-lg font-semibold">Coming Soon</h2>
        <p className="mt-3 text-sm text-gray-600">
          This module is prepared for linking payments to sales invoices and
          sales orders. Existing sales invoices continue to work from the
          invoices module.
        </p>
        <div className="mt-5 flex flex-wrap gap-3">
          <Link
            href="/sales/invoices"
            className="rounded-lg bg-black px-4 py-2 text-sm font-medium text-white hover:bg-gray-800"
          >
            View Sales Invoices
          </Link>
          <Link
            href="/sales"
            className="rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium hover:bg-gray-50"
          >
            View Sales Orders
          </Link>
        </div>
      </div>
    </div>
  );
}
