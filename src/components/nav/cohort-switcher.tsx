"use client";

import { navCohortSwitcherMessages as messages } from "@/i18n/messages/th/admin/nav";


import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronDownIcon, Layers3Icon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CohortMonogram } from "@/components/admin-ui/cohort-monogram";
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
import { cohortNameWithoutCode } from "@/lib/cohorts/label";

const COHORT_MENU_ITEM_FOCUS = "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";

export type CohortSwitcherOption = {
  cohortCode: string;
  label: string;
  status: "active" | "archived";
};

export function CohortSwitcher({
  cohorts,
}: {
  cohorts: CohortSwitcherOption[];
}) {
  const pathname = usePathname();
  const segments = pathname.split("/").filter(Boolean);
  const currentCode = segments[0] === "admin" && /^\d{2}$/.test(segments[1] ?? "")
    ? segments[1]
    : null;
  const currentLabel = cohorts.find((cohort) => cohort.cohortCode === currentCode)?.label ?? messages.currentLabel;
  const currentCohort = cohorts.find((cohort) => cohort.cohortCode === currentCode);
  const currentName = currentCohort
    ? cohortNameWithoutCode(currentCohort.cohortCode, currentCohort.label)
    : currentLabel;
  const activeCohorts = cohorts.filter((cohort) => cohort.status === "active");
  const archivedCohorts = cohorts.filter((cohort) => cohort.status === "archived");

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={<Button variant="outline" className="min-h-11 min-w-0 gap-2 px-2 sm:px-3" />}
      >
        {currentCohort ? (
          <CohortMonogram code={currentCohort.cohortCode} status={currentCohort.status} size="sm" />
        ) : (
          <span aria-hidden="true" className="inline-flex size-6 shrink-0 items-center justify-center rounded-sm bg-secondary text-foreground">
            <Layers3Icon className="size-3.5" />
          </span>
        )}
        <span className="hidden min-w-0 max-w-56 truncate text-body-sm font-medium sm:inline">
          {/* The monogram shows the code visually; screen readers still need "รุ่น NN" first. */}
          {currentCohort && <span className="sr-only">{messages.cohort}{currentCohort.cohortCode} · </span>}
          {currentName}
          {currentCohort?.status === "archived" && <span className="sr-only">{messages.copy}</span>}
        </span>
        {currentCohort && <span className="sr-only sm:hidden">{currentLabel}</span>}
        {!currentCohort && <span className="text-body-sm font-medium sm:hidden">{messages.currentLabel}</span>}
        <span className="sr-only">{messages.copy2}</span>
        <ChevronDownIcon aria-hidden className="size-4 shrink-0 text-subtle-foreground" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-72 max-w-[calc(100vw-2rem)]">
        <DropdownMenuItem
          render={<Link href="/admin" />}
          aria-current={currentCode === null ? "page" : undefined}
          className={`min-h-11 px-3 text-body-sm ${COHORT_MENU_ITEM_FOCUS}`}
        >{messages.currentLabel}</DropdownMenuItem>
        {activeCohorts.length > 0 && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <DropdownMenuLabel>{messages.copy3}</DropdownMenuLabel>
              {activeCohorts.map((cohort) => (
                <DropdownMenuItem
                  key={cohort.cohortCode}
                  render={<Link href={rewriteCohortSwitchPath(pathname, cohort.cohortCode)} />}
                  aria-label={cohort.label}
                  aria-current={cohort.cohortCode === currentCode ? "page" : undefined}
                  className={`min-h-11 gap-2 px-3 text-body-sm ${COHORT_MENU_ITEM_FOCUS}`}
                >
                  <CohortMonogram code={cohort.cohortCode} status={cohort.status} size="sm" />
                  <span className="min-w-0 truncate">{cohortNameWithoutCode(cohort.cohortCode, cohort.label)}</span>
                </DropdownMenuItem>
              ))}
            </DropdownMenuGroup>
          </>
        )}
        {archivedCohorts.length > 0 && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <DropdownMenuLabel className="text-subtle-foreground">{messages.copy4}</DropdownMenuLabel>
              {archivedCohorts.map((cohort) => (
                <DropdownMenuItem
                  key={cohort.cohortCode}
                  render={<Link href={rewriteCohortSwitchPath(pathname, cohort.cohortCode)} />}
                  aria-label={cohort.label}
                  aria-current={cohort.cohortCode === currentCode ? "page" : undefined}
                  className={`min-h-11 gap-2 px-3 text-body-sm text-subtle-foreground ${COHORT_MENU_ITEM_FOCUS}`}
                >
                  <CohortMonogram code={cohort.cohortCode} status={cohort.status} size="sm" />
                  <span className="min-w-0 truncate">{cohortNameWithoutCode(cohort.cohortCode, cohort.label)}</span>
                </DropdownMenuItem>
              ))}
            </DropdownMenuGroup>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
