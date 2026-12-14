"use client";

import Link from "next/link";
import { ChevronDownIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useHydrated } from "@/lib/use-hydrated";

export function AccountMenu({ href, label, menuLabel, children }: {
  href: string;
  label: string;
  menuLabel: string;
  children: React.ReactNode;
}) {
  // The server HTML shows this button before React can open the menu; a click then is lost (#48).
  const ready = useHydrated();

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={menuLabel}
        disabled={!ready}
        render={<Button variant="ghost" size="sm" className="min-h-11 px-2" />}
      >
        {children}
        <ChevronDownIcon aria-hidden />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem render={<Link href={href} />} className="min-h-11 px-3">
          {label}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
