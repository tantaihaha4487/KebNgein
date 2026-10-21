import { mergeProps } from "@base-ui/react/merge-props"
import { useRender } from "@base-ui/react/use-render"
import { cva, type VariantProps } from "class-variance-authority"

import { cn } from "@/lib/utils"

// DESIGN.md chip spec: 4px radius, 4px/12px padding, 12px/500. Semantic states use the
// documented 15%-tint fill with a darkened text hue, so a chip never competes with a filled
// button for attention — status is information, not an action.
//
// Note the spec's `uppercase` + `tracking-0.5px` is deliberately NOT in the base class:
// Thai has no letter case, and letter-spacing breaks Thai glyph clustering. Opt in with the
// `latin` prop for Latin-only chips.
const badgeVariants = cva(
  "group/badge inline-flex w-fit shrink-0 items-center justify-center gap-1 overflow-hidden rounded-sm border border-transparent px-3 py-1 text-caption leading-normal font-medium whitespace-nowrap transition-all focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2 aria-invalid:border-destructive aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 [&>svg]:pointer-events-none [&>svg]:size-3!",
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground [a]:hover:bg-primary-hover",
        "primary-soft": "bg-primary-soft text-primary-soft-foreground [a]:hover:bg-primary-soft/80",
        secondary:
          "bg-secondary text-secondary-foreground [a]:hover:bg-secondary/80",
        destructive:
          "bg-destructive/[0.08] text-destructive-hover focus-visible:ring-destructive dark:bg-destructive/20 dark:focus-visible:ring-destructive [a]:hover:bg-destructive/15",
        success:
          "bg-success/[0.12] text-success-foreground [a]:hover:bg-success/20",
        warning:
          "bg-warning/[0.15] text-warning-foreground [a]:hover:bg-warning/25",
        info: "bg-info/[0.12] text-info-foreground [a]:hover:bg-info/20",
        outline:
          "border-input bg-card text-subtle-foreground [a]:hover:bg-secondary [a]:hover:text-foreground",
        ghost:
          "hover:bg-secondary hover:text-foreground dark:hover:bg-muted/50",
        link: "text-accent underline-offset-4 hover:underline",
      },
      latin: {
        true: "uppercase tracking-[0.5px]",
        false: "",
      },
    },
    defaultVariants: {
      variant: "default",
      latin: false,
    },
  }
)

function Badge({
  className,
  variant = "default",
  latin = false,
  render,
  ...props
}: useRender.ComponentProps<"span"> & VariantProps<typeof badgeVariants>) {
  return useRender({
    defaultTagName: "span",
    props: mergeProps<"span">(
      {
        className: cn(badgeVariants({ variant, latin }), className),
      },
      props
    ),
    render,
    state: {
      slot: "badge",
      variant,
    },
  })
}

export { Badge, badgeVariants }
