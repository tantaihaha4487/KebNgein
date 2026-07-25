import Link from "next/link";
import type { Session } from "next-auth";
import { LogOutIcon } from "lucide-react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { NavLinks } from "@/components/nav/nav-links";
import { signOut } from "@/auth";

export function TopNav({
  title,
  user,
  navItems,
}: {
  title: string;
  user: Session["user"];
  navItems?: { href: string; label: string }[];
}) {
  const displayName = user.name ?? user.email ?? "";

  return (
    <header className="sticky top-0 z-40 flex flex-col border-b border-border bg-card/95 backdrop-blur supports-[backdrop-filter]:bg-card/80">
      <div className="mx-auto flex w-full max-w-6xl items-center justify-between gap-3 px-4 py-3">
        <Link
          href={navItems ? "/admin" : "/dashboard"}
          className="flex items-center gap-2.5 rounded-md outline-none focus-visible:ring-3 focus-visible:ring-ring/25"
        >
          <span className="flex size-9 items-center justify-center rounded-md bg-primary font-heading text-base font-bold text-primary-foreground">
            ฿
          </span>
          <span className="font-heading text-h4 text-foreground">{title}</span>
        </Link>
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-2">
            <Avatar size="sm">
              {user.image && <AvatarImage src={user.image} alt={displayName} />}
              <AvatarFallback>{displayName.slice(0, 1).toUpperCase()}</AvatarFallback>
            </Avatar>
            <span className="hidden max-w-40 truncate text-body-sm font-medium text-foreground sm:inline">
              {displayName}
            </span>
          </div>
          <form
            action={async () => {
              "use server";
              await signOut({ redirectTo: "/" });
            }}
          >
            {/* Compact on desktop, but never below the 44px touch target on a phone —
                where it collapses to an icon and is the easiest thing to mis-tap. */}
            <Button
              type="submit"
              variant="ghost"
              size="sm"
              className="size-11 px-0 sm:size-auto sm:px-3.5"
            >
              <LogOutIcon aria-hidden />
              <span className="hidden sm:inline">ออกจากระบบ</span>
              <span className="sr-only sm:hidden">ออกจากระบบ</span>
            </Button>
          </form>
        </div>
      </div>
      {navItems && navItems.length > 0 && (
        <div className="mx-auto w-full max-w-6xl px-4">
          <NavLinks items={navItems} />
        </div>
      )}
    </header>
  );
}
