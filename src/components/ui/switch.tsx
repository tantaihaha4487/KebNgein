"use client"

import { Switch as SwitchPrimitive } from "@base-ui/react/switch"
import type { AriaAttributes } from "react"

import { cn } from "@/lib/utils"

type AccessibleNameProps = Pick<AriaAttributes, "aria-label" | "aria-labelledby">

/** `aria-label` and `aria-labelledby` name the switch button; an `id` alone does not. */
function Switch({
  className,
  size = "default",
  ...props
}: SwitchPrimitive.Root.Props & AccessibleNameProps & {
  size?: "sm" | "default"
}) {
  return (
    <SwitchPrimitive.Root
      data-slot="switch"
      data-size={size}
      className={cn(
        "peer group/switch relative inline-flex shrink-0 items-center rounded-full border border-transparent transition-all outline-none after:absolute after:-inset-x-3 after:-inset-y-[15px] focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 data-[size=default]:h-6 data-[size=default]:w-11 sm:data-[size=default]:h-[18.4px] sm:data-[size=default]:w-8 data-[size=sm]:h-6 data-[size=sm]:w-11 sm:data-[size=sm]:h-[14px] sm:data-[size=sm]:w-6 dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40 data-checked:bg-primary data-unchecked:bg-input dark:data-unchecked:bg-input/80 data-disabled:cursor-not-allowed data-disabled:opacity-50",
        className
      )}
      {...props}
    >
      <SwitchPrimitive.Thumb
        data-slot="switch-thumb"
        className="pointer-events-none block rounded-full bg-background ring-0 transition-transform group-data-[size=default]/switch:size-5 sm:group-data-[size=default]/switch:size-4 group-data-[size=sm]/switch:size-5 sm:group-data-[size=sm]/switch:size-3 group-data-[size=default]/switch:data-checked:translate-x-[calc(100%-2px)] group-data-[size=sm]/switch:data-checked:translate-x-[calc(100%-2px)] dark:data-checked:bg-primary-foreground group-data-[size=default]/switch:data-unchecked:translate-x-0 group-data-[size=sm]/switch:data-unchecked:translate-x-0 dark:data-unchecked:bg-foreground"
      />
    </SwitchPrimitive.Root>
  )
}

export { Switch }
