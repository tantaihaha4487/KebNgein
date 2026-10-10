import { cn } from "@/lib/utils";

/** Keep the route shell stable; sections own their entrance motion. */
export function PageTransition({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <div id="main-content" tabIndex={-1} className={cn("flex min-w-0 flex-1 flex-col outline-none", className)}>
      {children}
    </div>
  );
}
