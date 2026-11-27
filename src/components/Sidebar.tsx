"use client";


import Link from "next/link";
import { useRouter, usePathname } from "next/navigation";
import { signOut } from "firebase/auth";
import { auth } from "@/lib/firebase";
import { useState } from "react";

import {
  LayoutDashboard,
  CalendarDays,
  Users,
  Package,
  Star,
  Gift,
  Megaphone,
  Store,
  LogOut,
  BarChart3,
  X,
  Receipt,
  FileText,
  ShoppingCart,
  ShoppingBag,
  Truck,
  ChevronDown,
  ChevronRight,
} from "lucide-react";

type MenuItem = {
  name: string;
  href: string;
  icon: typeof LayoutDashboard;
};

type MenuGroup = {
  name: string;
  icon: typeof LayoutDashboard;
  items: MenuItem[];
};

const topLevelItems: MenuItem[] = [
  { name: "Dashboard", href: "/", icon: LayoutDashboard },
  { name: "Events", href: "/events", icon: CalendarDays },
  { name: "Inventory", href: "/inventory", icon: Package },
];

const salesGroup: MenuGroup = {
  name: "Sales",
  icon: ShoppingCart,
  items: [
    { name: "Customers", href: "/customers", icon: Users },
    { name: "Retailers", href: "/retail", icon: Store },
    { name: "Sales Orders", href: "/sales", icon: ShoppingCart },
    { name: "Sales Invoices", href: "/sales/invoices", icon: FileText },
  ],
};

const purchasesGroup: MenuGroup = {
  name: "Purchases",
  icon: ShoppingBag,
  items: [
    { name: "Suppliers", href: "/suppliers", icon: Truck },
    { name: "Purchase Orders", href: "/purchases", icon: ShoppingBag },
    { name: "Purchase Invoices", href: "/purchases/invoices", icon: FileText },
  ],
};

const otherItems: MenuItem[] = [
  { name: "Expenses", href: "/expenses", icon: Receipt },
  { name: "Influencers", href: "/influencers", icon: Star },
  { name: "Sampling", href: "/sampling", icon: Gift },
  { name: "Marketing", href: "/marketing", icon: Megaphone },
  { name: "Analytics", href: "/analytics", icon: BarChart3 },
];

const salesPaths = salesGroup.items.map((item) => item.href);
const purchasesPaths = purchasesGroup.items.map((item) => item.href);

type SidebarProps = {
  onNavigate?: () => void;
};

function NavLink({
  item,
  active,
  onNavigate,
  nested = false,
}: {
  item: MenuItem;
  active: boolean;
  onNavigate?: () => void;
  nested?: boolean;
}) {
  const Icon = item.icon;

  return (
    <Link
      href={item.href}
      onClick={onNavigate}
      className={`group flex items-center gap-3 rounded-lg px-3.5 py-2.5 text-sm font-medium transition-all duration-200 ${
        nested ? "py-2 pl-9 pr-3.5 text-[13px]" : ""
      } ${
        active
          ? "bg-indigo-600 text-white shadow-md"
          : "text-slate-700 hover:bg-indigo-50 hover:text-indigo-700"
      }`}
    >
      <Icon
        size={nested ? 16 : 20}
        className={`shrink-0 transition-colors ${
          active
            ? "text-white"
            : "text-slate-500 group-hover:text-indigo-600"
        }`}
      />
      {item.name}
    </Link>
  );
}

export default function Sidebar({ onNavigate }: SidebarProps) {
  const router = useRouter();
  const pathname = usePathname();
  const [salesOpen, setSalesOpen] = useState(
    salesPaths.some((path) => pathname === path || pathname.startsWith(`${path}/`))
  );
  const [purchasesOpen, setPurchasesOpen] = useState(
    purchasesPaths.some(
      (path) => pathname === path || pathname.startsWith(`${path}/`)
    )
  );

  async function handleLogout() {
    await signOut(auth);

    if (onNavigate) {
      onNavigate();
    }

    router.replace("/login");
  }

  function isActive(href: string) {
    if (href === "/") return pathname === "/";
    return pathname === href || pathname.startsWith(`${href}/`);
  }

  return (
    <aside className="flex h-screen w-64 flex-col overflow-hidden border-r border-slate-200 bg-white">
      <div className="flex shrink-0 items-center justify-between border-b border-slate-200 px-4 py-3">
        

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

      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-3 py-2">
        <p className="mb-1.5 px-2 text-[10px] font-bold uppercase tracking-widest text-slate-400">
          Modules
        </p>

        <nav className="space-y-1">
          {topLevelItems.map((item) => (
            <NavLink
              key={item.name}
              item={item}
              active={isActive(item.href)}
              onNavigate={onNavigate}
            />
          ))}

          <div>
            <button
              type="button"
              onClick={() => setSalesOpen((open) => !open)}
              className={`flex w-full items-center gap-3 rounded-lg px-3.5 py-2.5 text-sm font-medium transition-all duration-200 ${
                salesPaths.some((path) => isActive(path))
                  ? "bg-indigo-50 text-indigo-700"
                  : "text-slate-700 hover:bg-indigo-50 hover:text-indigo-700"
              }`}
            >
              <salesGroup.icon
                size={20}
                className="shrink-0 text-slate-500"
              />
              <span className="flex-1 text-left">{salesGroup.name}</span>
              {salesOpen ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
            </button>

            {salesOpen && (
              <div className="mt-1 space-y-1">
                {salesGroup.items.map((item) => (
                  <NavLink
                    key={item.href}
                    item={item}
                    active={isActive(item.href)}
                    onNavigate={onNavigate}
                    nested
                  />
                ))}
              </div>
            )}
          </div>

          <div>
            <button
              type="button"
              onClick={() => setPurchasesOpen((open) => !open)}
              className={`flex w-full items-center gap-3 rounded-lg px-3.5 py-2.5 text-sm font-medium transition-all duration-200 ${
                purchasesPaths.some((path) => isActive(path))
                  ? "bg-indigo-50 text-indigo-700"
                  : "text-slate-700 hover:bg-indigo-50 hover:text-indigo-700"
              }`}
            >
              <purchasesGroup.icon
                size={20}
                className="shrink-0 text-slate-500"
              />
              <span className="flex-1 text-left">{purchasesGroup.name}</span>
              {purchasesOpen ? (
                <ChevronDown size={16} />
              ) : (
                <ChevronRight size={16} />
              )}
            </button>

            {purchasesOpen && (
              <div className="mt-1 space-y-1">
                {purchasesGroup.items.map((item) => (
                  <NavLink
                    key={item.href}
                    item={item}
                    active={isActive(item.href)}
                    onNavigate={onNavigate}
                    nested
                  />
                ))}
              </div>
            )}
          </div>

          {otherItems.map((item) => (
            <NavLink
              key={item.name}
              item={item}
              active={isActive(item.href)}
              onNavigate={onNavigate}
            />
          ))}
        </nav>
      </div>

      <div className="shrink-0 border-t border-slate-200 p-3">
        <button
          onClick={handleLogout}
          className="flex w-full items-center gap-3 rounded-lg px-3.5 py-2.5 text-sm font-medium text-slate-700 transition-all duration-200 hover:bg-red-50 hover:text-red-600"
        >
          <LogOut size={20} />
          Logout
        </button>
      </div>
    </aside>
  );
}
