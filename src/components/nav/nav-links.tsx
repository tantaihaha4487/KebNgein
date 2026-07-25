"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { m } from "motion/react";
import { SPRING } from "@/lib/motion";
import { cn } from "@/lib/utils";

/**
 * Admin nav with an active-route indicator.
 *
 * The nav previously had none — nine identical grey links in a horizontally scrolling row,
 * leaving the user to remember where they were. The `layoutId` underline is one shared
 * element that slides between items, so the eye tracks the move instead of hunting for
 * which link changed colour.
 */
export function NavLinks({ items }: { items: { href: string; label: string }[] }) {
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
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={isActive ? "page" : undefined}
            className={cn(
              "relative flex shrink-0 items-center rounded-t-md px-3 py-3 text-body-sm whitespace-nowrap transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/25",
              isActive
                ? "font-medium text-foreground"
                : "text-subtle-foreground hover:text-foreground"
            )}
          >
            {item.label}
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
