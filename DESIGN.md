# KebNgein Design System

The visual and motion system for KebNgein (เก็บเงิน) — a Thai-first, phone-first
money-collection app for student groups.

This file is the **source of truth for how the app looks and moves**, the way
`requirement.md` is the source of truth for what it does. It is written to be applied
directly: every value here exists as a real token in `src/app/globals.css` or
`src/lib/motion.ts`, and every rule below is already followed by shipped code you can copy.

**Lineage:** the palette, type scale, spacing, radius and elevation come from the *Verdana
Health* design system (calm, clinical, trustworthy). Everything else — Thai typography
handling, the money treatment, status semantics, the page shells, the motion budget — is
KebNgein's own adaptation and is documented here because it is not derivable from the
parent system.

---

## 1. How to use this file

1. **Use the tokens, never raw values.** Write `bg-primary`, not `bg-[#0F172A]`. The hex
   values in this document are documentation of what the token resolves to, not something
   to paste into a component. The one deliberate exception in the codebase is the
   checkbox's `border-[#CBD5E1]` (no token exists for that hairline weight).
2. **Stay on the scales.** Spacing is 4/8/16/24/32/48/64. Radius is 4/8/12/16. Type is the
   ten named steps in §3. If a value you want is not on a scale, you are almost certainly
   solving the wrong problem — round down to the next step.
3. **Read §9 (philosophy) before adding anything new.** The constraints there — scarce
   elevation, one green, motion you shouldn't notice — are what make the system cohere.
   They are hard constraints, not preferences.
4. **When in doubt:** use the muted/neutral variant over the accent, the flat surface over
   the elevated one, and the shorter duration over the longer one.

### Quick reference for a new screen

```tsx
<main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-6 px-4 py-8">
  <FadeIn>
    <div className="flex flex-col gap-1">
      <h1 className="font-heading text-h2 text-foreground">หัวข้อหน้า</h1>
      <p className="text-body-sm text-subtle-foreground">คำอธิบายสั้น ๆ</p>
    </div>
  </FadeIn>

  <FadeIn delay={0.05}>
    <Card variant="elevated">…the answer the user came for…</Card>
  </FadeIn>

  <FadeIn delay={0.1}>
    <Card>…everything else, flat…</Card>
  </FadeIn>
</main>
```

---

## 2. Colour

All colours are CSS custom properties on `:root` in `src/app/globals.css`, exposed to
Tailwind through `@theme inline`. Use the Tailwind class; the hex is for reference.

### Core surfaces and text

| Token | Class | Light | Role |
|---|---|---|---|
| `--background` | `bg-background` | `#F8FAFC` | Page background. Never white. |
| `--foreground` | `text-foreground` | `#1E293B` | Primary text, headings. |
| `--card` / `--popover` | `bg-card` / `bg-popover` | `#FFFFFF` | Every raised surface: cards, inputs, nav bar, dialogs. |
| `--muted` / `--secondary` | `bg-muted` / `bg-secondary` | `#F1F5F9` | Subtle fills: skeletons, ghost hover, icon wells. |
| `--muted-foreground` | `text-muted-foreground` | `#475569` | Body text that isn't primary; ghost button label. |
| `--subtle-foreground` | `text-subtle-foreground` | `#64748B` | Captions, descriptions, timestamps, placeholder. |
| `--border` / `--input` | `border-border` | `#E2E8F0` | The single hairline weight in the app. |
| `--ring` | `ring-ring` | `#1E3A8A` | Focus ring hue. Use the solid token for a visible focus boundary. |

The **page/surface rhythm is `#F8FAFC` behind `#FFFFFF`** — a card is visible because the
page behind it is faintly grey, not because it has a shadow. Preserve that contrast; a
white page background collapses the whole system.

### Brand and action

| Token | Class | Light | Role |
|---|---|---|---|
| `--primary` | `bg-primary` / `text-primary` | `#1E3A8A` | Primary buttons, brand mark, active nav underline, tooltip fill, checked controls. |
| `--primary-hover` | `hover:bg-primary-hover` | `#1E40AF` | The only hover fill for primary. |
| `--primary-foreground` | `text-primary-foreground` | `#FFFFFF` | Text on navy. |
| `--primary-soft` | `bg-primary-soft` | `#E8EEFC` | Identity chips and icon tiles, not primary actions. |
| `--primary-soft-foreground` | `text-primary-soft-foreground` | `#1E3A8A` | Text and icons on the brand tint. |
| `--accent` (Sage) | `bg-accent` / `text-accent` | `#047857` | **Links and CTA-accent only.** Never a surface, never a status. |
| `--destructive` | `bg-destructive` | `#C62828` | Destructive actions and error state. |
| `--destructive-hover` | `hover:bg-destructive-hover` | `#B91C1C` | Also the *text* hue on red tints. |

