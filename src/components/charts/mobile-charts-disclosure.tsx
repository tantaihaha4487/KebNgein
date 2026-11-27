"use client";

import { chartsMobileChartsDisclosureMessages as messages } from "@/i18n/messages/th/admin/charts";


import { useEffect, useState, type ReactNode } from "react";
import { ChevronDownIcon } from "lucide-react";
import { Button } from "@/components/ui/button";

const DESKTOP_QUERY = "(min-width: 1024px)";

export function MobileChartsDisclosure({ children }: { children: ReactNode }) {
  const [expanded, setExpanded] = useState(false);
  const [isDesktop, setIsDesktop] = useState(false);

  useEffect(() => {
    const mediaQuery = window.matchMedia(DESKTOP_QUERY);
    const updateDesktopState = () => setIsDesktop(mediaQuery.matches);

    updateDesktopState();
    mediaQuery.addEventListener("change", updateDesktopState);
    return () => mediaQuery.removeEventListener("change", updateDesktopState);
  }, []);

  const shouldRenderCharts = expanded || isDesktop;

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
        {expanded ? messages.text : messages.text2}
        <ChevronDownIcon aria-hidden className={`size-4 transition-transform ${expanded ? "rotate-180" : ""}`} />
      </Button>
      <section
        id="admin-dashboard-charts"
        aria-label={messages.ariaLabel}
        className={expanded ? "grid gap-6 @4xl/page:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]" : "hidden gap-6 lg:grid @4xl/page:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]"}
      >
        {shouldRenderCharts ? children : null}
      </section>
    </div>
  );
}
