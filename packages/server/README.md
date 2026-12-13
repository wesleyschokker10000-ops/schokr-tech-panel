# @heliactyl/server

Hono API for Schokr-Panel, running on Bun. `index.ts` exports `createApp()`, which loads config, migrates
the database, wires services (sessions, audit, Pterodactyl client, crypto, SSE/console relay), registers
modules on an API sub-app mounted at `/api`, and optionally serves the built client from `../client/dist`.

## Module system

Feature areas live in `modules/*`. `lib/modules.ts` auto-discovers them at startup: any directory under
`modules/` containing an `index.ts` is loaded as a module. A module default-exports a `HeliaModule`
(see `@heliactyl/types`):

```ts
const manifest: ModuleManifest = {
  name: 'Auth',
  author: 'Schokr-Panel',
  targetVersion: '20.11.0',
  description: 'Authentication (email/username/password) and bearer sessions',
  dependencies: ['Core'], // registration is dependency-ordered (topological sort)
};

export default {
  manifest,
  register: ({ app, config, db, redis }: ServerModuleContext) => {
    app.route('/auth', router);
  },
};
```

Within a module, each concern gets its own route file (e.g. `modules/auth/routes/login.ts`,
`modules/servers/routes/backups.ts`); `index.ts` only builds the manifest and mounts routers. Two standalone
routers live in `routes/` (`control.ts`, `updates.ts`) and are mounted at `/api/core/*` by the bootstrap.

## `lib/` layout

Shared, module-agnostic code. Multi-file areas get a directory; single-purpose services are flat files:

- `lib/auth/`, `lib/tenants/`, `lib/servers/`, `lib/billing/`, `lib/rewards/`, `lib/oauth/`, `lib/ptero/`,
  `lib/management-api/` — per-area helpers (guards, validation, queries, mappers, row types)
- Flat services: `config.ts`, `redis.ts`, `session.ts`, `audit.ts`, `crypto.ts`, `password.ts`, `jobs.ts`,
  `ratelimit.ts`, `cors.ts`, `pagination.ts`, `sse-broadcast.ts`, `console-relay.ts`, `frontend.ts`,
  `modules.ts`, `hono-env.ts`

## Database layer (`db/index.ts`)

`createHeliaDB()` wraps Bun.SQL (`new SQL(url)`) and infers the adapter — `sqlite`, `postgres`, or `mysql` —
from the `database.url` scheme. `migrate()` runs at startup and applies `schema.yml` declaratively:
`CREATE TABLE IF NOT EXISTS` for every table, additive `ALTER TABLE ... ADD COLUMN` for missing columns
(non-destructive only), and `CREATE INDEX IF NOT EXISTS` for indexes. Schema changes are made by editing
`schema.yml`; query code defines row interfaces (e.g. `TenantServerRow` in `lib/servers/queries.ts`) that
mirror the table columns.

## Testing

`tests/` holds one `bun test` file per area. Patterns:

- `tests/helpers.ts` — `makeTestApp()` / `makeTestConfig()` build a real app on an in-memory SQLite DB, an
  in-memory Redis fallback with a per-run key namespace, reduced bcrypt cost, and rate limits disabled.
- Fake panel — `startFakePanel()` runs a minimal hermetic Pterodactyl panel on a loopback port (user
  create/delete plus the empty list envelopes the startup jobs probe). Tests that pass no `pterodactyl`
  override share one lazily-started panel via `sharedFakePanel()`.
- Network guard — `bunfig.toml` preloads `tests/setup-network-guard.ts`, which patches `globalThis.fetch` to
  reject any non-loopback host. Hermetic tests cannot accidentally hit a live panel.
- Live runs — `bun run test:live` sets `LIVE_TESTS=1`, which disables the guard and enables suites gated on it
  (e.g. `integration_server_create.test.ts`).

```bash
bun test            # hermetic, --bail
bun run test:live   # against the live panel from config.yml
```
