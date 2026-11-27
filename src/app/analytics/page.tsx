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

import {
  type DateRange,
  type ExpenseRecord,
  type InventoryRecord,
  type InvoiceRecord,
  type MovementRecord,
  type PurchaseRecord,
  type SaleRecord,
  type SampleRecord,
  expenseMatchesDateRange,
  formatInr,
  getCanonicalProductName,
  getProductKey,
  getPurchaseTotal,
  getSalePartyLabel,
  getSaleTotal,
  isCancelledPurchase,
  isCancelledSale,
  isCompletedSale,
  isDateInRange,
  isOutstandingInvoice,
  isReceivedPurchase,
  isSalesInvoice,
  isSampleCompleted,
  isSampleGiven,
  isSamplePendingFollowUp,
  movementTimestamp,
  normalizeAmount,
  normalizeExpenseRecord,
  normalizeRecordDate,
} from "@/lib/analytics";
import { db } from "@/lib/firebase";
import { mapInventoryDoc } from "@/lib/inventory";
import {
  STOCK_MOVEMENT_COLLECTION,
  buildStockMovementRows,
  resetStockMovementBaselines,
  type StockMovementBaseline,
} from "@/lib/stockMovementTracking";

type ProductMetricMode = "units" | "revenue";

function EmptyChart({ message }: { message: string }) {
  return (
    <div className="flex h-[280px] items-center justify-center rounded-xl border border-dashed border-slate-200 bg-slate-50 text-sm text-slate-500">
      {message}
    </div>
  );
}

function EmptyState({ message }: { message: string }) {
  return (
    <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50 px-4 py-8 text-center text-sm text-slate-500">
      {message}
    </div>
  );
}

