"use client";

import { useEffect, useMemo, useState } from "react";
import { collection, onSnapshot } from "firebase/firestore";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  Tooltip,
  XAxis,
  YAxis,
  CartesianGrid,
} from "recharts";

import { db } from "@/lib/firebase";
import { formatCurrency } from "@/lib/invoices";

type DateRange = "7d" | "30d" | "90d" | "all";

function getCutoffDate(range: DateRange) {
  if (range === "all") return null;

  const days = range === "7d" ? 7 : range === "30d" ? 30 : 90;
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - days);
  cutoff.setHours(0, 0, 0, 0);
  return cutoff;
}

function isWithinRange(dateValue: string, range: DateRange) {
  const cutoff = getCutoffDate(range);
  if (!cutoff || !dateValue) return true;

  return new Date(`${dateValue}T00:00:00`) >= cutoff;
}

function EmptyChart({ message }: { message: string }) {
  return (
    <div className="flex h-[280px] items-center justify-center rounded-xl border border-dashed border-slate-200 bg-slate-50 text-sm text-slate-500">
      {message}
    </div>
  );
}

export default function AnalyticsPage() {
  const [dateRange, setDateRange] = useState<DateRange>("30d");
  const [productFilter, setProductFilter] = useState("all");

  const [sales, setSales] = useState<any[]>([]);
  const [invoices, setInvoices] = useState<any[]>([]);
  const [inventory, setInventory] = useState<any[]>([]);
  const [retailers, setRetailers] = useState(0);
  const [customers, setCustomers] = useState(0);

  useEffect(() => {
    const unsubs = [
      onSnapshot(collection(db, "sales"), (snap) =>
        setSales(snap.docs.map((d) => ({ id: d.id, ...d.data() })))
      ),
      onSnapshot(collection(db, "invoices"), (snap) =>
        setInvoices(snap.docs.map((d) => ({ id: d.id, ...d.data() })))
      ),
      onSnapshot(collection(db, "inventory"), (snap) =>
        setInventory(snap.docs.map((d) => ({ id: d.id, ...d.data() })))
      ),
      onSnapshot(collection(db, "retailers"), (snap) =>
        setRetailers(snap.size)
      ),
      onSnapshot(collection(db, "customers"), (snap) =>
        setCustomers(snap.size)
      ),
    ];

    return () => unsubs.forEach((unsub) => unsub());
  }, []);

  const productOptions = useMemo(() => {
    const names = new Set<string>();

    inventory.forEach((item) => {
      if (item.productName) names.add(String(item.productName));
    });

    return Array.from(names).sort();
  }, [inventory]);

  const filteredSales = useMemo(
    () =>
      sales.filter(
        (sale) =>
          isWithinRange(String(sale.saleDate ?? ""), dateRange) &&
          (productFilter === "all" || sale.product === productFilter)
      ),
    [sales, dateRange, productFilter]
  );

  const filteredInvoices = useMemo(
    () =>
      invoices.filter((invoice) =>
        isWithinRange(String(invoice.invoiceDate ?? ""), dateRange)
      ),
    [invoices, dateRange]
  );

  const salesByProduct = useMemo(() => {
    const totals: Record<string, number> = {};

    filteredSales.forEach((sale) => {
      const product = String(sale.product ?? "Unknown");
      totals[product] = (totals[product] ?? 0) + Number(sale.quantity ?? 0);
    });

    return Object.entries(totals)
      .map(([name, value]) => ({ name, value }))
      .sort((a, b) => b.value - a.value)
      .slice(0, 8);
  }, [filteredSales]);

  const salesByRetailer = useMemo(() => {
    const totals: Record<string, number> = {};

    filteredSales.forEach((sale) => {
      const retailer = String(sale.retailer ?? "Unknown");
      totals[retailer] = (totals[retailer] ?? 0) + Number(sale.quantity ?? 0);
    });

    return Object.entries(totals)
      .map(([name, value]) => ({ name, value }))
      .sort((a, b) => b.value - a.value)
      .slice(0, 8);
  }, [filteredSales]);

  const outstandingInvoices = useMemo(() => {
    return filteredInvoices
      .filter((invoice) => !["Paid", "Cancelled"].includes(String(invoice.status)))
      .reduce((sum, invoice) => sum + Number(invoice.total ?? 0), 0);
  }, [filteredInvoices]);

  const inventoryLevels = useMemo(
    () =>
      inventory
        .map((item) => ({
          name: String(item.productName ?? "Unknown"),
          value: Number(item.currentStock ?? 0),
        }))
        .filter((item) => productFilter === "all" || item.name === productFilter)
        .sort((a, b) => b.value - a.value),
    [inventory, productFilter]
  );

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">
          Analytics Dashboard
        </h1>
        <p className="mt-2 text-base text-slate-500 sm:text-lg">
          Actionable insights from live CRM data.
        </p>
      </div>

      <div className="flex flex-wrap gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <select
          value={dateRange}
          onChange={(event) => setDateRange(event.target.value as DateRange)}
          className="rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm"
        >
          <option value="7d">Last 7 days</option>
          <option value="30d">Last 30 days</option>
          <option value="90d">Last 90 days</option>
          <option value="all">All time</option>
        </select>

        <select
          value={productFilter}
          onChange={(event) => setProductFilter(event.target.value)}
          className="rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm"
        >
          <option value="all">All products</option>
          {productOptions.map((product) => (
            <option key={product} value={product}>
              {product}
            </option>
          ))}
        </select>
      </div>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard title="Customers" value={customers} />
        <StatCard title="Retailers" value={retailers} />
        <StatCard title="Sales Records" value={filteredSales.length} />
        <StatCard
          title="Outstanding Invoices"
          value={formatCurrency(outstandingInvoices)}
        />
      </div>

      <section className="space-y-4">
        <h2 className="text-xl font-semibold">Analytics</h2>
        <div className="grid gap-6 md:grid-cols-2">
          <ChartCard title="Top Products by Sales Quantity">
            {salesByProduct.length === 0 ? (
              <EmptyChart message="No product sales in this period." />
            ) : (
              <ResponsiveContainer width="100%" height={280}>
                <BarChart data={salesByProduct}>
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis dataKey="name" interval={0} angle={-15} textAnchor="end" height={70} />
                  <YAxis />
                  <Tooltip />
                  <Bar dataKey="value" fill="#10B981" radius={[8, 8, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </ChartCard>

          <ChartCard title="Sales by Retailer">
            {salesByRetailer.length === 0 ? (
              <EmptyChart message="No retailer sales in this period." />
            ) : (
              <ResponsiveContainer width="100%" height={280}>
                <BarChart data={salesByRetailer}>
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis dataKey="name" interval={0} angle={-15} textAnchor="end" height={70} />
                  <YAxis />
                  <Tooltip />
                  <Bar dataKey="value" fill="#F59E0B" radius={[8, 8, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </ChartCard>

          <div className="md:col-span-2">
            <ChartCard title="Current Stock Levels">
              {inventoryLevels.length === 0 ? (
                <EmptyChart message="No inventory products found." />
              ) : (
                <ResponsiveContainer width="100%" height={280}>
                  <BarChart data={inventoryLevels.slice(0, 10)}>
                    <CartesianGrid strokeDasharray="3 3" />
                    <XAxis dataKey="name" interval={0} angle={-15} textAnchor="end" height={70} />
                    <YAxis />
                    <Tooltip />
                    <Bar dataKey="value" name="Current Stock" fill="#4F46E5" radius={[8, 8, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              )}
            </ChartCard>
          </div>
        </div>
      </section>
    </div>
  );
}

function StatCard({ title, value }: { title: string; value: number | string }) {
  return (
    <div className="min-w-0 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
      <p className="truncate text-sm text-slate-500">{title}</p>
      <h2 className="mt-2 break-words text-2xl font-bold sm:text-3xl">{value}</h2>
    </div>
  );
}

function ChartCard({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
      <h3 className="mb-4 text-lg font-semibold">{title}</h3>
      {children}
    </div>
  );
}
