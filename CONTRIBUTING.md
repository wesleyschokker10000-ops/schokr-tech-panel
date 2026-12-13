# Contributing

Engineering standards for Heliactyl Next. PRs are expected to meet all of them.

## Release versions

For every application update after 20.11.0, run `bun run release:patch` once. It synchronizes the root and workspace package versions, module manifests, example configuration, and lockfile. Preview with `bun run release:patch --dry-run`.

Commit the version change before the final production build. The footer embeds the current source commit, and builds run without the Turbo cache to keep that metadata accurate. When building an archive without Git, set `APP_COMMIT` to the full source commit SHA. The server takes its runtime version from the root package manifest, preserving deployment secrets and configuration.

## Bun-first

- Bun >= 1.4.3 is the application runtime and package manager: `bun install`, `bun run <script>`, `bun test`.
  Node 24 is used for Vitest, Stryker 10, and the development tools. Do not add another package-manager lockfile.
- Prefer Bun APIs over `node:` equivalents where a natural one exists: `Bun.serve` for HTTP, `Bun.file` for
  file access, Bun.SQL (`bun`'s `SQL`) for databases, `Bun.password` for hashing. `node:` modules are fine
  where Bun has no counterpart (e.g. `node:crypto` primitives, `node:fs/promises` directory walks).

## TypeScript: strict, zero `any`

- Both packages compile under `strict`. `any` is banned (`typescript/no-explicit-any` is an oxlint **error**;
  the rule is relaxed only in test files).
- At boundaries (request bodies, DB rows, external API responses), accept `unknown` and narrow: validate with
  zod, or define a row/response interface and cast once at the query/fetch site — not throughout the code.
- DB row interfaces (e.g. `TenantServerRow`) must mirror the columns declared in
  `packages/server/schema.yml`.

## Validation at API boundaries

- Request bodies are validated with **zod** at the route handler. On failure return the standard 400 payload —
  use `zodErrorResponse` (`lib/schemas.ts`): `{ error: <first message>, details: [{ path, message }] }`.
- Don't trust `c.req.json()` shapes beyond the schema you parsed.

## Formatting, linting, CI gates

```bash
bun run fmt         # oxfmt: 2-space indent, single quotes, 120-col width
bun run fmt:check
bun run lint        # oxlint (.oxlintrc.json)
bun run lint:fix
bun run typecheck   # strict checks for all workspaces through Turbo
bun run test        # Bun SQL/API suites and Vitest browser/policy suites
bun run test:coverage
bun run test:mutation
```

A PR is mergeable when `bun run check`, `bun run test:coverage`, and `bun run test:mutation` all pass. CI runs
these gates without production secrets. See [testing](docs/testing.md) for scopes and report locations.

## Module conventions (server)

- A module is a directory under `packages/server/modules/` whose `index.ts` default-exports
  `{ manifest, register }`. The manifest declares `name`, `author`, `targetVersion`, optional `description`
  and `dependencies` (registration is dependency-ordered).
- One route file per concern in `modules/<name>/routes/` (e.g. `login.ts`, `backups.ts`); the module
  `index.ts` only mounts routers.
- Shared logic goes in `lib/<area>/` (guards, validation, queries, mappers), not duplicated across modules.
- New tables and columns are declared in `schema.yml`; migrations are additive only — never rename or drop
  columns in place.

## Testing conventions

- Tests are **hermetic by default**: in-memory SQLite, in-memory Redis fallback, and the fake Pterodactyl
  panel from `tests/helpers.ts` (`makeTestApp`, `startFakePanel`). A preloaded network guard rejects any
  non-loopback `fetch`, so a test that reaches for the real panel fails loudly.
- Live-panel suites gate on `process.env.LIVE_TESTS === '1'` and run via `bun run test:live`.
- One test file per area in `packages/server/tests/` (e.g. `wallet.test.ts`, `servers-rbac.test.ts`). Add to
  the existing file for the area before creating a new one.
- `test.todo` policy: do not land todos. Convert the todo into a real test, or fix the underlying issue,
  within the same PR.

## Comments

- Comments state **non-obvious constraints, intent, or workarounds** — why the code is the way it is. They
  never narrate edits ("changed X to Y"), restate what the code plainly does, or reference the review/PR.
- Use `/** ... */` JSDoc on exported functions, services, and types; short `//` notes inline, sparingly.
- A comment that no longer matches the code is a bug: update it or delete it in the same change.

## Commits

- Imperative subject line ("Add wallet pocket interest job", not "Added" / "Adds").
- The body explains **why** — context, trade-offs, anything a future reader can't get from the diff.

## Security

- No secrets in code, fixtures, or logs. Secrets live in `config.yml`, which is gitignored; `config.yml.example`
  carries only `CHANGE_ME` placeholders.
- Compare secrets and API keys with timing-safe equality, never `===` — see
  `lib/management-api/auth.ts`, which hashes both sides and uses `timingSafeEqual`.
- Credentials stored at rest (e.g. tenant Pterodactyl passwords) are encrypted with AES-256-GCM using
  `security.encryptionKey`.
