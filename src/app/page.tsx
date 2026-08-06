"use client";

import { useEffect, useState } from "react";
import { collection, onSnapshot } from "firebase/firestore";
import { db } from "@/lib/firebase";

import KpiCard from "@/components/KpiCard";

import {
  Package,
  AlertTriangle,
  Store,
  Users,
  Star,
  Gift,
  CalendarDays,
  CheckSquare,
} from "lucide-react";

// ---------- TYPES ----------

type InventoryItem = {
  id: string;
  productName: string;
  currentStock: number;
  minStock: number;
};

type EventItem = {
  id: string;
  eventName: string;
  eventDate: string;
  location: string;
  status: string;
};

type MarketingItem = {
  id: string;
  activity: string;
  platform: string;
  dueDate: string;
  status: string;
};

type TaskItem = {
  id: string;
  title: string;
  assignedTo: string;
  deadline: string;
  priority: string;
  status: string;
};

export default function Home() {
  // ---------- KPI STATES ----------

  const [totalInventory, setTotalInventory] = useState(0);
  const [lowStockProducts, setLowStockProducts] = useState(0);
  const [totalRetailers, setTotalRetailers] = useState(0);
  const [totalCustomers, setTotalCustomers] = useState(0);
  const [activeInfluencers, setActiveInfluencers] = useState(0);
  const [samplesPending, setSamplesPending] = useState(0);
  const [upcomingEventsCount, setUpcomingEventsCount] = useState(0);
  const [pendingTasks, setPendingTasks] = useState(0);

  // ---------- PANEL STATES ----------

  const [inventory, setInventory] = useState<InventoryItem[]>([]);
  const [inventoryAlerts, setInventoryAlerts] = useState<InventoryItem[]>([]);
  const [upcomingEvents, setUpcomingEvents] = useState<EventItem[]>([]);
  const [marketingActivities, setMarketingActivities] = useState<
    MarketingItem[]
  >([]);
  const [tasksDueSoon, setTasksDueSoon] = useState<TaskItem[]>([]);

  // ---------- INVENTORY ----------

  useEffect(() => {
    const unsubscribe = onSnapshot(
      collection(db, "inventory"),
      (snapshot) => {
        let total = 0;
        let lowStock = 0;

        const alerts: InventoryItem[] = [];

        snapshot.forEach((document) => {
          const product = document.data();

          const currentStock = Number(product.currentStock ?? 0);
          const minStock = Number(product.minStock ?? 0);

          total += currentStock;

          if (currentStock <= minStock) {
            lowStock++;

            alerts.push({
              id: document.id,
              productName: product.productName ?? "Unnamed Product",
              currentStock,
              minStock,
            });
          }
        });

        setTotalInventory(total);
        setLowStockProducts(lowStock);
        setInventoryAlerts(alerts.slice(0, 5));
      },
      (error) => {
        console.error("Inventory listener error:", error);
      }
    );

    return () => unsubscribe();
  }, []);

  // ---------- RETAILERS ----------

  useEffect(() => {
    const unsubscribe = onSnapshot(
      collection(db, "retailers"),
      (snapshot) => {
        setTotalRetailers(snapshot.size);
      },
      (error) => {
        console.error("Retailers listener error:", error);
      }
    );

    return () => unsubscribe();
  }, []);

  // ---------- CUSTOMERS ----------

  useEffect(() => {
    const unsubscribe = onSnapshot(
      collection(db, "customers"),
      (snapshot) => {
        setTotalCustomers(snapshot.size);
      },
      (error) => {
        console.error("Customers listener error:", error);
      }
    );

    return () => unsubscribe();
  }, []);

  // ---------- INFLUENCERS ----------

  useEffect(() => {
    const unsubscribe = onSnapshot(
      collection(db, "influencers"),
      (snapshot) => {
        let active = 0;

        const activeStatuses = [
          "Contacted",
          "Interested",
          "Product Sent",
          "Content Posted",
        ];

        snapshot.forEach((document) => {
          const influencer = document.data();

          if (activeStatuses.includes(influencer.status)) {
            active++;
          }
        });

        setActiveInfluencers(active);
      },
      (error) => {
        console.error("Influencers listener error:", error);
      }
    );

    return () => unsubscribe();
  }, []);

  // ---------- SAMPLING ----------

  useEffect(() => {
    const unsubscribe = onSnapshot(
      collection(db, "sampling"),
      (snapshot) => {
        let pending = 0;

        const pendingStatuses = [
          "Planned",
          "Sent",
          "Delivered",
          "Follow-up Required",
        ];

        snapshot.forEach((document) => {
          const sample = document.data();

          if (pendingStatuses.includes(sample.status)) {
            pending++;
          }
        });

        setSamplesPending(pending);
      },
      (error) => {
        console.error("Sampling listener error:", error);
      }
    );

    return () => unsubscribe();
  }, []);

  // ---------- EVENTS ----------

  useEffect(() => {
    const unsubscribe = onSnapshot(
      collection(db, "events"),
      (snapshot) => {
        const today = new Date();
        today.setHours(0, 0, 0, 0);

        const events: EventItem[] = [];

        snapshot.forEach((document) => {
          const event = document.data();

          if (!event.eventDate) return;

          const eventDate = new Date(`${event.eventDate}T00:00:00`);

          if (eventDate >= today && event.status !== "Rejected") {
            events.push({
              id: document.id,
              eventName: event.eventName ?? "Unnamed Event",
              eventDate: event.eventDate,
              location: event.location ?? "",
              status: event.status ?? "Lead",
            });
          }
        });

        events.sort(
          (a, b) =>
            new Date(a.eventDate).getTime() -
            new Date(b.eventDate).getTime()
        );

        setUpcomingEventsCount(events.length);
        setUpcomingEvents(events.slice(0, 5));
      },
      (error) => {
        console.error("Events listener error:", error);
      }
    );

    return () => unsubscribe();
  }, []);

  // ---------- MARKETING ----------

  useEffect(() => {
    const unsubscribe = onSnapshot(
      collection(db, "marketing"),
      (snapshot) => {
        const activities: MarketingItem[] = [];

        snapshot.forEach((document) => {
          const item = document.data();

          if (
            item.status !== "Completed" &&
            item.status !== "Cancelled" &&
            item.status !== "Published"
          ) {
            activities.push({
              id: document.id,
              activity: item.activity ?? "Marketing Activity",
              platform: item.platform ?? "",
              dueDate: item.dueDate ?? "",
              status: item.status ?? "Planned",
            });
          }
        });

        activities.sort((a, b) => {
          if (!a.dueDate) return 1;
          if (!b.dueDate) return -1;

          return (
            new Date(a.dueDate).getTime() -
            new Date(b.dueDate).getTime()
          );
        });

        setMarketingActivities(activities.slice(0, 5));
      },
      (error) => {
        console.error("Marketing listener error:", error);
      }
    );

    return () => unsubscribe();
  }, []);

  // ---------- TASKS ----------

  useEffect(() => {
    const unsubscribe = onSnapshot(
      collection(db, "tasks"),
      (snapshot) => {
        const openTasks: TaskItem[] = [];

        snapshot.forEach((document) => {
          const task = document.data();

          if (task.status !== "Completed") {
            openTasks.push({
              id: document.id,
              title: task.title ?? "Untitled Task",
              assignedTo: task.assignedTo ?? "",
              deadline: task.deadline ?? "",
              priority: task.priority ?? "Medium",
              status: task.status ?? "To Do",
            });
          }
        });

        openTasks.sort((a, b) => {
          if (!a.deadline) return 1;
          if (!b.deadline) return -1;

          return (
            new Date(a.deadline).getTime() -
            new Date(b.deadline).getTime()
          );
        });

        setPendingTasks(openTasks.length);
        setTasksDueSoon(openTasks.slice(0, 5));
      },
      (error) => {
        console.error("Tasks listener error:", error);
      }
    );

    return () => unsubscribe();
  }, []);

  // ---------- DATE FORMATTER ----------

  function formatDate(date: string) {
    if (!date) return "No date";

    return new Date(`${date}T00:00:00`).toLocaleDateString("en-IN", {
      day: "numeric",
      month: "short",
      year: "numeric",
    });
  }

  // ---------- UI ----------

  return (
    <div className="mx-auto max-w-7xl">
      {/* HEADER */}

      <div>
        <h1 className="text-4xl font-bold tracking-tight">
           Operations Overview
        </h1>

        <p className="mt-2 text-gray-500 text-lg">
          Everything the SIRIK team needs to action today.
        </p>
      </div>

      {/* KPI CARDS */}

      <div className="mt-8 grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4">
        <KpiCard
          title="Total Inventory"
          value={totalInventory.toLocaleString("en-IN")}
          icon={Package}
        />

        <KpiCard
          title="Low Stock Products"
          value={lowStockProducts}
          icon={AlertTriangle}
        />

        <KpiCard
          title="Total Retailers"
          value={totalRetailers}
          icon={Store}
        />

        <KpiCard
          title="Total Customers"
          value={totalCustomers}
          icon={Users}
        />

        <KpiCard
          title="Active Influencers"
          value={activeInfluencers}
          icon={Star}
        />

        <KpiCard
          title="Samples Pending"
          value={samplesPending}
          icon={Gift}
        />

        <KpiCard
          title="Upcoming Events"
          value={upcomingEventsCount}
          icon={CalendarDays}
        />

        <KpiCard
          title="Pending Tasks"
          value={pendingTasks}
          icon={CheckSquare}
        />
      </div>

      {/* DASHBOARD PANELS */}

      <div className="mt-8 grid gap-6 lg:grid-cols-2">

        {/* UPCOMING EVENTS */}

        <div className="rounded-xl border border-gray-200 bg-white">
          <div className="border-b border-gray-200 px-6 py-4">
            <h2 className="font-semibold">
              Upcoming Events
            </h2>
          </div>

          {upcomingEvents.length === 0 ? (
            <p className="px-6 py-8 text-sm text-gray-500">
              No upcoming events.
            </p>
          ) : (
            <div className="divide-y divide-gray-100">
              {upcomingEvents.map((event) => (
                <div
                  key={event.id}
                  className="flex items-center justify-between gap-4 px-6 py-4"
                >
                  <div>
                    <p className="font-medium">
                      {event.eventName}
                    </p>

                    <p className="mt-1 text-sm text-gray-500">
                      {formatDate(event.eventDate)}
                      {event.location && ` • ${event.location}`}
                    </p>
                  </div>

                  <span className="whitespace-nowrap rounded-full bg-slate-100 px-2 py-1 text-xs font-medium">
                    {event.status}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* MARKETING */}

        <div className="rounded-xl border border-gray-200 bg-white">
          <div className="border-b border-gray-200 px-6 py-4">
            <h2 className="font-semibold">
              Marketing Activities
            </h2>
          </div>

          {marketingActivities.length === 0 ? (
            <p className="px-6 py-8 text-sm text-gray-500">
              No pending marketing activities.
            </p>
          ) : (
            <div className="divide-y divide-gray-100">
              {marketingActivities.map((item) => (
                <div
                  key={item.id}
                  className="flex items-center justify-between gap-4 px-6 py-4"
                >
                  <div>
                    <p className="font-medium">
                      {item.activity}
                    </p>

                    <p className="mt-1 text-sm text-gray-500">
                      {item.platform || "No platform"}

                      {item.dueDate &&
                        ` • ${formatDate(item.dueDate)}`}
                    </p>
                  </div>

                  <span className="whitespace-nowrap rounded-full bg-gray-100 px-2 py-1 text-xs font-medium">
                    {item.status}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* TASKS */}

        <div className="rounded-xl border border-gray-200 bg-white">
          <div className="border-b border-gray-200 px-6 py-4">
            <h2 className="font-semibold">
              Team Tasks Due Soon
            </h2>
          </div>

          {tasksDueSoon.length === 0 ? (
            <p className="px-6 py-8 text-sm text-gray-500">
              No pending tasks.
            </p>
          ) : (
            <div className="divide-y divide-gray-100">
              {tasksDueSoon.map((task) => (
                <div
                  key={task.id}
                  className="flex items-center justify-between gap-4 px-6 py-4"
                >
                  <div>
                    <p className="font-medium">
                      {task.title}
                    </p>

                    <p className="mt-1 text-sm text-gray-500">
                      {task.assignedTo || "Unassigned"}

                      {task.deadline &&
                        ` • ${formatDate(task.deadline)}`}
                    </p>
                  </div>

                  <span className="whitespace-nowrap rounded-full bg-gray-100 px-2 py-1 text-xs font-medium">
                    {task.priority}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* INVENTORY ALERTS */}

        <div className="rounded-xl border border-gray-200 bg-white">
          <div className="border-b border-gray-200 px-6 py-4">
            <h2 className="font-semibold">
              Inventory Alerts
            </h2>
          </div>

          {inventoryAlerts.length === 0 ? (
            <p className="px-6 py-8 text-sm text-gray-500">
              All products are above minimum stock.
            </p>
          ) : (
            <div className="divide-y divide-gray-100">
              {inventoryAlerts.map((product) => (
                <div
                  key={product.id}
                  className="flex items-center justify-between gap-4 px-6 py-4"
                >
                  <div>
                    <p className="font-medium">
                      {product.productName}
                    </p>

                    <p className="mt-1 text-sm text-gray-500">
                      {product.currentStock} units remaining • Minimum{" "}
                      {product.minStock}
                    </p>
                  </div>

                  <span className="whitespace-nowrap rounded-full bg-red-100 px-2 py-1 text-xs font-medium text-red-700">
                    Low Stock
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

      </div>
    </div>
  );
}