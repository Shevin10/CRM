"use client";

import { useEffect, useState } from "react";
import { onAuthStateChanged, User } from "firebase/auth";
import { usePathname, useRouter } from "next/navigation";
import { auth } from "@/lib/firebase";

export default function AuthGuard({
  children,
}: {
  children: React.ReactNode;
}) {
  const router = useRouter();
  const pathname = usePathname();

  const [user, setUser] = useState<User | null>(null);
  const [checkingAuth, setCheckingAuth] = useState(true);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (firebaseUser) => {
      setUser(firebaseUser);
      setCheckingAuth(false);

      if (!firebaseUser && pathname !== "/login") {
        router.replace("/login");
      }

      if (firebaseUser && pathname === "/login") {
        router.replace("/");
      }
    });

    return () => unsubscribe();
  }, [router, pathname]);

  // Firebase is still checking whether we're logged in
  if (checkingAuth) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <p className="text-sm text-gray-500">
          Loading ...
        </p>
      </div>
    );
  }

  // Login page is public
  if (pathname === "/login") {
    return <>{children}</>;
  }

  // Protected page + no user = show nothing while redirecting
  if (!user) {
    return null;
  }

  // Logged in
  return <>{children}</>;
}