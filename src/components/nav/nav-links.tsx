"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { CheckIcon, ChevronDownIcon, MenuIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

export type NavItem = {
  href: string;
  label: string;
  badge?: number;
  badgeLabel?: string;
  activePathPrefixes?: string[];
  exact?: boolean;
};

export function NavLinks({
  items,
  label = "เมนูแอดมิน",
  mobilePrimaryHref,
}: {
  items: NavItem[];
  label?: string;
  mobilePrimaryHref?: string;
}) {
  const pathname = usePathname();
  const activeItem = items
    .map((item) => {
      const matchingPathLength = [
        ...(item.exact ? [] : [item.href]),
        ...(item.activePathPrefixes ?? []),
      ]
        .filter((path) => pathname === path || pathname.startsWith(`${path}/`))
        .concat(item.exact && pathname === item.href ? [item.href] : [])
        .reduce((longest, path) => Math.max(longest, path.length), 0);
      return { item, matchingPathLength };
    })
    .filter(({ matchingPathLength }) => matchingPathLength > 0)
    .sort((a, b) => b.matchingPathLength - a.matchingPathLength)[0]?.item;
  const pendingCount = items.reduce((total, item) => total + (item.badge ?? 0), 0);
  const mobilePrimaryItem = items.find((item) => item.href === mobilePrimaryHref);

  function itemLabel(item: NavItem) {
    return item.badge && item.badge > 0
      ? `${item.label} (${item.badge} ${item.badgeLabel ?? "รายการรอดำเนินการ"})`
      : item.label;
  }

  return (
    <nav aria-label={label}>
      <div className={cn(
        "pb-3 lg:hidden",
        mobilePrimaryItem && activeItem?.href !== mobilePrimaryItem.href && "grid grid-cols-[minmax(0,1fr)_minmax(7rem,auto)] gap-2"
      )}>
        {mobilePrimaryItem && activeItem?.href !== mobilePrimaryItem.href && (
          <Link
            href={mobilePrimaryItem.href}
            aria-label={itemLabel(mobilePrimaryItem)}
            className={buttonVariants({
              variant: "outline",
              className: "w-full min-w-0 justify-between px-3",
            })}
          >
            <span className="truncate">{mobilePrimaryItem.label}</span>
            {Boolean(mobilePrimaryItem.badge && mobilePrimaryItem.badge > 0) && (
              <Badge variant="warning" aria-hidden>{mobilePrimaryItem.badge}</Badge>
            )}
          </Link>
        )}
        <DropdownMenu>
          <DropdownMenuTrigger
            render={<Button variant="outline" className="w-full min-w-0 justify-between" />}
            aria-label={`${label}: ${activeItem?.label ?? "เลือกหน้า"}${pendingCount > 0 ? ` (${pendingCount} รายการรอดำเนินการ)` : ""}`}
          >
            <span className="flex min-w-0 items-center gap-2">
              <MenuIcon aria-hidden />
              <span className="truncate">{activeItem?.label ?? "เลือกหน้า"}</span>
              {pendingCount > 0 && <Badge variant="warning" aria-hidden>{pendingCount}</Badge>}
            </span>
            <ChevronDownIcon aria-hidden />
          </DropdownMenuTrigger>
          <DropdownMenuContent className="min-w-64 p-2">
            {items.map((item) => (
              <DropdownMenuItem
                key={item.href}
                render={<Link href={item.href} />}
                aria-current={item.href === activeItem?.href ? "page" : undefined}
                aria-label={itemLabel(item)}
                className={cn("min-h-11 gap-2 px-3 text-body-sm", item.href === activeItem?.href && "bg-secondary font-medium")}
              >
                <span className="flex-1">{item.label}</span>
                {Boolean(item.badge && item.badge > 0) && <Badge variant="warning" aria-hidden>{item.badge}</Badge>}
                {item.href === activeItem?.href && <CheckIcon aria-hidden />}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      <div className="-mb-px hidden flex-wrap gap-1 lg:flex">
        {items.map((item) => {
          const isActive = item.href === activeItem?.href;
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={isActive ? "page" : undefined}
              aria-label={itemLabel(item)}
              className={cn(
                "relative flex min-h-11 items-center gap-1.5 rounded-t-md px-3 py-3 text-body-sm whitespace-nowrap transition-colors duration-150 outline-none focus-visible:ring-3 focus-visible:ring-ring/25",
                isActive ? "bg-secondary/60 font-medium text-foreground" : "text-subtle-foreground hover:bg-secondary/60 hover:text-foreground"
              )}
            >
              {item.label}
              {Boolean(item.badge && item.badge > 0) && <Badge variant="warning" className="px-2 tabular-nums" aria-hidden>{item.badge}</Badge>}
              {isActive && <span aria-hidden className="absolute inset-x-3 bottom-0 h-0.5 rounded-full bg-primary" />}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
