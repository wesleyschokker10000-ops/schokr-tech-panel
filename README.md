## Nexus-Schokr

Schokr-Panel is Nexus-Schokr's server hosting console, built with Bun, React, and Pterodactyl.

### Repository

| Package            | What it is                                                           |
| ------------------ | -------------------------------------------------------------------- |
| `packages/server`  | API — Hono on Bun, modular routers, Bun.SQL database, Redis sessions |
| `packages/client`  | Frontend — React 19 + Vite                                           |
| `packages/types`   | Shared TypeScript contracts (`@heliactyl/types`)                     |
| `packages/economy` | Pure money, rewards, interest, and abuse-review policy               |

### Quick start

Requires [Bun](https://bun.sh) >= 1.4.3 for the application and package management. Install Node 24 for Vitest,
Stryker, and the development tools (Node >= 22.18 is supported). Turborepo coordinates the workspace tasks.

```bash
# 1. Copy and edit config
cp packages/server/config.yml.example packages/server/config.yml

# 2. Install dependencies
bun install --frozen-lockfile

# 3. Run in development
bun run dev:server   # API on :3000
bun run dev:client   # Vite dev server on :5173
```

The server auto-creates and migrates its database on startup from `packages/server/schema.yml` — no migration
step needed. If `packages/client/dist` exists (after `bun run build` in the client), the server serves the
built frontend itself; otherwise it runs API-only.

Sign in and registration use the dashboard's own email/password routes. The first registered account becomes an
administrator. For local development, set `redis.allowInMemoryFallback: true` in `config.yml` if Redis is not
running. Registration creates a corresponding Pterodactyl tenant account, so `pterodactyl.url` and an application
API key with user permissions must be configured before creating users. Discord OAuth is optional and disabled in
the example config.

### Configuration (`packages/server/config.yml`)

`config.yml` is gitignored — secrets stay out of the repo. Key sections (see `config.yml.example` for the full
annotated reference):

- `app`: name and version metadata
- `server`: host, port, optional `basePath`, CORS origins
- `security`: session TTL, bcrypt password hashing, AES-256 `encryptionKey` (generate with
  `openssl rand -hex 32`), optional CAP captcha
- `database.url`: database connection string (see protocols below)
- `redis`: session/cache store URL, key namespace, optional in-memory fallback for local dev
- `pterodactyl`: panel `url`, application `apiKey`, client `clientKey`
- `jobs`: background job toggles and intervals (egg sync, server reconcile)
- `packages`: resource tiers (memory/disk/CPU/slots) and `defaultPackage`
- `store.prices`: per-unit credit prices for extra resources
- `locations`: region definitions; `id` must match Pterodactyl location IDs
- `oauth.discord`: optional Discord OAuth2 settings (`enabled`, `clientId`, `clientSecret`, `redirectUri`)
- `discord`: bot token and guild ID for guild role checks
- `billing`: credits-per-USD rate, Stripe keys, anti-abuse limits
- `api.management`: API key for the management API (credit management / external integrations)

#### Database URL protocols

Schokr-Panel supports multiple databases through Bun.SQL and infers the adapter from the URL scheme:

- SQLite (recommended for local dev):
  - `sqlite://./data/altare.db` (relative to `packages/server`)
  - `file://./data/altare.db`
  - `:memory:` (for tests)
- Postgres:
  - `postgres://user:pass@host:5432/dbname`
  - `postgresql://user:pass@host:5432/dbname`
- MySQL:
  - `mysql://user:pass@host:3306/dbname`
  - `mysql2://user:pass@host:3306/dbname`

On startup the DB layer creates tables and adds missing columns from `packages/server/schema.yml`
(additive automatic migrations). The local conformance suite covers SQLite. PostgreSQL/MySQL adapter paths
require isolated schema, query, and concurrency verification before changing a deployment's database engine.

#### Redis

Set `redis.url` to your Redis instance; `redis://127.0.0.1:6379` for local dev. `allowInMemoryFallback: true`
lets the server run without Redis (dev/tests only).

#### Pterodactyl

Provide `url`, `apiKey` (application key), and `clientKey` (client key). Background jobs reconcile servers and
sync eggs at the configured intervals. Schokr-Panel assumes you are running Cryogenic, our Rust-based replacement
for Wings.

Console WebSockets originate from the API. Configure node access for the panel and API, and keep node
credentials and service account keys private.

### Testing

```bash
bun run check           # formatting, lint, types, all local suites, production web build
bun run test:coverage   # 100% coverage gate for pure economy policy
bun run test:mutation   # Stryker policy and database-service checks, 95% minimum
```

The server suite uses migrated in-memory SQLite, a development Redis fallback, and fake local provider
services. Its preload blocks non-loopback fetches. Vitest covers browser regressions and the pure economy
package; Bun runs the real SQL service tests. Live-panel tests are opt-in through `bun run test:live`.

See [architecture and research](docs/architecture.md), [testing and mutation reports](docs/testing.md), and
[rollout, webhook setup, and historical account recovery](docs/operations.md).

### Tooling

```bash
bun run lint        # oxlint
bun run lint:fix
bun run fmt         # oxfmt (2-space, single quotes, 120 cols)
bun run fmt:check
bun run typecheck   # strict checks for all four workspaces
```

See [CONTRIBUTING.md](CONTRIBUTING.md) for the engineering standards.

### Attribution Requirement

This project is licensed under the Nexus-Schokr Open Source License. Public deployments must include visible attribution in the site footer.

### Copyright

Copyright (c) Nexus-Schokr, Inc. All rights reserved. A project by Matt James.
