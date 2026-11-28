"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { adminReportsPath, REPORT_OPEN_STATUSES } from "@/lib/problem-reports/contract";
import { problemReportMessages as messages } from "@/i18n/messages/th/common/problem-reports";
import { useReportCounts } from "./counts-provider";

export function ReportDashboardCard() {
  const counts = useReportCounts();
  if (!counts) return null;
  const items = [
    { status: "open", label: messages.totalOpen, count: counts.open },
    ...REPORT_OPEN_STATUSES.map((status) => ({ status, label: messages.statuses[status], count: counts[status] })),
  ];

  return (
    <Card>
      <CardHeader><CardTitle>{messages.dashboardTitle}</CardTitle></CardHeader>
      <CardContent className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {items.map(({ status, label, count }) => (
          <Link
            key={status}
            href={`${adminReportsPath}?status=${status}`}
            className="flex min-h-11 min-w-0 flex-col gap-1 rounded-md border border-border p-3 text-body-sm outline-none hover:bg-secondary/60 focus-visible:ring-3 focus-visible:ring-ring"
          >
            <span className="text-subtle-foreground">{label}</span>
            <span className="font-heading text-h4 tabular-nums">{count.toLocaleString("th-TH")}</span>
          </Link>
        ))}
      </CardContent>
    </Card>
  );
}

export function WhenNoOpenReports({ children }: { children: ReactNode }) {
  return useReportCounts()?.open ? null : children;
}
