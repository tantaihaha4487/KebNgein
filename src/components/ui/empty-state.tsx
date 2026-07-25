import type { LucideIcon } from "lucide-react"

import { cn } from "@/lib/utils"

/**
 * A shared empty state.
 *
 * An empty list is ambiguous — the user can't tell "nothing here yet" from "something
 * broke". A muted icon plus a plain sentence resolves that in one glance, and an optional
 * action turns a dead end into the next step.
 */
function EmptyState({
  icon: Icon,
  title,
  description,
  action,
  className,
}: {
  icon?: LucideIcon
  title: string
  description?: string
  action?: React.ReactNode
  className?: string
}) {
  return (
    <div
      data-slot="empty-state"
      className={cn(
        "flex flex-col items-center justify-center gap-3 rounded-md px-6 py-10 text-center",
        className
      )}
    >
      {Icon && (
        <span className="flex size-12 items-center justify-center rounded-full bg-secondary text-subtle-foreground">
          <Icon className="size-5" aria-hidden />
        </span>
      )}
      <div className="flex flex-col gap-1">
        <p className="font-heading text-h4 text-foreground">{title}</p>
        {description && (
          <p className="max-w-xs text-body-sm text-subtle-foreground">{description}</p>
        )}
      </div>
      {action && <div className="mt-1">{action}</div>}
    </div>
  )
}

export { EmptyState }
