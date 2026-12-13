# Testing and quality gates

Use Bun 1.4.3 or newer for the application and package management. Node 24 is used in CI for Vitest, Stryker,
and the other development tools; Stryker 10 requires Node 22 or newer. Install with the committed lockfile:

```bash
bun install --frozen-lockfile --ignore-scripts
bun run check
bun run test:coverage
bun run test:mutation
```

`check` runs formatting, lint, strict TypeScript, all local test suites, and the web production build.
Turborepo orders shared-package type checks before dependent tests. Test, coverage, and mutation tasks are
uncached. `test:mutation` is a separate, slower gate and is also required by CI.

## Suites

| Command                               | Scope                                                            |
| ------------------------------------- | ---------------------------------------------------------------- |
| `bun run test`                        | All workspace tests through Turbo                                |
| `bun run test:server`                 | Native Bun API/database tests                                    |
| `bun run --cwd packages/client test`  | React and browser regressions in Vitest/jsdom                    |
| `bun run --cwd packages/economy test` | Pure money and reward policy in Vitest                           |
| `bun run test:coverage`               | Pure policy: 100% statements, branches, functions, and lines     |
| `bun run test:mutation`               | Pure policy plus actual SQL wallet, reward, and payment services |

The backend's test preload blocks non-loopback `fetch`. Fixtures read the example configuration, use a fresh
in-memory SQLite database, force an unavailable loopback Redis endpoint with the development fallback, and
run fake Pterodactyl services. Discord and Stripe signature cases use local stubs or offline cryptography.
Tests never read the ignored deployment configuration. Live-panel tests remain opt-in and are not CI gates.

The SQL tests exercise races with `Promise.all`, ledger-trigger fault injection, lost commit acknowledgments,
idempotency conflicts, team/account recreation, identity linking, permission changes during a worker tick,
UTC boundaries, signed payment deliveries, and exact balance/ledger outcomes. A single-process SQLite test is
not evidence of PostgreSQL/MySQL conformance.

## Mutation testing

`packages/economy/stryker.config.json` mutates the executable policy and uses the Vitest runner.
`packages/server/stryker.config.json` mutates transaction services and payment validation with Bun tests via
the command runner. Native Bun.SQL cannot run inside a Node Vitest worker, so the backend runner deliberately
uses `coverageAnalysis: off`. A command-runner report counts the executed command as one test; that command
runs the named database regression files.

Both configurations fail below **95%**. A survivor requires review: it may expose an assertion gap, redundant
validation, or an equivalent mutation. Add a behavioral regression for a real gap; do not lower the threshold
to pass. A high mutation score measures the configured scope, not universal security or code coverage.

Reports are generated locally in:

- `packages/economy/coverage/`
- `packages/economy/reports/mutation/mutation.html` and `mutation.json`
- `packages/server/reports/mutation/mutation.html` and `mutation.json`

CI uploads coverage and mutation reports, including reports from failed runs. Generated reports, sandboxes,
build output, and Turbo caches are ignored by Git.

## Lint policy

Oxlint treats correctness, suspicious patterns, and performance diagnostics as errors, with warnings denied.
It also checks strict equality, unsafe dynamic evaluation, promise executors, floating promises, misused
promises, and React hook dependencies. `oxlint-tsgolint` supplies the type-aware checks. Application code
cannot introduce explicit `any`; fixtures have scoped test exceptions.

Sequential awaits remain allowed because transaction locks, stream backpressure, bounded worker pools, and
ordered file operations need them. Immutable object construction is allowed. Function placement, underscore
names, and event-listener style are not correctness gates. Assertions at typed SQL/JSON boundaries and numeric
normalization are reviewed with their schemas rather than rejected indiscriminately by style rules.
The SQLite proxy deliberately binds native methods through `Reflect.apply`, so its unbound-method exception
is file-scoped. These exceptions do not disable promise handling or hook checks in application code.
