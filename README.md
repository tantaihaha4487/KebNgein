# KebNgein (เก็บเงิน)

Thai-first student money-collection web app. Full product spec in
[`requirement.md`](./requirement.md); design direction in [`DESIGN.md`](./DESIGN.md);
agent/dev instructions in [`AGENTS.md`](./AGENTS.md) — start there.

## Quick start

```bash
bun install
cp .env.example .env   # then fill in real values — see AGENTS.md for what each one means
bun run db:check       # verify MongoDB is reachable before starting
bun run dev
```

Open [http://localhost:3000](http://localhost:3000).

## Common commands

```bash
bun run check      # lint + build + unit tests — run before considering any change done
bun run test:unit  # node:test business/API tests
bun run test:e2e   # Playwright E2E
```

See [`AGENTS.md`](./AGENTS.md) for the full command reference, environment variable
list, and architecture map.
