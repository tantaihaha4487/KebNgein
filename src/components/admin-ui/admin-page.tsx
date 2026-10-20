import { cn } from "@/lib/utils";

export function AdminPage({
  children,
  width = "wide",
  className,
}: {
  children: React.ReactNode;
  width?: "wide" | "form";
  className?: string;
}) {
  return (
    <main
      className={cn(
        "@container/page mx-auto flex w-full min-w-0 flex-1 flex-col gap-6 px-4 py-6 sm:px-6 lg:px-8 lg:py-8",
        width === "wide" ? "max-w-6xl" : "max-w-3xl",
        className,
      )}
    >
      {children}
    </main>
  );
}
