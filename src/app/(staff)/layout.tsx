"use client";

import { Suspense, useEffect, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/hooks/useAuth";
import { DataProvider } from "@/contexts/DataContext";
import AppShell from "@/components/layout/AppShell";
import ConnectionBanner from "@/components/layout/ConnectionBanner";
import FullPageLoader from "@/components/layout/FullPageLoader";

/** Espace équipe : session obligatoire, données partagées, navigation commune. */
export default function StaffLayout({ children }: { children: ReactNode }) {
  const { session, isLoading } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (isLoading) return;
    if (!session) router.replace("/login");
    else if (session.role === "Pro") router.replace("/pro");
  }, [isLoading, session, router]);

  if (isLoading || !session || session.role === "Pro") return <FullPageLoader />;

  return (
    <DataProvider>
      <ConnectionBanner />
      <AppShell>
        <Suspense fallback={<FullPageLoader />}>{children}</Suspense>
      </AppShell>
    </DataProvider>
  );
}
