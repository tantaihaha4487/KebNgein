"use client";

import { useState, type ReactNode } from "react";
import { ChevronDownIcon } from "lucide-react";
import { Button } from "@/components/ui/button";

export function MobileChartsDisclosure({ children }: { children: ReactNode }) {
  const [expanded, setExpanded] = useState(false);

  return (
    <div className="grid gap-4">
      <Button
        type="button"
        variant="outline"
        className="min-h-11 w-full justify-between lg:hidden"
        aria-expanded={expanded}
        aria-controls="admin-dashboard-charts"
        onClick={() => setExpanded((current) => !current)}
      >
        {expanded ? "ซ่อนกราฟและตารางข้อมูล" : "แสดงกราฟและตารางข้อมูล"}
        <ChevronDownIcon aria-hidden className={`size-4 transition-transform ${expanded ? "rotate-180" : ""}`} />
      </Button>
      <section
        id="admin-dashboard-charts"
        aria-label="กราฟและข้อมูลการเก็บเงิน"
        className={expanded ? "grid gap-6 @4xl/page:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]" : "hidden gap-6 lg:grid @4xl/page:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]"}
      >
        {children}
      </section>
    </div>
  );
}
