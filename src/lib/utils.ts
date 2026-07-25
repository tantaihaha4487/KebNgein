import { clsx, type ClassValue } from "clsx"
import { extendTailwindMerge } from "tailwind-merge"

/**
 * The DESIGN.md type scale, as declared in `globals.css`'s `@theme`.
 *
 * tailwind-merge has to be told about these explicitly. Its built-in font-size group only
 * knows Tailwind's stock names (`xs`, `sm`, `base`, `lg`, `xl`, …), so an unrecognised
 * `text-*` class falls through to the *text-color* group — which means `cn("text-h3",
 * "text-foreground")` resolved to just `text-foreground` and silently dropped every custom
 * size that happened to sit next to a colour. Left unfixed, most headings in the app render
 * at whatever size they inherit.
 */
const TYPE_SCALE = [
  "display",
  "h1",
  "h2",
  "h3",
  "h4",
  "body-lg",
  "body",
  "body-sm",
  "caption",
  "code",
] as const

const twMerge = extendTailwindMerge({
  extend: {
    classGroups: {
      "font-size": [{ text: [...TYPE_SCALE] }],
    },
  },
})

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}
