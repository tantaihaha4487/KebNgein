# KebNgein (เก็บเงิน)

Thai-first web app for collecting student payments and tracking funds by cohort.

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

## Project guides

- [Development and project conventions](./AGENTS.md)
- [Product requirements](./requirement.md)
- [Design system and Thai copy](./DESIGN.md)
- [Editing the Thai message catalog](./docs/I18N.md)
- [Release verification](./docs/QUALITY.md)
- [Self-hosting through Cloudflare Tunnel](./docs/SELF_HOSTING.md)
