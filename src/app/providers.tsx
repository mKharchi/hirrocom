"use client";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { RouteLoader } from "./components/route-loader";

const startNavigationContext = createContext<() => void>(() => {});

type PendingNavigation = {
  sourcePath: string;
  startedAt: number;
};

export function useStartNavigation() {
  return useContext(startNavigationContext);
}

function makeQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        // Don't retry on auth/validation errors
        retry: (failureCount, error) => {
          if (error instanceof Error && "status" in error) {
            const status = (error as Error & { status: number }).status;
            if (status === 401 || status === 403 || status === 422) return false;
          }
          return failureCount < 2;
        },
        refetchOnWindowFocus: true,
        refetchOnReconnect: true,
      },
    },
  });
}

let browserQueryClient: QueryClient | undefined;

function getQueryClient() {
  if (typeof window === "undefined") {
    // Server: always make a new client
    return makeQueryClient();
  }
  // Browser: reuse the same client across renders
  if (!browserQueryClient) browserQueryClient = makeQueryClient();
  return browserQueryClient;
}

export function Providers({ children }: { children: React.ReactNode }) {
  const [queryClient] = useState(() => getQueryClient());
  const pathname = usePathname();
  const [pendingNavigation, setPendingNavigation] =
    useState<PendingNavigation | null>(null);
  const startNavigation = useCallback(() => {
    setPendingNavigation({ sourcePath: pathname, startedAt: Date.now() });
  }, [pathname]);

  useEffect(() => {
    if (!pendingNavigation || pathname === pendingNavigation.sourcePath) return;

    const remaining = Math.max(
      0,
      250 - (Date.now() - pendingNavigation.startedAt)
    );
    const timeout = window.setTimeout(() => setPendingNavigation(null), remaining);
    return () => window.clearTimeout(timeout);
  }, [pathname, pendingNavigation]);

  return (
    <startNavigationContext.Provider value={startNavigation}>
      <QueryClientProvider client={queryClient}>
        {children}
        {pendingNavigation ? <RouteLoader overlay /> : null}
      </QueryClientProvider>
    </startNavigationContext.Provider>
  );
}

/** Call this on logout to clear all authenticated cached data. */
export function clearQueryCache() {
  if (typeof window !== "undefined" && browserQueryClient) {
    browserQueryClient.clear();
  }
}
