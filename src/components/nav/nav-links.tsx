"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { m } from "motion/react";
import { Badge } from "@/components/ui/badge";
import { SPRING } from "@/lib/motion";
import { cn } from "@/lib/utils";

export type NavItem = {
  href: string;
  label: string;
  /** Count of items waiting on the admin at this route. Rendered as a chip; 0/undefined renders nothing. */
  badge?: number;
  /** What the badge counts, e.g. "รายการรอตรวจสอบ" — announced to screen readers so the digit means something. */
  badgeLabel?: string;
};

/**
 * Admin nav with an active-route indicator.
 *
 * The nav previously had none — nine identical grey links in a horizontally scrolling row,
 * leaving the user to remember where they were. The `layoutId` underline is one shared
 * element that slides between items, so the eye tracks the move instead of hunting for
 * which link changed colour.
 *
 * A badge is for work waiting on the admin, not for inventory — the whole point is that it
 * is rare enough to be worth looking at. It carries the amber of the `pending` status chip
 * and disappears entirely at zero rather than rendering a "0".
 */
export function NavLinks({ items }: { items: NavItem[] }) {
  const pathname = usePathname();

  // Longest matching prefix wins, so /admin/collections/new highlights "รายการเก็บเงิน"
  // rather than also matching the /admin root.
  const activeHref = items
    .filter((item) => pathname === item.href || pathname.startsWith(`${item.href}/`))
    .sort((a, b) => b.href.length - a.href.length)[0]?.href;

  return (
    <nav className="-mb-px flex gap-1 overflow-x-auto no-scrollbar" aria-label="เมนูแอดมิน">
      {items.map((item) => {
        const isActive = item.href === activeHref;
        const showBadge = Boolean(item.badge && item.badge > 0);
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={isActive ? "page" : undefined}
            aria-label={
              showBadge
                ? `${item.label} (${item.badge} ${item.badgeLabel ?? "รายการรอดำเนินการ"})`
                : undefined
            }
            className={cn(
              "relative flex shrink-0 items-center gap-1.5 rounded-t-md px-3 py-3 text-body-sm whitespace-nowrap transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/25",
              isActive
                ? "font-medium text-foreground"
                : "text-subtle-foreground hover:text-foreground"
            )}
          >
            {item.label}
            {showBadge && (
              <Badge variant="warning" className="px-2 tabular-nums" aria-hidden>
                {item.badge}
              </Badge>
            )}
            {isActive && (
              <m.span
                layoutId="nav-active-underline"
                className="absolute inset-x-2 -bottom-px h-0.5 rounded-full bg-primary"
                transition={SPRING}
              />
            )}
          </Link>
        );
      })}
    </nav>
  );
}
