import { isValidElement } from "react";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";

export function SettingRow({
  label,
  description,
  control,
  htmlFor,
  layout = "inline",
  className,
}: {
  label: React.ReactNode;
  description?: React.ReactNode;
  control: React.ReactNode;
  htmlFor?: string;
  layout?: "inline" | "stacked";
  className?: string;
}) {
  const isSwitch = isValidElement(control) && control.type === Switch;
  const Wrapper = isSwitch || htmlFor ? "label" : "div";

  return (
    <Wrapper
      className={cn(
        layout === "stacked"
          ? "flex min-w-0 flex-col items-stretch gap-2 px-4 py-4 sm:px-6"
          : "grid min-h-16 grid-cols-[minmax(0,1fr)_auto] items-center gap-4 px-4 py-4 sm:px-6",
        className,
      )}
      {...(htmlFor ? { htmlFor } : {})}
    >
      <span className={cn("min-w-0", layout === "stacked" && "w-full")}>
        <span className="block text-body-sm font-medium text-foreground">{label}</span>
        {description && <span className="mt-1 block text-caption text-subtle-foreground">{description}</span>}
      </span>
      <span className={cn("flex items-center", layout === "stacked" ? "w-full @2xl/page:max-w-sm" : "shrink-0")}>{control}</span>
    </Wrapper>
  );
}
