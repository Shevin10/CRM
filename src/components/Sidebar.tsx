"use client";

import Link from "next/link";
import { useRouter, usePathname } from "next/navigation";
import { signOut } from "firebase/auth";
import { auth } from "@/lib/firebase";

import {
  LayoutDashboard,
  CalendarDays,
  Users,
  Package,
  Star,
  Gift,
  Megaphone,
  CheckSquare,
  Store,
  LogOut,
  BarChart3,
  X,
  Receipt,
} from "lucide-react";

const menuItems = [
  { name: "Dashboard", href: "/", icon: LayoutDashboard },
  { name: "Events", href: "/events", icon: CalendarDays },
  { name: "Customers", href: "/customers", icon: Users },
  { name: "Inventory", href: "/inventory", icon: Package },
  { name: "Retail", href: "/retail", icon: Store },
  {
  name: "Expenses",
  href: "/expenses",
  icon: Receipt,
},
  { name: "Influencers", href: "/influencers", icon: Star },
  { name: "Sampling", href: "/sampling", icon: Gift },
  { name: "Marketing", href: "/marketing", icon: Megaphone },
  { name: "Tasks", href: "/tasks", icon: CheckSquare },
  { name: "Analytics", href: "/analytics", icon: BarChart3 },
];

type SidebarProps = {
  onNavigate?: () => void;
};

export default function Sidebar({
  onNavigate,
}: SidebarProps) {
  const router = useRouter();
  const pathname = usePathname();

  async function handleLogout() {
    await signOut(auth);

    if (onNavigate) {
      onNavigate();
    }

    router.replace("/login");
  }

  return (
    <aside className="flex h-screen w-64 flex-col border-r border-slate-200 bg-white">

      {/* Logo */}
      <div className="flex items-center justify-between border-b border-slate-200 px-6 py-7">

        <div>
          <h1 className="text-3xl font-extrabold tracking-tight">
            SIRIK
          </h1>

          <p className="mt-1 text-sm text-slate-500">
            Operations Suite
          </p>
        </div>

        {/* Mobile close button */}
        {onNavigate && (
          <button
            onClick={onNavigate}
            className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 lg:hidden"
            aria-label="Close menu"
          >
            <X size={21} />
          </button>
        )}

      </div>

      {/* Menu */}
      <div className="flex-1 overflow-y-auto px-4 py-6">

        <p className="mb-4 px-2 text-xs font-bold uppercase tracking-widest text-slate-400">
          Modules
        </p>

        <nav className="space-y-2">
          {menuItems.map((item) => {
            const Icon = item.icon;
            const active = pathname === item.href;

            return (
              <Link
                key={item.name}
                href={item.href}
                onClick={onNavigate}
                className={`group flex items-center gap-3 rounded-xl px-4 py-3 text-sm font-medium transition-all duration-200 ${
                  active
                    ? "bg-indigo-600 text-white shadow-md"
                    : "text-slate-700 hover:bg-indigo-50 hover:text-indigo-700"
                }`}
              >
                <Icon
                  size={20}
                  className={`transition-colors ${
                    active
                      ? "text-white"
                      : "text-slate-500 group-hover:text-indigo-600"
                  }`}
                />

                {item.name}
              </Link>
            );
          })}
        </nav>

      </div>

      {/* Logout */}
      <div className="border-t border-slate-200 p-4">
        <button
          onClick={handleLogout}
          className="flex w-full items-center gap-3 rounded-xl px-4 py-3 text-sm font-medium text-slate-700 transition-all duration-200 hover:bg-red-50 hover:text-red-600"
        >
          <LogOut size={20} />
          Logout
        </button>
      </div>

    </aside>
  );
}