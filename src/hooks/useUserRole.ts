"use client";

import { useEffect, useState } from "react";
import { onAuthStateChanged } from "firebase/auth";

import { auth } from "@/lib/firebase";

export type UserRole = "admin" | "staff";

export function useUserRole() {
  const [role, setRole] = useState<UserRole | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      if (!user) {
        setRole(null);
        setLoading(false);
        return;
      }

      try {
        const token = await user.getIdTokenResult();
        const claimRole = token.claims.role;

        if (claimRole === "admin" || claimRole === "staff") {
          setRole(claimRole);
        } else {
          // Backward compatible default when custom claims are not configured.
          setRole("admin");
        }
      } catch (error) {
        console.error("Error reading user role:", error);
        setRole("admin");
      } finally {
        setLoading(false);
      }
    });

    return () => unsubscribe();
  }, []);

  return {
    role,
    loading,
    isAdmin: role === "admin",
    canCreateSales: role === "admin" || role === "staff",
    canModifySales: role === "admin",
  };
}
