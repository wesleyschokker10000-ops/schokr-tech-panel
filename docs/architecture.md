# Architecture and reliability

Nexus-Schokr is a Bun workspace coordinated by Turborepo. The web app, API, shared contracts, and economy policy
have separate packages. The package names retain `@heliactyl/*` for compatibility with existing imports.

| Package            | Responsibility                                                           | Verification                                                                |
| ------------------ | ------------------------------------------------------------------------ | --------------------------------------------------------------------------- |
| `packages/client`  | React UI, feature API factories, HTTP transport, console lifecycle       | Vitest with jsdom, strict TypeScript, Vite build                            |
| `packages/server`  | Hono routes, authorization, SQL transactions, provider adapters, workers | Bun tests against migrated SQLite and fake services; Stryker command runner |
| `packages/economy` | Integer money, daily/AFK rules, interest arithmetic, review signals      | Vitest, 100% coverage gate, Stryker Vitest runner                           |
| `packages/types`   | Shared contracts and console command normalization                       | Strict TypeScript, behavior exercised by browser and API tests              |

## Boundaries

```mermaid
flowchart LR
  UI[React feature] --> Transport[Shared HTTP transport]
  Transport --> Route[Hono validation and permissions]
  Route --> Service[Economy transaction service]
  Service --> SQL[(SQL balances, claims, ledger, replay results)]
  Route --> Provider[Stripe / Pterodactyl adapter]
  Provider --> Console[Managed console connection]
  Console --> Events[Authorized live events]
  Events --> UI
  Policy[Pure economy policy] --> Service
```

`client/src/api/client.ts` composes feature factories from `api/domains/`. URL construction, error parsing,
authentication, and request keys live in `api/transport.ts`. A transport error is an `Error` carrying an HTTP
status. Components retain a request key when retrying an uncertain transfer or control action.

Routes validate untrusted JSON, resolve current membership and permissions, call a service, then publish
updates. Financial mutations belong in `server/lib/wallet/`, `lib/rewards/`, and `lib/billing/`, rather than
being repeated in route handlers. Provider calls do not belong inside a retried wallet transaction.

## Money invariants

Amounts are integer cents, never coerced strings or rounded fractional cents. The technical ceiling is
2,000,000,000 cents, below the signed SQL integer limit. Invalid amounts and overflows reject an operation;
they never reset a balance. Savings and staking interest use integer basis points and `BigInt` arithmetic.
For example, 4,100 cents at 0.1% for 30 days earns exactly 123 cents; floating-point multiplication could
previously truncate that result to 122.

`changeWalletBalance` receives an active transaction handle. A conditional SQL update enforces both balance
bounds, and its ledger entry is written in the same transaction. A ledger error rolls back the balance.
Transfers lock participating wallets in a consistent order and write both sides together. Pocket transfers
also include interest settlement and staking-lock changes in their transaction. A new deposit earns no
interest for time before that deposit.

`runEconomyOperation` records a scoped idempotency key, request fingerprint, and result with the mutation.
Replaying the same key and payload returns the committed result. Reusing a key for a different payload
returns a conflict. If a commit acknowledgment is lost, the service checks the durable result before
reporting failure. Callers must keep the key for the same intent after a network failure.

Store entitlements, allocation slots, snapshot slots, staff adjustments, referral awards, daily claims,
AFK accrual, and payment credits use the transaction services. Snapshot slot purchases commit the local
entitlement and debit together; the panel limit is synchronized before snapshot use. Automatic snapshot
charges and refunds have distinct durable keys. A failed automatic backup pauses its schedule rather than
creating and refunding backups repeatedly after an uncertain panel response.

## Rewards and abuse prevention

Daily rewards belong to an identity and UTC date. Only a team's owner can direct their daily reward to
that team. Durable `reward_claims` survive team and account deletion. Linked Discord identities prevent
account recreation from resetting a claim; the user ID also connects claims made before linking Discord.
Legacy timestamps are considered when initializing the durable history.