> **Navy is the primary, not the sage.** The primary button, the brand mark and the active
> nav indicator are all navy. Use a pale navy tint for identity marks that are not actions.
> Sage appears on links and the `accent` button variant and nowhere else — that scarcity
> is what makes a link legible as a link.

### Semantic status pairs

Each semantic colour is a **pair**: `--x` is the fill hue (used at 8–15% alpha as a tint),
`--x-foreground` is the darker text hue that sits on that tint.

| Token | Fill | Text | Meaning |
|---|---|---|---|
| `--success` | `#22C55E` | `#166534` | Paid, confirmed, active, linked. |
| `--warning` | `#EAB308` | `#92400E` | Pending review, awaiting approval, queued work. |
| `--info` | `#0EA5E9` | `#0369A1` | In progress, informational. |
| `--destructive` | `#C62828` | `#B91C1C` | Rejected, overdue, failed, negative balance. |

Never fill a status chip solid — a solid chip competes with a button for attention, and
status is information, not an action. Use `bg-<hue>/[0.12]` + `text-<hue>-foreground`, which
is what the `Badge` variants already do.

### Financial summaries and status chips

The shared-fund summary shows its opening balance as a separate labelled row
below the main balance, rather than a compact formula in the card header. Income
and expenses remain in their own cards. Status chips share a 28px height; treasury
income/expense/voided chips additionally share a 112px width on cards and tables.

### Charts

- Render a real SVG at first paint through `ChartContainer`, with interactive
  Recharts taking over after hydration. A measured container or hidden data table
  alone does not count as a visible chart. Verify SVG paths/segments as well as
  dimensions, including with client bundles blocked.
- Side-by-side chart cards share a bottom edge. Wrappers must stretch their card
  to the grid track height, and chart content must shrink within narrow columns.
- Use semantic hues when a series represents a status (paid, pending review, overdue); use
  --chart-* for other series.
- Animate chart entry through useChartAnimation only; disable it when reduced motion is on.
- Give each chart an accessible name and a visually hidden data table with its figures.
- Show an empty state instead of rendering axes when there is no data to plot.

`--chart-1..5` = navy `#1E3A8A`, sage `#059669`, blue `#3B82F6`, sky `#0EA5E9`, and
light-slate `#CBD5E1`. The first three remain distinct on white chart surfaces.

### Dark mode

`.dark` in `globals.css` defines a coherent navy-derived inversion (`#020617` page,
`#0F172A` cards, foreground/primary swapped, brighter semantic hues). **Nothing currently
sets the `.dark` class and no theme toggle is wired.** It exists so the `dark:` variants
scattered through the shadcn primitives don't fall back to stale neutrals. If you add a
toggle, audit §6 component states first — several were tuned for light only.

---

## 3. Typography

### Font stacks

Loaded via `next/font/local` in `src/app/layout.tsx` from the bundled WOFF2 files in
`public/fonts/`, exposed as
`--font-sans` / `--font-heading` / `--font-mono`, plus `--font-money-manrope`.

| Class | Stack | Use |
|---|---|---|
| `font-sans` (default on `html`) | DM Sans → **Noto Sans Thai** → system | All body text. |
| `font-heading` | Plus Jakarta Sans → **Noto Sans Thai** → system | All headings, card titles, brand, units. |
| `font-mono` | Fira Code → system mono | Code, digests, reference IDs. |
| `font-money` | Manrope → **Noto Sans Thai** → system sans | Money numerals and signs, with tabular figures. |

**Thai is the fallback face in every stack, on purpose.** ~95% of this UI is Thai. The
browser resolves fonts per glyph, so Latin and brand text pick up the Verdana identity
(Jakarta/DM Sans) while Thai glyphs — which those faces do not contain — land on Noto Sans
Thai instead of a random system font. Never remove `var(--font-thai)` from a stack, and
never put a Latin-only face last.