export default function AnalyticsPage() {
  const [dateRange, setDateRange] = useState<DateRange>("month");
  const [productFilter, setProductFilter] = useState("all");
  const [productMetricMode, setProductMetricMode] =
    useState<ProductMetricMode>("revenue");
  const [resettingStockMovement, setResettingStockMovement] = useState(false);

  const [sales, setSales] = useState<SaleRecord[]>([]);
  const [purchases, setPurchases] = useState<PurchaseRecord[]>([]);
  const [expenses, setExpenses] = useState<ExpenseRecord[]>([]);
  const [invoices, setInvoices] = useState<InvoiceRecord[]>([]);
  const [inventory, setInventory] = useState<InventoryRecord[]>([]);
  const [samples, setSamples] = useState<SampleRecord[]>([]);
  const [movements, setMovements] = useState<MovementRecord[]>([]);
  const [stockMovementBaselines, setStockMovementBaselines] = useState<
    StockMovementBaseline[]
  >([]);

  useEffect(() => {
    const unsubs = [
      onSnapshot(collection(db, "sales"), (snapshot) =>
        setSales(
          snapshot.docs.map((document) => {
            const data = document.data();

            return {
              id: document.id,
              product: String(data.product ?? ""),
              quantity: Number(data.quantity ?? 0),
              rate: Number(data.rate ?? 0),
              taxRate: Number(data.taxRate ?? 0),
              status: String(data.status ?? ""),
              saleDate: normalizeRecordDate(data.saleDate),
              partyType: String(data.partyType ?? ""),
              customer: String(data.customer ?? ""),
              retailer: String(data.retailer ?? ""),
            };
          })
        )
      ),
      onSnapshot(collection(db, "purchases"), (snapshot) =>
        setPurchases(
          snapshot.docs.map((document) => ({
            id: document.id,
            ...document.data(),
          })) as PurchaseRecord[]
        )
      ),
      onSnapshot(collection(db, "expenses"), (snapshot) =>
        setExpenses(
          snapshot.docs.map((document) =>
            normalizeExpenseRecord(document.id, document.data())
          )
        )
      ),
      onSnapshot(collection(db, "invoices"), (snapshot) =>
        setInvoices(
          snapshot.docs.map((document) => ({
            id: document.id,
            ...document.data(),
          })) as InvoiceRecord[]
        )
      ),
      onSnapshot(collection(db, "inventory"), (snapshot) =>
        setInventory(
          snapshot.docs.map((document) =>
            mapInventoryDoc(document.id, document.data())
          )
        )
      ),
      onSnapshot(collection(db, "sampling"), (snapshot) =>
        setSamples(
          snapshot.docs.map((document) => ({
            id: document.id,
            ...document.data(),
          })) as SampleRecord[]
        )
      ),
      onSnapshot(collection(db, "inventoryMovements"), (snapshot) => {
        const movementList = snapshot.docs.map((document) => ({
          id: document.id,
          ...document.data(),
        })) as MovementRecord[];

        movementList.sort(
          (a, b) => movementTimestamp(b) - movementTimestamp(a)
        );

        setMovements(movementList);
      }),
      onSnapshot(collection(db, STOCK_MOVEMENT_COLLECTION), (snapshot) => {
        setStockMovementBaselines(
          snapshot.docs.map((document) => {
            const data = document.data();

            return {
              id: document.id,
              productId: String(data.productId ?? document.id),
              productName: String(data.productName ?? ""),
              startingStock: Number(data.startingStock ?? 0),
              baselineAt: data.baselineAt,
            };
          })
        );
      }),
    ];

    return () => unsubs.forEach((unsub) => unsub());
  }, []);

  const productOptions = useMemo(() => {
    const names = new Map<string, string>();

    inventory.forEach((item) => {
      if (item.productName) {
        const key = getProductKey(item.productName);
        names.set(key, String(item.productName));
      }
    });

    sales.forEach((sale) => {
      if (sale.product) {
        const key = getProductKey(sale.product);
        names.set(key, getCanonicalProductName(sale.product));
      }
    });

    return Array.from(names.entries())
      .map(([key, label]) => ({ key, label }))
      .sort((a, b) => a.label.localeCompare(b.label));
  }, [inventory, sales]);

  const matchesProductFilter = (productName: string) => {
    if (productFilter === "all") {
      return true;
    }

    return getProductKey(productName) === productFilter;
  };

  const filteredSales = useMemo(
    () =>
      sales.filter(
        (sale) =>
          isDateInRange(String(sale.saleDate ?? ""), dateRange) &&
          matchesProductFilter(String(sale.product ?? ""))
      ),
    [sales, dateRange, productFilter]
  );

  const filteredPurchases = useMemo(
    () =>
      purchases.filter(
        (purchase) =>
          isDateInRange(String(purchase.purchaseDate ?? ""), dateRange) &&
          matchesProductFilter(String(purchase.product ?? ""))
      ),
    [purchases, dateRange, productFilter]
  );

  const filteredExpenses = useMemo(
    () =>
      expenses.filter((expense) =>
        expenseMatchesDateRange(expense, dateRange)
      ),
    [expenses, dateRange]
  );

  const filteredSamples = useMemo(
    () =>
      samples.filter(
        (sample) =>
          isDateInRange(String(sample.sentDate ?? ""), dateRange) &&
          matchesProductFilter(String(sample.product ?? ""))
      ),
    [samples, dateRange, productFilter]
  );

  const completedSales = useMemo(
    () => filteredSales.filter(isCompletedSale),
    [filteredSales]
  );

  const activeSales = useMemo(
    () => filteredSales.filter((sale) => !isCancelledSale(sale)),
    [filteredSales]
  );

  const receivedPurchases = useMemo(
    () => filteredPurchases.filter(isReceivedPurchase),
    [filteredPurchases]
  );

  const activePurchases = useMemo(
    () => filteredPurchases.filter((purchase) => !isCancelledPurchase(purchase)),
    [filteredPurchases]
  );

  const kpiMetrics = useMemo(() => {
    const totalSalesValue = completedSales.reduce(
      (sum, sale) => sum + getSaleTotal(sale),
      0
    );
    const totalOrders = activeSales.length;
    const unitsSold = completedSales.reduce(
      (sum, sale) => sum + Number(sale.quantity ?? 0),
      0
    );
    const totalExpenses = filteredExpenses.reduce(
      (sum, expense) => sum + normalizeAmount(expense.amount),
      0
    );
    const purchaseValue = receivedPurchases.reduce(
      (sum, purchase) => sum + getPurchaseTotal(purchase),
      0
    );
    const averageOrderValue =
      completedSales.length > 0 ? totalSalesValue / completedSales.length : 0;

    return {
      totalSalesValue,
      totalOrders,
      unitsSold,
      totalExpenses,
      purchaseValue,
      averageOrderValue,
      purchaseOrders: activePurchases.length,
      unitsPurchased: receivedPurchases.reduce(
        (sum, purchase) => sum + Number(purchase.quantity ?? 0),
        0
      ),
    };
  }, [
    activePurchases,
    activeSales,
    completedSales,
    filteredExpenses,
    receivedPurchases,
  ]);

  const topProducts = useMemo(() => {
    const totals = new Map<
      string,
      { label: string; units: number; revenue: number }
    >();

    completedSales.forEach((sale) => {
      const key = getProductKey(String(sale.product ?? "Unknown"));
      const label = getCanonicalProductName(String(sale.product ?? "Unknown"));
      const current = totals.get(key) ?? { label, units: 0, revenue: 0 };
      current.units += Number(sale.quantity ?? 0);
      current.revenue += getSaleTotal(sale);
      totals.set(key, current);
    });

    return Array.from(totals.values())
      .sort((a, b) =>
        productMetricMode === "units"
          ? b.units - a.units
          : b.revenue - a.revenue
      )
      .slice(0, 8);
  }, [completedSales, productMetricMode]);

  const topRetailers = useMemo(() => {
    const totals = new Map<
      string,
      { label: string; orders: number; revenue: number }
    >();

    completedSales.forEach((sale) => {
      const label = getSalePartyLabel(sale);
      const current = totals.get(label) ?? { label, orders: 0, revenue: 0 };
      current.orders += 1;
      current.revenue += getSaleTotal(sale);
      totals.set(label, current);
    });

    return Array.from(totals.values())
      .sort((a, b) => b.revenue - a.revenue)
      .slice(0, 8);
  }, [completedSales]);

  const inventoryAlerts = useMemo(() => {
    const lowStock = inventory
      .filter((item) => {
        const stock = Number(item.currentStock ?? 0);
        const minStock = Number(item.minStock ?? 0);
        return stock > 0 && minStock > 0 && stock <= minStock;
      })
      .sort(
        (a, b) => Number(a.currentStock ?? 0) - Number(b.currentStock ?? 0)
      );

    const outOfStock = inventory
      .filter((item) => Number(item.currentStock ?? 0) <= 0)
      .sort((a, b) =>
        String(a.productName ?? "").localeCompare(String(b.productName ?? ""))
      );

    return { lowStock, outOfStock };
  }, [inventory]);

  const inventoryById = useMemo(() => {
    const map = new Map<string, { productName: string; currentStock: number }>();

    inventory.forEach((item) => {
      map.set(item.id, {
        productName: String(item.productName ?? ""),
        currentStock: Number(item.currentStock ?? 0),
      });
    });

    return map;
  }, [inventory]);

  const stockMovement = useMemo(() => {
    const rows = buildStockMovementRows({
      baselines: stockMovementBaselines,
      movements,
      inventoryById,
    });

    if (productFilter === "all") {
      return rows;
    }

    return rows.filter((row) =>
      matchesProductFilter(row.productName)
    );
  }, [stockMovementBaselines, movements, inventoryById, productFilter]);

  const samplingMetrics = useMemo(() => {
    const givenSamples = filteredSamples.filter(isSampleGiven);
    const completedDelivered = filteredSamples.filter(isSampleCompleted);
    const pendingFollowUps = samples.filter(isSamplePendingFollowUp);

    const topSampledProducts = new Map<
      string,
      { label: string; units: number }
    >();

    givenSamples.forEach((sample) => {
      const key = getProductKey(String(sample.product ?? "Unknown"));
      const label = getCanonicalProductName(String(sample.product ?? "Unknown"));
      const current = topSampledProducts.get(key) ?? { label, units: 0 };
      current.units += Number(sample.quantity ?? 0);
      topSampledProducts.set(key, current);
    });

    return {
      samplesGiven: givenSamples.reduce(
        (sum, sample) => sum + Number(sample.quantity ?? 0),
        0
      ),
      completedDelivered: completedDelivered.reduce(
        (sum, sample) => sum + Number(sample.quantity ?? 0),
        0
      ),
      pendingFollowUps: pendingFollowUps.length,
      topSampledProducts: Array.from(topSampledProducts.values())
        .sort((a, b) => b.units - a.units)
        .slice(0, 5),
    };
  }, [filteredSamples, samples]);

  const invoiceMetrics = useMemo(() => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const dueSoonCutoff = new Date(today);
    dueSoonCutoff.setDate(dueSoonCutoff.getDate() + 7);

    const outstandingInvoices = invoices.filter(
      (invoice) => isSalesInvoice(invoice) && isOutstandingInvoice(invoice)
    );

    let outstanding = 0;
    let overdue = 0;
    let dueSoon = 0;

    outstandingInvoices.forEach((invoice) => {
      const total = Number(invoice.total ?? 0);
      outstanding += total;

      const dueDate = String(invoice.dueDate ?? "");

      if (!dueDate) {
        return;
      }

      const due = new Date(`${dueDate}T00:00:00`);

      if (due < today) {
        overdue += total;
      } else if (due <= dueSoonCutoff) {
        dueSoon += total;
      }
    });

    return {
      outstanding,
      overdue,
      dueSoon,
      count: outstandingInvoices.length,
      details: outstandingInvoices
        .slice()
        .sort((a, b) => String(a.dueDate ?? "").localeCompare(String(b.dueDate ?? "")))
        .slice(0, 5),
    };
  }, [invoices]);

  async function handleResetStockMovement() {
    const confirmed = window.confirm(
      "Reset stock movement tracking? This will clear the current stock-movement analytics baseline and start tracking again from the current inventory state. Actual inventory stock will not be changed."
    );

    if (!confirmed) {
      return;
    }

    setResettingStockMovement(true);

    try {
      await resetStockMovementBaselines(
        inventory.map((item) => ({
          id: item.id,
          productName: String(item.productName ?? ""),
          currentStock: Number(item.currentStock ?? 0),
        }))
      );

      alert("Stock movement tracking has been reset.");
    } catch (error) {
      console.error("Error resetting stock movement:", error);
      const message =
        error instanceof Error &&
        (error.message.includes("permission") ||
          error.message.includes("Permission"))
          ? "Could not reset stock movement: Firestore denied access to analyticsStockMovement. Publish the updated firestore.rules in Firebase Console (Firestore → Rules), then try again."
          : "Could not reset stock movement tracking.";
      alert(message);
    } finally {
      setResettingStockMovement(false);
    }
  }

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">
          Analytics Dashboard
        </h1>
        <p className="mt-2 text-base text-slate-500 sm:text-lg">
          Sales, spending, inventory, and operational insights from live CRM
          data.
        </p>
      </div>

      <div className="flex flex-wrap gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <select
          value={dateRange}
          onChange={(event) => setDateRange(event.target.value as DateRange)}
          className="rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm"
        >
          <option value="today">Today</option>
          <option value="week">This Week</option>
          <option value="month">This Month</option>
          <option value="lastMonth">Last Month</option>
          <option value="3months">Last 3 Months</option>
          <option value="year">This Year</option>
          <option value="all">All Time</option>
        </select>

        <select
          value={productFilter}
          onChange={(event) => setProductFilter(event.target.value)}
          className="rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm"
        >
          <option value="all">All products</option>
          {productOptions.map((product) => (
            <option key={product.key} value={product.key}>
              {product.label}
            </option>
          ))}
        </select>
      </div>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard
          title="Total Sales Value"
          value={formatInr(kpiMetrics.totalSalesValue)}
        />
        <StatCard title="Sales Orders" value={kpiMetrics.totalOrders} />
        <StatCard title="Units Sold" value={kpiMetrics.unitsSold} />
        <StatCard
          title="Total Expenses"
          value={formatInr(kpiMetrics.totalExpenses)}
        />
        <StatCard
          title="Average Order Value"
          value={formatInr(kpiMetrics.averageOrderValue)}
        />
        <StatCard
          title="Purchase Value"
          value={formatInr(kpiMetrics.purchaseValue)}
        />
        <StatCard
          title="Outstanding Invoices"
          value={formatInr(invoiceMetrics.outstanding)}
        />
        <StatCard
          title="Purchase Orders"
          value={kpiMetrics.purchaseOrders}
        />
      </div>

      <section className="grid gap-6 lg:grid-cols-2">
        <ChartCard
          title="Top Products"
          action={
            <select
              value={productMetricMode}
              onChange={(event) =>
                setProductMetricMode(event.target.value as ProductMetricMode)
              }
              className="rounded-lg border border-gray-300 bg-white px-2 py-1 text-xs"
            >
              <option value="revenue">By Revenue</option>
              <option value="units">By Units Sold</option>
            </select>
          }
        >
          {topProducts.length === 0 ? (
            <EmptyChart message="No product sales in this period." />
          ) : (
            <ResponsiveContainer width="100%" height={280}>
              <BarChart data={topProducts}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis
                  dataKey="label"
                  interval={0}
                  angle={-15}
                  textAnchor="end"
                  height={70}
                />
                <YAxis
                  tickFormatter={(value) =>
                    productMetricMode === "revenue"
                      ? formatInr(Number(value))
                      : String(value)
                  }
                />
                <Tooltip />
                <Bar
                  dataKey={productMetricMode === "revenue" ? "revenue" : "units"}
                  name={
                    productMetricMode === "revenue" ? "Revenue" : "Units Sold"
                  }
                  fill="#10B981"
                  radius={[8, 8, 0, 0]}
                />
              </BarChart>
            </ResponsiveContainer>
          )}
        </ChartCard>

        <ChartCard title="Top Retailers">
          {topRetailers.length === 0 ? (
            <EmptyChart message="No retailer or customer sales in this period." />
          ) : (
            <div className="space-y-3">
              {topRetailers.map((retailer) => (
                <div
                  key={retailer.label}
                  className="flex items-center justify-between rounded-xl border border-slate-100 bg-slate-50 px-4 py-3"
                >
                  <div>
                    <p className="font-medium text-slate-900">{retailer.label}</p>
                    <p className="text-xs text-slate-500">
                      {retailer.orders} order{retailer.orders === 1 ? "" : "s"}
                    </p>
                  </div>
                  <p className="font-semibold text-slate-900">
                    {formatInr(retailer.revenue)}
                  </p>
                </div>
              ))}
            </div>
          )}
        </ChartCard>
      </section>

      <section className="grid gap-6 lg:grid-cols-2">
        <ChartCard title="Inventory Alerts">
          {inventoryAlerts.lowStock.length === 0 &&
          inventoryAlerts.outOfStock.length === 0 ? (
            <EmptyState message="All inventory levels are healthy." />
          ) : (
            <div className="space-y-3">
              {inventoryAlerts.outOfStock.map((item) => (
                <AlertRow
                  key={`out-${item.id}`}
                  tone="danger"
                  icon="🔴"
                  label={String(item.productName ?? "Unknown")}
                  detail="Out of Stock"
                />
              ))}
              {inventoryAlerts.lowStock.map((item) => (
                <AlertRow
                  key={`low-${item.id}`}
                  tone="warning"
                  icon="⚠"
                  label={String(item.productName ?? "Unknown")}
                  detail={`${Number(item.currentStock ?? 0)} remaining (min ${Number(item.minStock ?? 0)})`}
                />
              ))}
            </div>
          )}
        </ChartCard>

        <ChartCard title="Sampling Summary">
          <div className="mb-4 grid grid-cols-3 gap-3">
            <MiniStat label="Samples Given" value={samplingMetrics.samplesGiven} />
            <MiniStat
              label="Delivered / Completed"
              value={samplingMetrics.completedDelivered}
            />
            <MiniStat
              label="Pending Follow-ups"
              value={samplingMetrics.pendingFollowUps}
            />
          </div>

          <h4 className="mb-3 text-sm font-semibold text-slate-700">
            Top Sampled Products
          </h4>
          {samplingMetrics.topSampledProducts.length === 0 ? (
            <EmptyState message="No sampling activity for this period." />
          ) : (
            <div className="space-y-2">
              {samplingMetrics.topSampledProducts.map((product) => (
                <div
                  key={product.label}
                  className="flex items-center justify-between rounded-lg border border-slate-100 px-3 py-2 text-sm"
                >
                  <span>{product.label}</span>
                  <span className="font-medium">{product.units} units</span>
                </div>
              ))}
            </div>
          )}
        </ChartCard>
      </section>

      <section>
        <ChartCard
          title="Stock Movement"
          action={
            <button
              type="button"
              onClick={handleResetStockMovement}
              disabled={resettingStockMovement || inventory.length === 0}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {resettingStockMovement
                ? "Resetting..."
                : "Reset Stock Movement"}
            </button>
          }
        >
          {stockMovement.length === 0 ? (
            <EmptyState message="No products are being tracked yet. New inventory products will appear here automatically, or use Reset Stock Movement to start tracking from the current inventory state." />
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              {stockMovement.map((item) => (
                <div
                  key={item.productId}
                  className="rounded-xl border border-slate-100 bg-slate-50 p-4"
                >
                  <p className="font-semibold text-slate-900">{item.productName}</p>
                  <div className="mt-3 space-y-1 text-sm text-slate-600">
                    <div className="flex justify-between">
                      <span>Starting Stock</span>
                      <span className="font-medium text-slate-900">
                        {item.startingStock}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span>Purchases</span>
                      <span className="font-medium text-emerald-700">
                        +{item.purchases}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span>Sales</span>
                      <span className="font-medium text-red-600">
                        -{item.sales}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span>Sampling</span>
                      <span className="font-medium text-amber-700">
                        -{item.sampling}
                      </span>
                    </div>
                    <div className="mt-2 border-t border-slate-200 pt-2 flex justify-between font-semibold text-slate-900">
                      <span>Current Stock</span>
                      <span>{item.currentStock}</span>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </ChartCard>
      </section>

      <section>
        <ChartCard title="Outstanding Invoices">
          <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
            <MiniStat
              label="Outstanding"
              value={formatInr(invoiceMetrics.outstanding)}
            />
            <MiniStat label="Overdue" value={formatInr(invoiceMetrics.overdue)} />
            <MiniStat label="Due Soon" value={formatInr(invoiceMetrics.dueSoon)} />
          </div>

          {invoiceMetrics.details.length === 0 ? (
            <EmptyState message="No outstanding sales invoices." />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="text-slate-500">
                  <tr>
                    <th className="py-2 pr-4">Invoice</th>
                    <th className="py-2 pr-4">Due Date</th>
                    <th className="py-2 pr-4">Status</th>
                    <th className="py-2 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {invoiceMetrics.details.map((invoice) => (
                    <tr key={invoice.id} className="border-t border-slate-100">
                      <td className="py-3 pr-4 font-medium">
                        {String(invoice.invoiceNumber ?? invoice.id)}
                      </td>
                      <td className="py-3 pr-4">
                        {String(invoice.dueDate ?? "—")}
                      </td>
                      <td className="py-3 pr-4">{String(invoice.status ?? "—")}</td>
                      <td className="py-3 text-right font-medium">
                        {formatInr(Number(invoice.total ?? 0))}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </ChartCard>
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
  action,
}: {
  title: string;
  children: React.ReactNode;
  action?: React.ReactNode;
}) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
      <div className="mb-4 flex items-center justify-between gap-3">
        <h3 className="text-lg font-semibold">{title}</h3>
        {action}
      </div>
      {children}
    </div>
  );
}

function MiniStat({ label, value }: { label: string; value: number | string }) {
  return (
    <div className="rounded-xl border border-slate-100 bg-slate-50 p-3">
      <p className="text-xs text-slate-500">{label}</p>
      <p className="mt-1 text-lg font-semibold text-slate-900">{value}</p>
    </div>
  );
}

function AlertRow({
  icon,
  label,
  detail,
  tone,
}: {
  icon: string;
  label: string;
  detail: string;
  tone: "warning" | "danger";
}) {
  return (
    <div
      className={`flex items-center justify-between rounded-xl border px-4 py-3 ${
        tone === "danger"
          ? "border-red-100 bg-red-50"
          : "border-amber-100 bg-amber-50"
      }`}
    >
      <div className="flex items-center gap-3">
        <span>{icon}</span>
        <span className="font-medium text-slate-900">{label}</span>
      </div>
      <span className="text-sm text-slate-600">{detail}</span>
    </div>
  );
}