Referral attribution at signup pays nothing until both Discord accounts pass the guild check. The payout
transaction rechecks account state, attribution, verified identity, the 48-hour window, and the inviter's
rolling limit. `referral_discord_claims` prevents the same invitee identity from earning another signup
award. Durable inviter claims preserve the rolling limit across account recreation. Both rewards and their
ledger entries commit together. Current legacy referral rows still count toward the limit.

AFK presence is stored in SQL, with one session per user and identity. Heartbeats only extend an unexpired
session. Workers conditionally claim an eligible minute, recheck permissions and account state, and credit
it immediately with history. Multiple workers cannot pay the same minute twice. App shutdown drains
workers and jobs before closing the database.

The abuse scan creates review records from earned-credit provenance and transfer-source patterns. Staff
gifts, purchases, and refunds do not become suspicious earned income merely because they are large. The
scanner does not confiscate balances, ban users, or lock accounts. Existing historical penalties need a
staff review; see [operations](operations.md).

## Authorization and identity

Wallet visibility, transfers, pocket management, store purchases, and billing management have distinct
permissions. Default team members receive visibility without spending authority. Missing custom roles grant
no permissions. A delegated member manager can only assign permissions and scopes they already hold.
Deleting a custom role does not grant its members the broader default role.

Sessions are checked against current SQL session and user state as well as the Redis cache. Bans and session
revocation therefore take effect without waiting for a cached token to expire. Password changes revoke the
other sessions. Signup and account changes reserve normalized email and username keys transactionally;
case changes and supported mailbox aliases cannot win a concurrent signup race.

Forwarding headers are trusted only when `server.trustProxyHeaders` is explicitly enabled. Otherwise rate
limits use the socket peer supplied by Bun, including forwarded API requests. Counters use atomic increments.
Authentication and checkout limits fail closed when atomic storage is unavailable. JSON request limits and
bounded strings prevent oversized login, command, and financial payloads.

## Console and live events

The browser subscribes to an authenticated SSE stream and requests the servers it needs. That stream owns
its relay references, including cleanup after disconnect, revocation, or failed startup. The server coalesces
simultaneous connection attempts and shares one upstream socket per server. Node credentials stay on the
server; application permissions remain authoritative for live output. Legacy direct-token and manual
attach/detach endpoints return a reconnect instruction instead of exposing a second transport.

The relay has authentication and handshake deadlines, reconnects after a provider failure, and protects
against detached credential requests opening stale sockets. Adding a viewer replays cached output only to
that viewer. Changing pages while credentials are pending cannot strand the new viewer on a detached
connection attempt.

Android and iOS request the same scoped stream. Android collection follows the console ViewModel lifecycle;
iOS cancels its stream task on exit. Connection indicators use the relay's connection event. Older binaries
using manual attach/detach need the coordinated upgrade described in [operations](operations.md).

Command and power buttons use one REST control path. A synchronous submission guard handles duplicate DOM
events; repeated Enter and IME composition do not submit twice. Minecraft command verbs are normalized on both
client and server while preserving argument case. Other software retains command case.

A control action is reserved before contacting the provider. Completed keys replay safely. An uncertain
provider outcome remains reserved and must be checked in the console before creating a new intent; an
unacknowledged restart is not automatically sent through another transport.

SSE checks the current session, membership, permission, and server scope before delivering private events,
including cached output. Session checks on keepalive also close revoked streams. An observer failure cannot
turn an already committed credit operation into an HTTP failure. Console replay is bounded to 100 events per
active tenant; financial and membership snapshots are not replayed. A slow consumer is disconnected when
its authorization or output queue reaches the bound, releasing its relay references before reconnecting.

## Payments

Browser confirmations and signed Stripe webhooks call the same fulfillment transaction. The purchase state,
first-purchase bonus, credit, and ledger commit together. Different simultaneous purchases serialize their
bonus check, so only one receives the welcome bonus. Provider amount and currency must match the persisted
order. Webhooks verify the exact raw request body and signing header before any fulfillment.

