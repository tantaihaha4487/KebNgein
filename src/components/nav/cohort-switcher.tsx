"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronDownIcon, Layers3Icon } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { rewriteCohortSwitchPath } from "@/components/nav/cohort-switcher-path";

export type CohortSwitcherOption = {
  cohortCode: string;
  label: string;
  status: "active" | "archived";
};

export function CohortSwitcher({ cohorts }: { cohorts: CohortSwitcherOption[] }) {
  const pathname = usePathname();
  const segments = pathname.split("/").filter(Boolean);
  const currentCode = segments[0] === "admin" && /^\d{2}$/.test(segments[1] ?? "")
    ? segments[1]
    : null;
  const currentLabel = cohorts.find((cohort) => cohort.cohortCode === currentCode)?.label ?? "ทุกรุ่น";
  const activeCohorts = cohorts.filter((cohort) => cohort.status === "active");
  const archivedCohorts = cohorts.filter((cohort) => cohort.status === "archived");

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={<Button variant="outline" className="min-h-11 min-w-11 gap-1 px-2 sm:px-3" />}
        aria-label={`เลือกรุ่นเรียน ปัจจุบัน ${currentLabel}`}
      >
        <Layers3Icon aria-hidden className="size-4 shrink-0" />
        <span className="hidden max-w-32 truncate text-body-sm sm:inline">{currentLabel}</span>
        <ChevronDownIcon aria-hidden className="size-4 shrink-0" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-72">
        <DropdownMenuItem
          render={<Link href="/admin" />}
          aria-current={currentCode === null ? "page" : undefined}
          className="min-h-11 px-3 text-body-sm"
        >
          ทุกรุ่น
        </DropdownMenuItem>
        {activeCohorts.length > 0 && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <DropdownMenuLabel>รุ่นที่กำลังใช้งาน</DropdownMenuLabel>
              {activeCohorts.map((cohort) => (
                <DropdownMenuItem
                  key={cohort.cohortCode}
                  render={<Link href={rewriteCohortSwitchPath(pathname, cohort.cohortCode)} />}
                  aria-current={cohort.cohortCode === currentCode ? "page" : undefined}
                  className="min-h-11 px-3 text-body-sm"
                >
                  {cohort.label}
                </DropdownMenuItem>
              ))}
            </DropdownMenuGroup>
          </>
        )}
        {archivedCohorts.length > 0 && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <DropdownMenuLabel className="text-subtle-foreground">รุ่นที่เก็บถาวร</DropdownMenuLabel>
              {archivedCohorts.map((cohort) => (
                <DropdownMenuItem
                  key={cohort.cohortCode}
                  render={<Link href={rewriteCohortSwitchPath(pathname, cohort.cohortCode)} />}
                  aria-current={cohort.cohortCode === currentCode ? "page" : undefined}
                  className="min-h-11 px-3 text-body-sm text-subtle-foreground"
                >
                  {cohort.label}
                </DropdownMenuItem>
              ))}
            </DropdownMenuGroup>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
