"use client";

import { usePathname } from "next/navigation";
import Sidebar from "@/components/Sidebar";

export default function AppShell({
  children,
}: {
  children: React.ReactNode;
}) {
  const pathname = usePathname();

  // Login page
  if (pathname === "/login") {
    return (
      <main className="min-h-screen bg-gradient-to-br from-slate-50 via-white to-indigo-50">
        {children}
      </main>
    );
  }

  return (
    <div className="flex min-h-screen bg-slate-50">

      <Sidebar />

      <main className="flex-1 overflow-y-auto px-10 py-8">
        <div className="mx-auto max-w-7xl">
          {children}
        </div>
      </main>

    </div>
  );
}