Configure `POST /api/billing/webhook` for browser-independent recovery. Retried or duplicate deliveries do
not credit a purchase twice. A failed ledger leaves the purchase eligible for a later delivery. The local
suite signs webhook payloads offline and tests bad signatures, stale timestamps, mismatched amounts,
concurrent deliveries, and recovery. It does not charge a card or contact Stripe.

## Browser experience

The first visit follows `navigator.languages` in preference order, with regional-tag matching and English
fallback. An explicit language choice persists; automatically detected choices do not mask a later browser
preference change. No geographic lookup or forced language modal is needed. The translator tracks the text
React last rendered so updates do not restore stale labels.

CAP-enabled login and registration show a challenge and require its token. Transfers accept exact decimal
credits, explain recipient formats, prevent duplicate submissions, and keep replay keys through uncertain
responses. A failed history refresh is reported separately from a successful transfer. Wallet controls
respect the user's spending permissions. Balance events trigger an authoritative wallet read, including after
stream reconnection, and stale responses cannot replace a newer balance. Wallet load errors offer a retry.

## Research and design rationale

These decisions combine local reproductions with primary documentation; they are not a reconstruction of
individual production incidents.

- [OWASP business logic security](https://cheatsheetseries.owasp.org/cheatsheets/Business_Logic_Security_Cheat_Sheet.html):
  protect workflow invariants under retries, account churn, and concurrency. Here, unique claims and SQL
  transactions enforce those invariants even when the browser is bypassed.
- [Bun SQL transactions](https://bun.sh/docs/runtime/sql): transaction handles define the unit of work.
  SQLite's shared connection additionally needs isolation from root queries; `db/sqlite.ts` queues operations
  and routes transaction-local helper queries through the active handle. PostgreSQL/MySQL keep native pooling.
- [Stripe fulfillment](https://docs.stripe.com/checkout/fulfillment?payment-ui=stripe-hosted) and
  [webhook verification](https://docs.stripe.com/events/manage-webhook-endpoints): browser redirects alone are
  insufficient for delivery. Signed events and duplicate-safe fulfillment provide recovery after disconnects.
- [Stripe idempotency](https://docs.stripe.com/api/idempotent_requests): bind a retry key to the original input.
  Nexus-Schokr uses a durable local fingerprint and result for its own financial operations.
- [React effect lifecycle](https://react.dev/reference/react/useEffect): connection setup needs matching cleanup
  and protection against stale asynchronous completions. Strict Mode tests exercise this explicitly.
- [Browser language preferences](https://developer.mozilla.org/en-US/docs/Web/API/Navigator/languages): choose a
  supported language from the user's ordered preferences, while preserving explicit overrides.
- [Turborepo caching](https://turborepo.dev/docs/crafting-your-repository/caching): cache reproducible build/type
  outputs. Tests, coverage, and mutations run uncached so a previous pass cannot conceal an untested change.
- [Stryker Vitest runner](https://stryker-mutator.io/docs/stryker-js/vitest-runner/) and
  [configuration](https://stryker-mutator.io/docs/stryker-js/configuration/): use test-level mutation coverage
  for the pure policy, and a command runner for native Bun.SQL service tests. Both enforce a 95% floor.
- [Oxlint type-aware linting](https://oxc.rs/docs/guide/usage/linter/type-aware.html): check promises and hook
  dependencies alongside ordinary correctness rules. See [testing](testing.md) for deliberate exceptions.

## Verification limits

The default database suite validates migrated SQLite, not PostgreSQL/MySQL conformance. Existing adapter
selection remains available, but changing a deployment's database engine requires separate schema/query and
concurrency verification. Native Android/iOS builds and live Stripe/Pterodactyl behavior are outside these
local checks. Review operational configuration and historical data separately; no production data was used
or modified for this work.
