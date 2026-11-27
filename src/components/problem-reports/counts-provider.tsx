"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import type { ReportCounts } from "@/lib/problem-reports/contract";

const ReportCountsContext = createContext<ReportCounts | null>(null);
export function useReportCounts() {
  return useContext(ReportCountsContext);
}

export const REPORT_UPDATED_EVENT = "kebngein:problem-report-updated";

export function ReportCountsProvider({ initial, children }: { initial: ReportCounts; children: ReactNode }) {
  const pathname = usePathname();
  const [liveCounts, setLiveCounts] = useState<ReportCounts | null>(null);

  useEffect(() => {
    let controller: AbortController | undefined;
    async function refresh() {
      if (document.visibilityState !== "visible") return;
      controller?.abort();
      const request = new AbortController();
      controller = request;
      try {
        const response = await fetch("/api/admin/system/problem-reports/counts", {
          cache: "no-store",
          signal: request.signal,
        });
        if (!response.ok) return;
        const data = await response.json() as ReportCounts;
        if (!request.signal.aborted) setLiveCounts(data);
      } catch {
        // Keep the last confirmed count until the next successful refresh.
      }
    }

    void refresh();
    const timer = window.setInterval(refresh, 30_000);
    window.addEventListener("focus", refresh);
    window.addEventListener(REPORT_UPDATED_EVENT, refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      controller?.abort();
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
      window.removeEventListener(REPORT_UPDATED_EVENT, refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [pathname]);

  return <ReportCountsContext.Provider value={liveCounts ?? initial}>{children}</ReportCountsContext.Provider>;
}
