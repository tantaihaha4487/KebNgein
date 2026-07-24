import Link from "next/link";
import type { Session } from "next-auth";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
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
    <header className="flex flex-col gap-2 border-b bg-card px-4 py-3">
      <div className="flex items-center justify-between gap-3">
        <span className="flex items-center gap-2 font-semibold">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary text-sm font-bold text-primary-foreground">
            ฿
          </span>
          {title}
        </span>
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-2">
            <Avatar size="sm">
              {user.image && <AvatarImage src={user.image} alt={displayName} />}
              <AvatarFallback>{displayName.slice(0, 1).toUpperCase()}</AvatarFallback>
            </Avatar>
            <span className="hidden text-sm font-medium sm:inline">{displayName}</span>
          </div>
          <form
            action={async () => {
              "use server";
              await signOut({ redirectTo: "/" });
            }}
          >
            <Button type="submit" variant="ghost" size="sm">
              ออกจากระบบ
            </Button>
          </form>
        </div>
      </div>
      {navItems && navItems.length > 0 && (
        <nav className="flex gap-4 overflow-x-auto text-sm">
          {navItems.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className="whitespace-nowrap text-muted-foreground hover:text-foreground"
            >
              {item.label}
            </Link>
          ))}
        </nav>
      )}
    </header>
  );
}
