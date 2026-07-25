import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

export type MemberTab = "members" | "pending";

/**
 * Tab bar for the merged สมาชิก page.
 *
 * Links, not a client `<Tabs>`: the two tabs render different columns from different
 * queries, and `?tab=` has to stay truthful because the dashboard tile and four API
 * redirects deep-link into a specific tab. Server-rendered also means the counts are
 * re-read on every switch instead of going stale behind client state.
 *
 * Only the pending count is allowed to shout. A waiting request is work the admin owes
 * someone, so it gets the same amber the `pending` user-status chip uses; the member
 * count is just inventory and stays muted. Colouring both would make neither mean
 * anything — the same rule the dashboard tiles follow.
 */
export function MemberTabs({
  active,
  memberCount,
  pendingCount,
}: {
  active: MemberTab;
  memberCount: number;
  pendingCount: number;
}) {
  const tabs: { value: MemberTab; label: string; count: number; urgent: boolean }[] = [
    { value: "members", label: "สมาชิก", count: memberCount, urgent: false },
    { value: "pending", label: "รอตรวจสอบ", count: pendingCount, urgent: pendingCount > 0 },
  ];

  return (
    // Styled as tabs, but announced as what it actually is: navigation between two URLs.
    // `role="tablist"` would promise arrow-key traversal and a linked tabpanel that a pair
    // of plain links can't deliver.
    <nav aria-label="มุมมองสมาชิก" className="flex gap-1 self-start rounded-md bg-secondary p-1">
      {tabs.map((tab) => {
        const isActive = tab.value === active;
        return (
          <Link
            key={tab.value}
            href={`/admin/members?tab=${tab.value}`}
            aria-current={isActive ? "page" : undefined}
            className={cn(
              // 44px tall — this is the primary control on the page and the easiest thing
              // to mis-tap on a phone.
              "flex min-h-11 shrink-0 items-center gap-2 rounded-sm px-4 text-body-sm whitespace-nowrap transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/25",
              isActive
                ? "bg-card font-medium text-foreground shadow-sm"
                : "text-subtle-foreground hover:text-foreground"
            )}
          >
            {tab.label}
            {tab.urgent ? (
              <Badge variant="warning" className="px-2 tabular-nums">
                {tab.count}
              </Badge>
            ) : (
              <span className="text-caption text-subtle-foreground tabular-nums">{tab.count}</span>
            )}
          </Link>
        );
      })}
    </nav>
  );
}
