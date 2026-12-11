"use client";

import { createContext, useCallback, useMemo, type ReactNode } from "react";
import useSWR from "swr";
import { api, fetcher } from "@/lib/api";
import type { SessionInfo, UserRole } from "@/lib/types";

type AuthContextType = {
  session: SessionInfo | null;
  userRole: UserRole;
  displayName: string;
  isAuthenticated: boolean;
  isLoading: boolean;
  refresh: () => Promise<unknown>;
  logout: () => Promise<void>;
};

export const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const { data, isLoading, mutate } = useSWR<{ session: SessionInfo | null }>("/api/auth/me", fetcher, {
    revalidateOnFocus: false,
    shouldRetryOnError: false,
  });

  const logout = useCallback(async () => {
    await api.post("/api/auth/logout").catch(() => undefined);
    await mutate({ session: null }, { revalidate: false });
    window.location.href = "/login";
  }, [mutate]);

  const value = useMemo<AuthContextType>(() => {
    const session = data?.session ?? null;
    return {
      session,
      userRole: session?.role ?? "Magasin",
      displayName: session?.displayName ?? "",
      isAuthenticated: !!session,
      isLoading,
      refresh: () => mutate(),
      logout,
    };
  }, [data, isLoading, mutate, logout]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