Variable weight ranges: Jakarta 500–700, DM Sans 400–500, Fira Code 400–500, Manrope
400–700, Noto Sans Thai 400–700. Stay inside those ranges. Each font's OFL license,
upstream download URL and source/bundled SHA-256 hashes are retained alongside it.
Production builds must not fetch fonts from Google; the local files avoid the
extensionless Google-font URL failure tracked in
[Next.js #99114](https://github.com/vercel/next.js/issues/99114).

### Scale

Registered as Tailwind text sizes, so `text-h2` applies size, line-height and weight in one
class. Do **not** hand-assemble `text-2xl font-semibold`.

| Class | Size | Line-height | Weight | Use |
|---|---|---|---|---|
| `text-display` | 40px | 1.15 | 700 | The one number a screen exists for (balance). |
| `text-h1` | 32px | 1.2 | 700 | Landing / standalone page title. |
| `text-h2` | 24px | 1.25 | 600 | **The normal page heading** — most-used step. |
| `text-h3` | 20px | 1.3 | 600 | Card titles (`CardTitle`). |
| `text-h4` | 16px | 1.35 | 500 | Sub-headings, brand text in the nav, empty-state titles. |
| `text-body-lg` | 18px | 1.6 | 400 | Lead paragraphs. |
| `text-body` | 16px | 1.6 | 400 | Prose. Also the `body` default. |
| `text-body-sm` | 14px | 1.5 | 400 | **The workhorse** — list rows, descriptions, form text. |
| `text-caption` | 12px | 1.4 | 500 | Timestamps, helper text, legal text, tooltips. |
| `text-code` | 14px | 1.6 | 400 | Monospace runs. |

**Line-heights are Thai-safe: never tighten below 1.15.** Thai stacks vowels and tone marks
above and below the baseline; a 1.0 line-height clips them.

`h1`–`h6` get `font-heading` automatically from the base layer, but the *size* is never
automatic — always pass a scale class.

### System email

Every notification uses the shared layout in `src/lib/email/html-layout.ts`. The email
theme mirrors the light web tokens as inline CSS (protected by an automated parity test);
it uses the same navy baht mark as the site, as text rather than a remote image.
For clients that accept web fonts, the same bundled faces are served from the
configured HTTPS `APP_URL` under `/fonts/`. Other clients use Noto Sans Thai if
available, then platform Thai-capable faces such as Tahoma, Leelawadee UI and Thonburi.
The mark, contents and actions remain usable when remote content is disabled.
The PromptPay QR still travels as its existing separate inline attachment.
Preview on a phone and desktop with `bun run email:preview`; by default it writes
synthetic HTML files locally and sends nothing.

### Thai typography rules

- **Never apply `letter-spacing` / `tracking-*` to Thai text.** It breaks glyph clustering
  and mark positioning. The Verdana Health "uppercase + 0.5px tracking" chip style is
  therefore *opt-in only*, via `<Badge latin>` — and only for Latin-only content.
- **Never `uppercase`** — Thai has no letter case, so it silently does nothing for Thai and
  looks inconsistent next to it.
- Avoid `text-balance` on long Thai strings; it is used only on short Latin-ish blurbs.

### Money: `.font-money`

Every ฿ figure in the app uses the `.font-money` utility (Manrope + `tabular-nums` +
`-0.01em`). Stacked amounts then align on the decimal and can be compared by shape without
being read. 19 call sites depend on this — use it for *every* amount, including inside
tables, badges and email-adjacent previews.

```tsx
<span className="font-money text-body-sm font-medium">{formatBahtWithUnit(satang)}</span>
```

Format through `formatBaht` / `formatBahtWithUnit` (`src/lib/validation/amount.ts`) — never
`toFixed`. Money is integer satang everywhere else; baht exists only at this boundary.
The currency symbol and unit sit **outside** the numeral run in `MoneyAmount`; they use
the heading/Thai stack. Keep the shared component so spacing stays consistent.

Dates always go through `formatDateTime` (`src/lib/format-date.ts`), which is pinned to
`Asia/Bangkok`.

---

## 4. Spacing and layout

Base unit **8px**, Tailwind's default scale. Steps in use: `1` (4px), `2` (8px), `3` (12px),
`4` (16px), `6` (24px), `8` (32px), `12` (48px), `16` (64px).

| Step | Use |
|---|---|
| `gap-1` 4px | Icon↔label, label↔helper text. |
| `gap-2` 8px | Items inside a row; list rows inside a card. |
| `gap-3` 12px | Row content columns; button groups. |
| `p-4` / `px-4` 16px | Page gutter; list-row padding (`px-4 py-3`). |
| `gap-6` / `p-6` 24px | **Card padding and the gap between page sections.** |
| `py-8` 32px | Page vertical padding. |
| `py-12` 48px | Centred single-card pages (landing, error, 404). |

### Page shell

Two shells, used consistently:

```tsx
// Member — reading width, one column
<main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-6 px-4 py-8">

// Admin — table/dense width
<main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-6 px-4 py-8">

// Centred single-card (landing, every onboarding step, error, not-found, auth error)
<main className="flex flex-1 flex-col items-center justify-center gap-6 px-4 py-12">
  <Card variant="elevated" className="w-full max-w-sm">…</Card>
</main>
```

`max-w-6xl` also fixes the nav container width, so the brand mark lines up with the page
content beneath it. `max-w-sm` is the standard single-card width; `max-w-xs` caps
empty-state description text.

### Phone-first rules

- **44px minimum touch target.** Default buttons, inputs, and selects are 44px tall; compact button variants
  stay 44px on phones and shrink only at `sm`, and icon-only controls that collapse on mobile get an explicit
  `size-11` → `sm:size-auto` (see the sign-out button in `TopNav`). A mis-tap on a payment
  screen costs trust.
- Inputs are `text-base` below `md` and `text-sm` above — 16px is what stops iOS Safari
  from zooming on focus. Don't "fix" that inconsistency.
- Tables scroll inside their own container (`Table` already wraps in
  `overflow-x-auto`); the page body must never scroll horizontally.
- Playwright runs a `mobile-chromium` (Pixel 7) project — a layout that breaks at 412px
  breaks CI.

---

## 5. Radius, elevation, borders

### Radius

Explicit steps, not a multiplicative scale. Note the **Tailwind class names are shifted one
step** from the design-system names — always go by the class:

| Class | Value | Use |
|---|---|---|
| `rounded-sm` | 4px | Badges, chips, checkboxes, xs buttons. |
| `rounded-md` | 8px | **Default** — buttons, cards, inputs, list rows, tooltips. |
| `rounded-lg` | 12px | Dialogs, dropdown panels, alerts, tab lists. |
| `rounded-xl` | 16px | Large containers, hero mark. |
| `rounded-full` | — | Avatars, status dots, icon wells. |

`--radius` is `8px`; when a primitive computes from it, that is the anchor.

### Elevation

Gentle and diffused — `#0F172A` at 3–10%. Never heavier.

| Class | Shadow | Use |
|---|---|---|
| `shadow-sm` | `0 1px 3px / 3%` | Hover lift on a row or card. |
| `shadow-md` | `0 4px 16px / 7%` | The one elevated card per screen; tooltips. |
| `shadow-lg` | `0 8px 32px / 10%` | Modals and floating panels. |

**Elevation is scarce by rule.** A screen has at most **one** `variant="elevated"` card —
the one carrying the answer the user came for (the balance on the dashboard, the sign-in
card on the landing page). Everything else is flat with a hairline border. Elevation only
reads as hierarchy while it stays rare; a page of floating cards has no hierarchy at all.

`Card` enforces the either/or: `elevated` drops the border for `shadow-md`, `default` keeps
`border border-border` and no shadow. `overflow-hidden` is deliberately **not** on the card
root (it would clip the hover-lift shadow and the focus ring) — image corners are rounded
per slot instead.

---

## 6. Components

These are the shipped specs in `src/components/ui/`. Prefer extending a primitive over
writing a bespoke one.

### Button (`button.tsx`)

Sizes — `default` **44px**, `lg` 48px; compact `sm`/`xs`/`icon*` are 44px on phones and shrink at `sm`.

| Variant | Spec |
|---|---|
| `default` | Navy fill, white text, `hover:bg-primary-hover`. |
| `primary-soft` | Pale navy tint with navy text; for secondary identity emphasis. |
| `secondary` | Transparent fill, navy text, 1px navy border, `hover:bg-primary/5`. |
| `outline` | Card fill, hairline border → navy border on hover. |
| `ghost` | Transparent, muted text, `hover:bg-secondary`. |
| `destructive` | **Solid** red. A destructive action must not look optional. |
| `accent` | Sage fill — the only sage surface in the app. |
| `link` | Sage text, underline on hover. |

Shared behaviour: `active:translate-y-px` press, `focus-visible:ring-3 ring-ring`,
disabled = `opacity-40` + `cursor-not-allowed` + all hover/focus suppressed.

Polymorphism uses Base UI's **`render` prop**, not Radix's `asChild`:
`<Button render={<Link href="/x" />}>` (see AGENTS.md). For a bare link that must look like
a button, `cn(buttonVariants({ size: "lg" }), "w-full")` is the established pattern.

Use `StatusActionRow` for a passive status badge directly beside a compact action.
Both share a 44px row height on phones and 32px at `sm`, with centered labels and
wrapping when needed. A badge remains a non-interactive status, not a second button.
Do not resize badges used alone or in tables.

### Card (`card.tsx`)

24px padding (`--card-spacing`, 16px at `size="sm"`), 8px radius, hairline border, no
shadow. `CardTitle` renders at `text-h3` (`text-h4` when `size="sm"`); `CardDescription` is
`text-body-sm text-subtle-foreground`. `CardFooter` gets a top border and a
`bg-secondary/60` tint and pins to the card edge.

### Input (`input.tsx`) and form fields

44px tall, `px-3.5 py-2.5`, 8px radius, card fill, hairline border.
States: hover → 1px navy · focus → 1px navy + 3px solid `ring-ring` · invalid
(`aria-invalid`) → 1px red + red ring · disabled → secondary fill at 40%.

Field anatomy: `Label` (`text-body-sm`/500, 6px below) → control → helper `text-caption
text-subtle-foreground` (4px above) or error `text-caption text-destructive`.

Checkbox/radio: 18px box, 1.5px `#CBD5E1` border, navy fill when checked, 8px from its
label, and an invisible `after:-inset-3` pseudo-element widening the tap target well past
the visual box.

### Badge / chip (`badge.tsx`)

4px radius, `px-3 py-1`, `text-xs`/500, icon at `size-3`. Variants: `default` (navy solid),
`primary-soft` (pale navy tint), `secondary`, `outline`, plus the tinted semantics `success` / `warning` / `info` /
`destructive` described in §2. `latin` adds uppercase + 0.5px tracking — **Latin-only**.

### StatusBadge (`status-badge.tsx`) — use this, never a raw Badge, for status

The single source of truth for how every status looks: payments, collections, student
records, users, notification jobs. Each entry pairs a Thai label, a variant and a Lucide
icon.

Colour assignment is chosen so status is *preattentive* — recognised as hue + shape before
the label is read:

| Payment status | Look | Reasoning |
|---|---|---|
| `unpaid` | neutral outline | Nothing is wrong yet, so nothing shouts. |
| `pending_review` | amber | In motion, but not the user's turn to act. |
| `paid` / `paid_by_credit` | green | The only green on the screen now that primary is navy. |
| `rejected` | red | Needs action. |
| `overdue` | red + triangle | Needs action, and the deadline has passed. |

Two hard rules:

- **Every chip pairs an icon with its label**, so the distinction survives colour-blindness
  and greyscale printing.
- **Payment status must be rendered by `<PaymentStatusBadge status dueDate />`**, which
  derives overdue through the shared `getDisplayPaymentStatus()`. Reading
  `payment.status` directly has silently hidden "เกินกำหนด" before — see AGENTS.md.

### EmptyState (`empty-state.tsx`)

Muted circular icon well → `text-h4` title → `text-body-sm` description (max `max-w-xs`) →
optional action. Use it for **every** empty list. An empty list without one is ambiguous:
the user can't tell "nothing here yet" from "something broke".

### Skeletons (`page-skeleton.tsx`, `skeleton.tsx`)

`PageSkeleton` is the shared `loading.tsx` body for each route group, with the group's own
`maxWidth`. The silhouette deliberately mirrors the real page — heading, then cards of
roughly the right height — so it reads as "loading" rather than "broken", and the real
content swaps in without a reflow. It carries `aria-busy` + an sr-only "กำลังโหลดข้อมูล".

### Dialog (`dialog.tsx`)

`max-w-sm` at `sm+`, 12px radius, `p-4`, `ring-1 ring-foreground/10`, backdrop
`bg-black/10` + `backdrop-blur-xs`, fade + `zoom-95` at 100ms. Long previews scroll inside
the dialog, never the page. Ghost icon close button top-right.

Individual slip approval uses a wider `sm:max-w-md` dialog for amount comparison and
manual bank checks, with the usual mobile width. Lead with one prominent amount,
show amount source and balance impact without repeating figures, and disclose the
optional note only on request. Edit and review use the same dialog; the footer
remains visible while the form body scrolls. Follow [WORDING.md](docs/WORDING.md)
for short Thai action labels and exact amounts in confirmation controls.

### Nav (`top-nav.tsx`, `nav-links.tsx`)

Sticky, `z-40`, hairline bottom border, `bg-card/95` with `backdrop-blur`. Brand = a 36px
navy `rounded-md` tile with `฿` + the app title at `text-h4`.

Navigation: below `lg`, a labelled Base UI dropdown shows the current page and every
destination. At `lg`, links wrap with a quiet surface and navy underline on the active
page. The member area's two destinations (payments and shared fund) remain visible
as top navigation links at every width; they do not use a mobile dropdown.

Nav badges are **for work waiting on the admin, not inventory**. They carry the amber of
the `pending` chip, disappear entirely at 0 (never render "0"), and put the count in an
`aria-label` with its noun so the digit means something to a screen reader.

### Tooltip, Alert, Table, Tabs

Tooltip: navy fill, `text-caption` on `--background`, 8px radius, 8px offset, `max-w-60`,
matching arrow, 150ms in / 0ms out. Alert: `rounded-lg`, card fill, icon in a leading
column. Table: hairline row borders, `hover:bg-muted/50`, wrapped in `overflow-x-auto`.
Tabs: `line` variant for in-page section switching (matches the nav's underline language).

### Toasts

`<Toaster richColors position="top-center" />` in the root layout. `FormFeedbackToast`
turns `?ok=` / `?error=` redirects into Thai toasts, so the ten no-JS server-action dialogs
get real feedback without becoming client components. **Add new codes to its message maps**
rather than rendering a bespoke banner — and never surface a raw English error string to a
Thai-speaking student.

---

## 7. Motion

Tokens live in `src/lib/motion.ts`; the easing curve and the check-draw keyframe are
mirrored into CSS in `globals.css` so both sides stay in step.

| Token | Value | Use |
|---|---|---|
| `DURATION.fast` | 0.15s | Hover, press, exits. |
| `DURATION.default` | 0.25s | Enters, page transitions. |
| `DURATION.slow` | 0.4s | Number count-up, check draw. |
| `EASE_OUT` | `cubic-bezier(0.16, 1, 0.3, 1)` | Everything not spring-driven. Copy verbatim — it is not `ease-out`. |
| `SPRING` | stiffness 400, damping 30, mass 0.8 | Anything the user directly taps or drags. |
| `STAGGER` | 0.03s | Between list children. |

**Enter toward the resting position, exit away from it.** `fadeInUp`: in from `y: 8` → `0`,
out to `y: -4`. Never exit the way you entered — it reads as re-entering backwards.

Shipped wrappers (`src/components/motion/`):

| Component | What it does |
|---|---|
| `<FadeIn delay>` | Section entrance. Takes server-rendered children as a prop, so wrapping a section never turns the page into a client component. Stagger sections by `0.05` increments. |
| `<StaggerList>` / `<StaggerItem>` | List children arriving 30ms apart — the eye gets an order to follow instead of a wall to parse. |
| `<Pressable>` | Hover `y: -2`, tap `scale: 0.98`, spring. For rows/cards that behave like buttons; gives touch users the confirmation a hover state can't. |
| `<PageTransition>` | Stable route shell and keyboard skip-link target. Section wrappers own entrance motion to avoid two overlapping page animations. |
| `<AnimatedNumber satang>` | Count-up for the balance figure. |

`AnimatedNumber` is **the one place motion is allowed to be noticed**: on a money screen the
balance is the number the user came for, and a brief count-up anchors the eye to it. It
seeds state with the final value so the correct figure server-renders (no flash of "0.00"),
and routes the interpolated value through React state rather than writing `textContent`
React owns.

### Accessibility and budget

- Essential sections and list rows must be visible in the server-rendered HTML.
  `FadeIn` and `StaggerList` use `initial={false}` so delayed hydration or paused
  animations cannot leave member pages at opacity zero. Entrance effects must not
  be a prerequisite for reading content.
- `MotionProvider` wraps the app in `LazyMotion features={domAnimation} strict` +
  `MotionConfig reducedMotion="user"`. **Every component below it must use `m.*`, not
  `motion.*`**, or `strict` throws and the tree-shaking is defeated.
- A `prefers-reduced-motion` block in `globals.css` neutralises CSS animations/transitions
  for anything Framer doesn't own.
- **Nothing on this app moves at rest.** An earlier pulsing overdue badge was removed
  (commit `6e653da`) — a permanent animation on a money screen reads as alarm, not
  information, and it never stops.
- If you notice the animation, it is too slow or too large.

---

## 8. Content and language

For the message catalog workflow, see [Editing the Thai message catalog](docs/I18N.md).

- **Thai first, always.** Every user-facing string is Thai, including empty states, errors,
  toasts and aria-labels. Latin appears only in the brand, email addresses, IDs and code.
- Voice: plain, calm, and specific about what happens next. "แอดมินกำลังตรวจสลิปของคุณ
  ไม่ต้องดำเนินการเพิ่ม" — say who is acting and whether the user must do anything.
- Never surface internal detail (stack traces, DB messages) to a member. The global error
  boundary shows only the digest as a quotable reference code — the one actionable thing a
  student has.
- Icons accompany text labels rather than replacing them (§6, and DESIGN rule 8). An
  icon-only control needs an `sr-only` label.
- **Never display `balanceAppliedSatang` as one signed figure** — split it into
  credit-applied vs carried-debt with `splitBalanceApplied()`, each with its own label.
  This is a design rule as much as a data one: one number with two opposite meanings is
  unreadable. See AGENTS.md.

### Copy

- Write short Thai as a student treasurer would say it. Remove setup phrases such as
  “ระบบจะ”, “เพื่อ”, and “สามารถ…ได้” when the action or result is already clear.
- A heading needs no subtitle unless it adds a fact someone needs to act. Empty states use
  one short instruction or a title alone.
- Use one term per concept throughout the admin UI:

| Concept | Use this term |
|---|---|
| Money owed | ยอดค้าง |
| Debt carried into a payment | ยอดค้างยกมา |
| Positive personal balance | เครดิต; the action is “ใช้เครดิต” |
| Fund | เงินกองกลาง; avoid “ยอดเงินกลาง” and “เงินส่วนรวม” |
| Collection | รายการเก็บเงิน; avoid “รายการเรียกเงิน” |
| Recurring collection | รอบเก็บเงิน |
| Proof of payment | สลิป |
| Archived cohort | เก็บถาวร |
| Roles | แอดมินรุ่น / แอดมินระบบ |
| Expected total | ยอดที่ต้องเก็บ |
| Student roster | รายชื่อนักศึกษา |
| Template | เทมเพลต |
| Urgent | ด่วน |

---

## 9. Philosophy — the ten rules

1. **Navy carries the main action.** Keep primary buttons solid navy, use pale navy for
   identity chips and tiles, and show one solid navy action per section. Sage is for links
   and interactive accents; green as *colour* otherwise means "paid".
2. **Whitespace is not decoration.** 24px card padding and 24px section gaps stay, even
   when a screen feels sparse. A money screen should never feel cramped.
3. **One radius (8px) everywhere it can be.** Rounded corners carry the calm.
4. **No neons, no saturated accents.** Calm and clinical. The semantic hues are the only
   saturation, and they appear as 12–15% tints.
5. **No decorative or condensed faces.** Legibility at 12px in Thai is the bar.
6. **Uppercase + tracking is Latin-only.** Thai forbids both (§3).
7. **Progressive disclosure over dense dashboards.** Tabs, dialogs and detail pages instead
   of one screen showing everything — the admin members page folding in the approval queue
   is the pattern to copy.
8. **Icon + label, always.** Status must survive colour-blindness and a greyscale print.
9. **Shadows stay diffused and scarce.** One elevated surface per screen (§5).
10. **Money uses Manrope and tabular figures.** Every ฿ figure uses `.font-money` (§3).

---

## 10. Applying this to new work — checklist

Before you call a screen done:

- [ ] Page uses one of the three shells in §4, with `gap-6` between sections.
- [ ] Heading is `font-heading text-h2`, description is `text-body-sm text-subtle-foreground`.
- [ ] At most one `variant="elevated"` card, and it holds the screen's answer.
- [ ] Every amount uses `.font-money` + `formatBaht*`; every date uses `formatDateTime`.
- [ ] Every status renders through a `*StatusBadge`, payments with `dueDate`.
- [ ] Every empty list has an `<EmptyState>`; the route group has `loading.tsx` and
      `error.tsx`.
- [ ] Interactive rows are wrapped in `<Pressable>` and have a visible
      `focus-visible:ring-3 ring-ring`.
- [ ] Sections enter with `<FadeIn>`; lists with `<StaggerList>`/`<StaggerItem>`; all
      motion components use `m.*`.
- [ ] All copy is Thai; icon-only controls carry an `sr-only` label.
- [ ] Touch targets ≥ 44px; checked at the Pixel 7 viewport.
- [ ] No raw hex, no off-scale spacing, no `tracking-*` on Thai.

### UI consistency refinements

- Below `lg`, navigation uses a Base UI menu with every destination, the current page,
  and a total pending-work badge. At `lg`, links wrap rather than hide in a scroll strip.
- Members have the same navigation pattern for personal payments and the shared fund.
- The keyboard skip link targets the stable route shell. Section entrances own motion;
  the shell does not replay an additional animation over the entire page.
- Input focus changes the ring and border colour without changing border width.
- Dialogs are bounded to `100dvh - 2rem` and scroll internally on short screens.
- Tables use 16px horizontal / 12px vertical cell spacing and a keyboard-focusable
  scrolling region. Payment filters fill narrow screens and keep 16px mobile text.
- Success, warning, and info foreground colours use darker hues for legible tinted badges.

---

## 11. Admin shell and shared admin patterns

The admin experience uses the same navy, white, sage, Thai type, and money rules above,
with a denser layout for operational work. Screen plans from the redesign are in
`artifacts/super-admin-redesign/opus-design-handoff.md`. The left navy rail described
there was rejected: the admin shell is a top bar. This section is the durable summary.

### Admin shell

- One sticky light `<header>` inside `[data-admin-shell]`. Row 1 (3.5rem) has the brand
  with a role caption (`ผู้ดูแลระบบ` / `แอดมินรุ่น`), the scope control, and the signed-in
  admin with sign-out. Row 2 is the section navigation. Both rows align to the page's
  `max-w-6xl` gutters. `--admin-topbar-h` matches the header height (7.25rem phone,
  6.25rem at `lg`) so top-anchored sticky bars clear it.
- Desktop navigation is a single row of tabs in model group order, separated by hairline
  dividers. The active tab carries a 2px primary underline that moves with `SPRING`.
  Icons appear from `xl`, because ten cohort tabs only fit 1024px without them. Below
  `lg`, the same `<nav>` shows the mobile primary shortcut and a grouped menu. Only one
  navigation landmark per scope exists in the DOM.
- The keyboard skip link is the header's first focusable element and targets the stable
  `#main-content` wrapper.
- The pure `getAdminNav()` model is the source for desktop tabs and the mobile menu. It
  preserves distinct system and cohort labels, route destinations, current-page states,
  pending-count names, and the Group admin's eight cohort menu items. The member `TopNav`
  stays separate.
- Super admins switch cohorts or return to system scope with the outline `CohortSwitcher`.
  Group admins see a static cohort chip and are limited to their linked cohort. A cohort
  monogram is always decorative (`aria-hidden`); its adjacent label carries the scope.

### Admin page kit

Import shared pieces directly from `src/components/admin-ui/`:

- `AdminPage` supplies a container-query page at `max-w-6xl`, or `max-w-3xl` for a form.
  `AdminPageHeader` puts ancestor crumbs above the title (`ทุกรุ่น ›` on cohort pages, a
  back crumb such as `‹ รายการข้ามรุ่น` on system pages). The top bar owns cohort scope;
  page content does not repeat the cohort name. Archived cohort notices sit directly below
  the header.
- `CohortMonogram` uses the cohort's two-digit code as a recurring scope mark. Active
  marks use the pale navy tint; archived marks use muted neutrals. A system-scope mark uses
  `Layers3Icon` instead of a fabricated cohort code. In lists, use `CohortName`
  (monogram, label, and quieter nickname line) rather than a bordered badge next to a
  monogram, which repeats the code.
- `StatStrip` groups related measures with one-pixel hairlines and accepts a specific
  accessible `label` (default `สรุปตัวเลข`); `WorkQueue` makes each pending task a labelled
  link with its count and optional cohort mark. Keep its description only when it adds an
  action fact; `DataPanel`
  groups tables, forms, or disclosures under a heading and optional footer. Each panel
  stays flat by default. A screen may elevate only its single answer surface with
  `shadow-md`.
- Stat values default to the heading stack with tabular numerals. Apply `font-money` only
  to numeric glyphs through `MoneyAmount` or a caller-specific span, so Thai units and
  dates never inherit its negative tracking. A `DataPanel` count includes a literal
  space after its title so the accessible heading reads as two words.
- `RowCardList` and `RowCard` replace dense tables below the page-container breakpoint.
  Keep action controls in the card's foreground layer, leave the title link as the row's
  navigation target, and keep hidden table/card alternatives out of the accessibility
  tree with `display: none` utilities.
- `SettingRow` gives text inputs an explicit `htmlFor` association and makes a switch
  row's text a larger label hit-area. Its `layout="stacked"` variant puts a full-width
  control below the label and caps it at `max-w-sm` on wider page containers. `StepRail`
  uses a labelled group rather than a navigation landmark. `StickyActionBar` defaults to
  a top anchor; form save bars may use `anchor="bottom"` with safe-area padding. `AdminSkeleton`
  provides shared loading shapes: `form` matches `max-w-3xl` form pages, while `wide-form`
  uses the system batch creator's `max-w-6xl` two-column silhouette.

### System overview and money scope

`/admin` is a system-scope cohort ledger, and the ledger is the page's elevated surface.
When no user request is pending, the queue collapses to one quiet success line. Otherwise
the `WorkQueue` lists system-wide user requests; cohort slip counts live in the ledger's
highlighted pending-slip column. The active cohort ledger shows one row per cohort with
member, collection, pending-slip, outstanding, and central-fund figures; the archived
disclosure reuses that row pattern with muted scope marks and no repeated state badge. On
narrow containers, rows become tappable `RowCard`s.

Every financial value stays inside its cohort's own row and uses `MoneyAmount` from
integer satang. The overview has no cross-cohort money total. Its panel footer states
that values are separate by cohort; keep this scope statement when changing the table or
responsive cards. Pending user requests are system-wide, while review counts, outstanding
amounts, and central-fund balances are cohort-scoped.

### Admin screen checks

- Use container-query composition inside `AdminPage`, so page composition follows the
  container rather than the window breakpoint. Side-by-side panels that hold a table
  switch at `@5xl/page`, so the table column keeps its action cell visible.
- Preserve `aria-label="เมนูรุ่น"` and `aria-label="เมนูระบบ"`, visible pending shortcuts,
  `aria-current="page"`, the active mobile menu button, and the skip-link target.
- Keep mobile controls at least 44px high, including the admin sign-out and brand hit
  areas. Use the shared focus-ring tokens on every control.
- Loading and error states render inside the persistent admin shell. Use
  `AdminSkeleton` variants and `AdminPage width="form"`; never expose internal error
  messages, only the digest reference.
