"use client";

import { useEffect, useState } from "react";
import { collection, onSnapshot } from "firebase/firestore";
import { db } from "@/lib/firebase";

import {
  ResponsiveContainer,
  BarChart,
  Bar,
  PieChart,
  Pie,
  Cell,
  Tooltip,
  XAxis,
  YAxis,
  CartesianGrid,
} from "recharts";

const COLORS = [
  "#4F46E5",
  "#10B981",
  "#F59E0B",
  "#EF4444",
  "#8B5CF6",
];

export default function AnalyticsPage() {
  const [inventoryData, setInventoryData] = useState<any[]>([]);
  const [taskData, setTaskData] = useState<any[]>([]);

  const [customers, setCustomers] = useState(0);
  const [retailers, setRetailers] = useState(0);
  const [events, setEvents] = useState(0);
  const [influencers, setInfluencers] = useState(0);

  // Current Stock by Product
  useEffect(() => {
    const unsubscribe = onSnapshot(
      collection(db, "inventory"),
      (snapshot) => {
        const chartData = snapshot.docs.map((doc) => {
          const product = doc.data();

          return {
            name: product.productName || "Unnamed Product",
            value: Number(product.currentStock) || 0,
          };
        });

        setInventoryData(chartData);
      }
    );

    return () => unsubscribe();
  }, []);

  // Tasks by Status
  useEffect(() => {
    const unsubscribe = onSnapshot(
      collection(db, "tasks"),
      (snapshot) => {
        const statuses: Record<string, number> = {};

        snapshot.forEach((doc) => {
          const task = doc.data();

          const status = task.status || "Unknown";

          statuses[status] =
            (statuses[status] || 0) + 1;
        });

        const chartData = Object.entries(statuses).map(
          ([name, value]) => ({
            name,
            value,
          })
        );

        setTaskData(chartData);
      }
    );

    return () => unsubscribe();
  }, []);

  // Quick Stats
  useEffect(() => {
    const unsub1 = onSnapshot(
      collection(db, "customers"),
      (snap) => setCustomers(snap.size)
    );

    const unsub2 = onSnapshot(
      collection(db, "retailers"),
      (snap) => setRetailers(snap.size)
    );

    const unsub3 = onSnapshot(
      collection(db, "events"),
      (snap) => setEvents(snap.size)
    );

    const unsub4 = onSnapshot(
      collection(db, "influencers"),
      (snap) => setInfluencers(snap.size)
    );

    return () => {
      unsub1();
      unsub2();
      unsub3();
      unsub4();
    };
  }, []);

  return (
    <div className="space-y-8">

      {/* Header */}
      <div>
        <h1 className="text-4xl font-bold tracking-tight">
          Analytics Dashboard
        </h1>

        <p className="mt-2 text-lg text-slate-500">
          Business insights from your live Firebase data.
        </p>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">

        <StatCard
          title="Customers"
          value={customers}
        />

        <StatCard
          title="Retailers"
          value={retailers}
        />

        <StatCard
          title="Events"
          value={events}
        />

        <StatCard
          title="Influencers"
          value={influencers}
        />

      </div>

      {/* Charts */}
      <div className="grid gap-6 lg:grid-cols-2">

        {/* Current Stock by Product */}
        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">

          <h2 className="mb-6 text-xl font-semibold">
            Current Stock by Product
          </h2>

          <ResponsiveContainer width="100%" height={320}>
            <BarChart data={inventoryData}>

              <CartesianGrid strokeDasharray="3 3" />

              <XAxis
                dataKey="name"
                interval={0}
                angle={-15}
                textAnchor="end"
                height={70}
              />

              <YAxis />

              <Tooltip />

              <Bar
                dataKey="value"
                name="Current Stock"
                fill="#4F46E5"
                radius={[8, 8, 0, 0]}
              />

            </BarChart>
          </ResponsiveContainer>

        </div>

        {/* Tasks by Status */}
        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">

          <h2 className="mb-6 text-xl font-semibold">
            Tasks by Status
          </h2>

          <ResponsiveContainer width="100%" height={320}>
            <PieChart>

              <Pie
                data={taskData}
                dataKey="value"
                nameKey="name"
                outerRadius={110}
                label
              >
                {taskData.map((_, index) => (
                  <Cell
                    key={index}
                    fill={
                      COLORS[index % COLORS.length]
                    }
                  />
                ))}
              </Pie>

              <Tooltip />

            </PieChart>
          </ResponsiveContainer>

        </div>

      </div>

    </div>
  );
}

function StatCard({
  title,
  value,
}: {
  title: string;
  value: number;
}) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">

      <p className="text-sm text-slate-500">
        {title}
      </p>

      <h2 className="mt-3 text-4xl font-bold">
        {value}
      </h2>

    </div>
  );
}