"use client";

import { navNavLinksMessages as messages } from "@/i18n/messages/th/admin/nav";
import { formatMessage } from "@/i18n/format-message";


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
import { resolveActiveItem, type NavItem } from "@/components/nav/nav-active";

export type { NavItem } from "@/components/nav/nav-active";

export function NavLinks({
  items: allItems,
  label = messages.text,
  mobilePrimaryHref,
  mobileLayout = "dropdown",
}: {
  items: NavItem[];
  label?: string;
  mobilePrimaryHref?: string;
  mobileLayout?: "dropdown" | "links";
}) {
  const pathname = usePathname();
  const items = allItems.filter((item) => item.hideOnPath !== pathname);
  const activeItem = resolveActiveItem(items, pathname);
  const pendingCount = items.reduce((total, item) => total + (item.badge ?? 0), 0);
  const mobilePrimaryItem = items.find((item) => item.href === mobilePrimaryHref);

  function itemLabel(item: NavItem) {
    return item.badge && item.badge > 0
      ? `${item.label} (${item.badge} ${item.badgeLabel ?? messages.text2})`
      : item.label;
  }

  return (
    <nav aria-label={label}>
      <div className={cn(
        mobileLayout === "links" ? "hidden" : "pb-3 lg:hidden",
        mobilePrimaryItem && activeItem?.href !== mobilePrimaryItem.href && "grid grid-cols-[minmax(0,1fr)_minmax(7rem,auto)] gap-2"
      )}>
        {mobilePrimaryItem && activeItem?.href !== mobilePrimaryItem.href && (
          <Link
            href={mobilePrimaryItem.href}
            aria-label={itemLabel(mobilePrimaryItem)}
            className={buttonVariants({
              variant: "outline",
              className: "w-full min-w-0 justify-between gap-2 px-3 whitespace-nowrap",
            })}
          >
            <span className="min-w-0 flex-1 truncate whitespace-nowrap">{mobilePrimaryItem.label}</span>
            {Boolean(mobilePrimaryItem.badge && mobilePrimaryItem.badge > 0) && (
              <Badge variant="warning" aria-hidden>{mobilePrimaryItem.badge}</Badge>
            )}
          </Link>
        )}
        <DropdownMenu>
          <DropdownMenuTrigger
            render={<Button variant="outline" className="w-full min-w-0 justify-between" />}
            aria-label={`${label}: ${activeItem?.label ?? messages.selectAriaLabel}${pendingCount > 0 ? formatMessage(messages.ariaLabel, { pendingCount: `${pendingCount}` }) : ""}`}
          >
            <span className="flex min-w-0 flex-1 items-center gap-2 whitespace-nowrap">
              <MenuIcon aria-hidden />
              <span className="min-w-0 flex-1 truncate whitespace-nowrap">{activeItem?.label ?? messages.selectAriaLabel}</span>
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
                className={cn("min-h-11 min-w-0 gap-2 px-3 text-body-sm whitespace-nowrap", item.href === activeItem?.href && "bg-secondary font-medium")}
              >
                <span className="min-w-0 flex-1 truncate whitespace-nowrap">{item.label}</span>
                {Boolean(item.badge && item.badge > 0) && <Badge variant="warning" aria-hidden>{item.badge}</Badge>}
                {item.href === activeItem?.href && <CheckIcon aria-hidden />}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      <div className={cn("-mb-px flex-wrap gap-1", mobileLayout === "links" ? "flex" : "hidden lg:flex")}>
        {items.map((item) => {
          const isActive = item.href === activeItem?.href;
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={isActive ? "page" : undefined}
              aria-label={itemLabel(item)}
              className={cn(
                "relative flex min-h-11 items-center gap-1.5 rounded-t-md px-3 py-3 text-body-sm whitespace-nowrap transition-colors duration-150 outline-none focus-visible:ring-3 focus-visible:ring-ring",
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
