import Link from "next/link";
import { ChevronLeftIcon } from "lucide-react";
import { ArchivedCohortBanner } from "@/components/cohort/archived-cohort-banner";
import { ScopeChip } from "@/components/admin-ui/scope-chip";
import type { AdminScope } from "@/components/admin-ui/scope";
import { cn } from "@/lib/utils";

type AdminCrumb = { href: string; label: string };

export function AdminPageHeader({
  scope,
  crumbs = [],
  title,
  description,
  meta,
  actions,
  className,
}: {
  scope: AdminScope;
  crumbs?: AdminCrumb[];
  title: React.ReactNode;
  description?: React.ReactNode;
  meta?: React.ReactNode;
  actions?: React.ReactNode;
  className?: string;
}) {
  return (
    <>
      <header className={cn("flex min-w-0 flex-col gap-4", className)}>
        {/* Crumbs are ancestors (ทุกรุ่น › รุ่น 60, รายการข้ามรุ่น › …). System pages skip the chip: the top bar already names the scope. */}
        {(scope.kind === "cohort" || crumbs.length > 0) && (
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            {crumbs.map((crumb, index) => (
              <span key={`${crumb.href}:${crumb.label}`} className="flex min-w-0 items-center gap-2">
                <CrumbLink crumb={crumb} back={scope.kind !== "cohort" && index === crumbs.length - 1} />
                {(scope.kind === "cohort" || index < crumbs.length - 1) && <span aria-hidden="true" className="text-subtle-foreground">›</span>}
              </span>
            ))}
            {scope.kind === "cohort" && <ScopeChip scope={scope} />}
          </div>
        )}
        <div className="grid items-end gap-4 @2xl/page:grid-cols-[minmax(0,1fr)_auto]">
          <div className="min-w-0">
            <h1 className="font-heading text-h2 text-foreground">{title}</h1>
            {description && <p className="mt-1 text-body-sm text-subtle-foreground">{description}</p>}
            {meta && <div className="mt-3 flex flex-wrap items-center gap-2">{meta}</div>}
          </div>
          {actions && (
            <div className="flex min-w-0 flex-col gap-2 @2xl/page:flex-row @2xl/page:flex-wrap @2xl/page:justify-end [&>*]:w-full @2xl/page:[&>*]:w-auto">
              {actions}
            </div>
          )}
        </div>
      </header>
      {scope.kind === "cohort" && <ArchivedCohortBanner status={scope.status} />}
    </>
  );
}

function CrumbLink({ crumb, back = false }: { crumb: AdminCrumb; back?: boolean }) {
  return (
    <Link
      href={crumb.href}
      className="inline-flex min-h-11 max-w-full items-center rounded-md py-2 text-caption text-subtle-foreground underline-offset-4 hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/25"
    >
      {back && <ChevronLeftIcon aria-hidden className="mr-1 size-3.5 shrink-0" />}
      <span className="truncate">{crumb.label}</span>
    </Link>
  );
}
