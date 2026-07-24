# KebNgein Design Direction

KebNgein (เก็บเงิน) is a Thai-first, mobile-first student money-collection app. This
document is the design reference for the UI — see `requirement.md` §26 for the full
product requirement this is derived from.

## Principles

- **Light theme only in v1.** No dark mode toggle; `globals.css` defines dark CSS
  variables for completeness but the app never applies the `.dark` class.
- **Friendly, not corporate-banking.** Warm green as the trust/money color, rounded
  cards, plain Thai copy, no dense financial-dashboard chrome.
- **Mobile-first.** Every page is designed for a phone screen first, then widened for
  desktop. Most members will use this from their phone.
- **Status is never hidden.** Payment status, due dates, and balances are always
  visible with clear badges — never buried behind a click.
- **Simple over data-dense.** No charts in v1. Numbers are shown large and legible.

## Color

Brand primary is a mid-tone green (`--primary`, `oklch(0.5 0.13 152)`, ~`#15803d`),
chosen for AA text contrast against white and its association with "paid"/money/trust
without leaning into generic banking blue. Supporting tokens:

- `--success` — paid / approved states
- `--warning` — pending review / due soon
- `--destructive` — rejected / overdue
- Neutral grays for everything else (`--muted`, `--border`, `--card`)

All tokens are CSS variables in `src/app/globals.css`, consumed via Tailwind v4's
`@theme inline` mapping — use the Tailwind utility classes (`bg-primary`,
`text-muted-foreground`, etc.), never hardcode hex values in components.

## Typography

`Noto Sans Thai` (via `next/font/google`) is the app-wide sans font — chosen for full
Thai glyph coverage plus clean Latin/numeral rendering for amounts. Loaded once in
`src/app/layout.tsx` as the `--font-sans` CSS variable.

## Components

Built on shadcn/ui (`base-nova` style, `neutral` base, Lucide icons) — see
`components.json`. Reach for the existing primitives in `src/components/ui/` before
building anything custom: `Card` for content grouping, `Badge` for status pills,
`Dialog`/`AlertDialog` for confirmations (required before payment-critical actions
like PromptPay ID changes or urgent collection creation), `Table` for admin list
views, `Tabs` for dashboard sections.

Radius is bumped to `0.75rem` (`--radius`) for a friendlier, more rounded feel than
shadcn's default.

## Status badge convention

| Status | Color |
|---|---|
| `paid`, `paid_by_credit` | success (green) |
| `pending_review` | warning (amber) |
| `unpaid` | muted/neutral |
| `rejected`, `overdue` | destructive (red) |

## Layout

- Member and admin areas each get their own route-group layout with a simple top nav
  (app name + avatar/menu) — no heavy sidebar on mobile; a sidebar may appear at `md:`
  breakpoints and above for admin screens with many sections.
- Forms are single-column, large touch targets, native `<form>` + Server Actions
  where practical.
- Large, legible payment amounts (`text-3xl font-bold` or larger) on payment detail
  and dashboard cards — this is the single most important number on the screen.
