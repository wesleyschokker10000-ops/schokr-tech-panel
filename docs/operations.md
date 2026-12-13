# Operations and rollout

This change does not restore historical credits, clear existing bans, access production, or deploy the app.
Use the verified build and local test results as the software validation; review real account history
through the existing administrative process.

## Runtime and migration

1. Use Bun 1.4.3 or newer, Redis 7.2 or newer, and the application's existing database engine. Node 24 is needed
   for the repository's development verification tools.
2. Preserve the deployment configuration and encryption key. Generate a strong key for a new installation
   with `openssl rand -hex 32`; the example placeholder is rejected. Existing encrypted credentials retain
   their existing format and key interpretation.
3. Back up the database using the deployment's normal backup procedure. Schema changes are additive:
   durable claims, replay records, review records, AFK sessions, identity reservations, control reservations,
   ledger provenance, and payment currency. Existing tables and columns are retained.
4. Stop old API instances before starting the new reward worker. Old Redis-based AFK accrual and the new SQL
   accrual must not run together. The new process drains its workers on SIGTERM/SIGINT.
5. Run `bun run build`, then `bun run start`. Set `redis.allowInMemoryFallback: false` in production. The
   development fallback is process-local and is not a shared production session or rate-limit store.
6. Coordinate native client releases with this API update. Android/iOS sources request `servers` on their
   SSE stream; older binaries using manual attach/detach need an upgrade. Those endpoints and the raw node-token
   endpoint return 410. Build and validate native releases with their respective SDKs before distribution.

The tested migration path is SQLite. Other adapters need isolated conformance tests before an engine change.
Foreign-key enforcement is enabled for SQLite. Historical orphaned rows are not silently deleted or repaired.

## Trusted proxies and permissions

`server.trustProxyHeaders` defaults to false. Enable it only when traffic arrives through a controlled reverse
proxy that overwrites client-supplied forwarding headers and prevents direct access to the API listener.
Otherwise Bun's socket address is used for network limits. Shared networks are rate-limited; an IP address
alone does not cause automatic balance confiscation or an account ban.

Default members can view a wallet but cannot spend it. Review existing custom roles and explicitly grant
`wallet:transfer`, `wallet:manage`, `store:purchase`, or `billing:manage` where needed. A deleted role grants no
permissions until an owner reassigns the member. Console connections now use the API stream; keep Wings credentials and service keys private.

## Payment webhook

In the Stripe account's webhook settings, add `https://YOUR_API_HOST/api/billing/webhook` and subscribe to:

- `checkout.session.completed`
- `checkout.session.async_payment_succeeded`
- `payment_intent.succeeded` if the legacy intent flow is used

Put that endpoint's signing secret in `billing.stripe.webhookSecret`, alongside the existing Stripe secret
key. Use the secret for that endpoint and environment. The raw request body must reach the API unchanged.
No user bearer token is required; the Stripe signature authenticates the request.

Check delivery results in Stripe after deployment. Failed ledger writes leave an order uncredited and
eligible for redelivery. Paid orders replay without another credit. Amount/currency mismatches require
review; never bypass verification or repair a payment by resetting the user's wallet. Existing orders without
a stored currency use the configured currency. Browser confirmation remains available during webhook setup.

## Historical economy penalties

The new scan records reviews instead of changing balances or account access. Existing locked accounts remain
locked until staff review them. Repeatedly granting credits to a locked account is not a repair workflow.

1. Review the user's ledger, the original reset/lock reason, and the source of the inflow. Separate legitimate
   purchases, staff compensation, and earned rewards.
2. An administrator can clear the economy lock with
   `POST /api/admin/users/USER_ID/economy/unlock` and a JSON `reason` of 8–512 characters. The operation is audited
   and does not change the balance or clear an independent ban.
3. Use the existing ban-management workflow if a ban was also applied and staff determine it was incorrect.
4. If credits were wrongly removed, restore the reviewed amount once through the management API with a unique
   `Idempotency-Key` and a reason identifying the case. Keep that key for a retry after a lost response.
5. Review `GET /api/admin/economy/reviews`; signals are evidence for investigation, not automatic guilt.

Durable reward identities prevent new team/account churn from resetting claims. Legacy claims without enough
identity history cannot reconstruct previously deleted accounts; historical investigations still need their
original evidence. This implementation does not invent missing balances or issue blanket compensation.

## Uncertain external actions

A console command or restart with an uncertain provider response is reserved. Inspect console output and
server state before submitting a new intent. Identical completed intents replay successfully. Failed automatic
snapshots pause their schedule and receive a transactionally recorded refund when the failure is observed;
inspect pending charge/refund history after a process crash or an ambiguous panel outcome before re-enabling.

Boost or other reward integrations outside this repository should send a stable event-derived idempotency key
to the management API. The API prevents duplicate keyed adjustments; it cannot infer that two independently
submitted staff gifts represent the same external event.

### Nexus-Schokr Plus and team snapshot storage

Nexus-Schokr Plus is a team subscription, billed at USD 7.99 per month. It adds 4 GiB RAM,
20 GiB disk, 100% CPU and two server slots without modifying purchased extras. The
paid-through date is authoritative: incomplete checkouts and unpaid renewals do
not grant a future period. Cancellation is available through Billing's customer
portal and takes effect at the end of the paid period. Existing servers and
retained snapshots are not destroyed on downgrade; new consumption is restricted
to the remaining entitlement. Purchased allocation slots return to the team when
a server is deleted.

Subscribe the console's signed Stripe webhook to `checkout.session.completed`,
`checkout.session.async_payment_succeeded`, `payment_intent.succeeded`,
`customer.subscription.created`, `customer.subscription.updated`,
`customer.subscription.deleted`, `invoice.paid`, and `invoice.payment_failed`.
Set `billing.stripe.webhookSecret` to this endpoint's signing secret. The monthly
price and customer portal configuration are created idempotently on first use.
The portal exposes invoices, payment method updates and end-of-period cancellation.

Snapshots use independent objects under `team-snapshots/<team-id>/`. Supply
`SNAPSHOT_S3_ENDPOINT`, `SNAPSHOT_S3_BUCKET`, `SNAPSHOT_S3_ACCESS_KEY_ID`,
`SNAPSHOT_S3_SECRET_ACCESS_KEY`, and optionally `SNAPSHOT_S3_REGION` through a
protected service environment file. These credentials must read existing panel
backup objects and copy/write/delete the independent snapshot prefix in the same
bucket. No browser receives storage credentials or node master tokens.

When upgrading an existing deployment, initialize `team_snapshot_pools` from
three base shared slots plus the sum of previously purchased per-server slots,
then import existing cloud snapshot metadata into `team_snapshots`. Archive each
completed backup before enabling retention. Pending archives are retried by the
minute job. Server deletion blocks while snapshots are processing, archives
completed provider backups, and retains the independent objects by default.
Deleting a retained snapshot removes its object and releases the team slot. A
team cannot be deleted with retained snapshots or an ongoing subscription.

The Infrastructure admin page can require Plus for individual locations. Both
server creation and incoming transfers enforce this setting on the API; existing
servers in the location continue to work.
