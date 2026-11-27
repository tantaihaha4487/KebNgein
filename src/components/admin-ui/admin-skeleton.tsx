import { adminUiAdminSkeletonMessages as messages } from "@/i18n/messages/th/admin/admin-ui";

import { Skeleton } from "@/components/ui/skeleton";

function HeaderSkeleton() {
  return (
    <div className="flex flex-col gap-4">
      <Skeleton className="h-8 w-36" />
      <div className="flex flex-col gap-3 @2xl/page:flex-row @2xl/page:items-end @2xl/page:justify-between">
        <div className="flex flex-col gap-2">
          <Skeleton className="h-8 w-64 max-w-full" />
          <Skeleton className="h-5 w-80 max-w-full" />
        </div>
        <Skeleton className="h-11 w-40" />
      </div>
    </div>
  );
}

function PanelSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <div className="overflow-hidden rounded-md border border-border bg-card">
      <div className="border-b border-border px-4 py-4 sm:px-6"><Skeleton className="h-6 w-44" /></div>
      <div className="divide-y divide-border">
        {Array.from({ length: rows }, (_, index) => (
          <div key={index} className="flex min-h-14 items-center justify-between gap-4 px-4 py-3 sm:px-6">
            <Skeleton className="h-5 w-48 max-w-[60%]" />
            <Skeleton className="h-5 w-24" />
          </div>
        ))}
      </div>
    </div>
  );
}

export function AdminSkeleton({ variant }: { variant: "overview" | "dashboard" | "table" | "detail" | "form" | "wide-form" }) {
  const widthClass = variant === "form" ? "max-w-3xl" : "max-w-6xl";

  return (
    <main className={`@container/page mx-auto flex w-full min-w-0 ${widthClass} flex-1 flex-col gap-6 px-4 py-6 sm:px-6 lg:px-8 lg:py-8`} aria-busy="true">
      <span className="sr-only">{messages.loading}</span>
      <HeaderSkeleton />
      {variant === "overview" && <><PanelSkeleton rows={3} /><PanelSkeleton rows={5} /></>}
      {variant === "dashboard" && <><Skeleton className="h-40 w-full rounded-md" /><div className="grid gap-6 @4xl/page:grid-cols-2"><PanelSkeleton rows={4} /><PanelSkeleton rows={4} /></div></>}
      {variant === "table" && <PanelSkeleton rows={8} />}
      {variant === "detail" && <div className="grid gap-6 @4xl/page:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]"><PanelSkeleton rows={8} /><PanelSkeleton rows={6} /></div>}
      {variant === "form" && <div className="flex w-full flex-col gap-6"><PanelSkeleton rows={4} /><PanelSkeleton rows={3} /></div>}
      {variant === "wide-form" && <div className="grid w-full min-w-0 gap-6 @4xl/page:grid-cols-[minmax(0,1fr)_20rem]"><PanelSkeleton rows={6} /><PanelSkeleton rows={4} /></div>}
    </main>
  );
}
