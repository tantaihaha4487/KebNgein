import { uiPageSkeletonMessages as messages } from "@/i18n/messages/th/common/ui";

import { Skeleton } from "@/components/ui/skeleton"

/**
 * Loading placeholders.
 *
 * The silhouette deliberately matches the real page — heading, then cards of roughly the
 * right height. A skeleton that mirrors the layout reads as "this is loading"; a row of
 * generic grey bars reads as "something is broken", and then the real content arriving
 * causes a jarring reflow instead of a swap.
 */
function CardSkeleton({ rows = 3 }: { rows?: number }) {
  return (
    <div className="flex flex-col gap-4 rounded-md border border-border bg-card p-6">
      <div className="flex flex-col gap-2">
        <Skeleton className="h-5 w-40" />
        <Skeleton className="h-4 w-56" />
      </div>
      <div className="flex flex-col gap-2">
        {Array.from({ length: rows }).map((_, i) => (
          <Skeleton key={i} className="h-14 w-full" />
        ))}
      </div>
    </div>
  )
}

function PageSkeleton({
  cards = 3,
  maxWidth = "max-w-3xl",
}: {
  cards?: number
  maxWidth?: string
}) {
  return (
    <main
      className={`mx-auto flex w-full ${maxWidth} flex-1 flex-col gap-6 px-4 py-8`}
      aria-busy="true"
      aria-live="polite"
    >
      <span className="sr-only">{messages.loading}</span>
      <div className="flex flex-col gap-2">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-4 w-64" />
      </div>
      {Array.from({ length: cards }).map((_, i) => (
        <CardSkeleton key={i} rows={i === 0 ? 2 : 3} />
      ))}
    </main>
  )
}

export { CardSkeleton, PageSkeleton }
