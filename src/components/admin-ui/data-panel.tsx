import { useId } from "react";
import { cn } from "@/lib/utils";

export function DataPanel({
  title,
  count,
  description,
  toolbar,
  actions,
  footer,
  children,
  id,
  elevated = false,
  className,
}: {
  title: React.ReactNode;
  count?: number;
  description?: React.ReactNode;
  toolbar?: React.ReactNode;
  actions?: React.ReactNode;
  footer?: React.ReactNode;
  children: React.ReactNode;
  id?: string;
  elevated?: boolean;
  className?: string;
}) {
  const generatedId = useId();
  const headingId = id ? `${id}-heading` : `data-panel-${generatedId}`;

  return (
    <section
      id={id}
      aria-labelledby={headingId}
      className={cn("min-w-0 overflow-hidden rounded-md bg-card", elevated ? "shadow-md" : "border border-border", className)}
    >
      <header className="flex flex-wrap items-center gap-3 px-4 py-4 sm:px-6">
        <div className="min-w-0">
          <h2 id={headingId} className="font-heading text-h3 text-foreground">
            {title}
            {count !== undefined && <>{" "}<span className="font-money text-body-sm font-medium text-subtle-foreground">({count.toLocaleString("th-TH")})</span></>}
          </h2>
          {description && <p className="mt-1 text-body-sm text-subtle-foreground">{description}</p>}
        </div>
        {actions && <div className="ml-auto flex flex-wrap items-center gap-2">{actions}</div>}
      </header>
      {toolbar && <div className="border-t border-border px-4 py-3 sm:px-6">{toolbar}</div>}
      {children}
      {footer && <footer className="border-t border-border bg-secondary/60 px-4 py-3 text-caption text-subtle-foreground sm:px-6">{footer}</footer>}
    </section>
  );
}
