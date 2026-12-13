# Nexus-Schokr / Schokr-Panel Panel — Android Client API Reference

Definitive integration reference for building a native Android (Kotlin + Jetpack Compose + Material 3) client against the Nexus-Schokr/Schokr-Panel game-server hosting panel.

---

## 1. Auth & session model

### 1.1 Token format and lifetime

- Session tokens are bearer tokens with the wire format `UUID.HEX` (e.g. `f47ac10b-58cc-4372-a567-0e02b2c3d479.a1b2c3d4e5f6...`). Treat them as opaque strings.
- TTL is server-configured (`security.sessionTtlSeconds`, default **7 days**; some modules note a 24h default — assume the value can vary and always handle 401 by re-authenticating). Tokens live in Redis, optionally mirrored to a `user_sessions` table for auditing.
- Cookie and bearer token are **interchangeable** — both represent the same session. If both are sent, the **bearer token takes precedence**.

### 1.2 The two auth mechanisms (choose ONE strategy for the app)

A mobile client can authenticate every request in either of two ways:

1. **Bearer token (recommended for native Android).** Extract `token` from the login/register response, store it securely, and send `Authorization: Bearer <token>` on every protected request. This is what the reference React client does (stored under localStorage key `manhattan_token`). It avoids all cookie-domain pitfalls (see Gotchas) and works regardless of host/domain.
2. **Cookie jar (works automatically with OkHttp).** The server sets an `httpOnly` cookie named **`altare_session`** on login/register. OkHttp with a `CookieJar` will replay it automatically.

`altare_session` cookie attributes set by the server:

- `Path=/`
- `HttpOnly` (so JS can't read it — irrelevant on native, but note the value is not exposed via document.cookie; you get the token from the response body instead)
- `Secure` (always — only sent over HTTPS)
- `SameSite=Lax`
- `Max-Age=<ttl seconds>`
- `Domain=.altare.sh` **only if** the request `Host` header matches the altare.sh domain. On a self-hosted/custom host, no Domain attribute is set (host-only cookie).

> Recommendation: Use the **bearer token** strategy as the primary mechanism. It is explicit, host-agnostic, and required anyway for the SSE stream (which cannot set custom headers — see §4). Optionally also install an OkHttp `CookieJar` as a belt-and-suspenders fallback.

### 1.3 What a mobile client must send on every request

- Protected REST endpoints: `Authorization: Bearer <token>` header. JSON bodies require `Content-Type: application/json`.
- SSE stream: token via the `?token=<token>` query parameter (EventSource/SSE cannot set headers). The same endpoint also accepts the Bearer header if you implement SSE over a raw OkHttp call.
- Tenant-scoped endpoints additionally embed the tenant id in the URL path (`/api/tenants/{tenantId}/...`) — there is **no tenant header** (see §3).

### 1.4 Login flow

```
POST /api/auth/login
Content-Type: application/json
{ "identifier": "<email-or-username>", "password": "<min 8 chars>", "capToken": "<optional>" }

→ 201/200  { "token": "<bearer>", "userId": "<uuid>" }   + Set-Cookie: altare_session=...
```

Then persist `token`, and call `GET /api/auth/me` (or `GET /api/user/me`) to load the profile.

Errors: 400 (invalid payload / CAP failed), 401 (bad credentials), 429 (rate limit: 10 / 60s per IP).

### 1.5 Registration flow

```
POST /api/auth/register
{ "email": "<valid email>", "username": "<3-32>", "password": "<8-128>",
  "referralCode": "<optional, case-insensitive>", "capToken": "<optional>" }

→ 201  { "token": "<bearer>", "userId": "<uuid>" }   + Set-Cookie: altare_session=...
```

Side effects: first registered user becomes admin (`isAdmin=true`); a **default tenant + Pterodactyl account are created automatically**. After register, treat identically to login (persist token, fetch profile, fetch tenants).

Errors: 400 (validation / CAP), 409 (email or username taken), 429 (5 / 3600s per IP), 503 (tenant/Pterodactyl provisioning failed).

### 1.6 CAP (Cloudflare Turnstile)

Optional, controlled by server config (`security.cap.enabled`, surfaced in `/config.json` under `cap`). If enabled, login/register require a CAP token. The field is accepted under any of `capToken`, `cap-token`, or `token`. The client learns whether CAP is enabled (and the `siteKey`/`widgetApiEndpoint`) from `/config.json`.

### 1.7 /me — current user

Two equivalent endpoints exist:

- `GET /api/auth/me` → `{ user: { id, email, username, discordId, googleId, avatarUrl, hasPassword, isAdmin, createdAt, updatedAt } }`
- `GET /api/user/me` → `{ user: { id, email, username, discordId, googleId, avatarUrl, hasPassword, isAdmin, maxTenants, createdAt, updatedAt } | null }`

Use `/api/user/me` — it additionally returns `maxTenants` and returns `{ user: null }` (rather than 404) when the token is invalid/expired, which is cleaner to handle. Auth: bearer/cookie. 401 if unauthenticated.

### 1.8 Logout

```
POST /api/auth/logout   (bearer or cookie)
→ 200 { "ok": true }    + clears altare_session cookie
```

Always returns 200, even if not authenticated. On the client: clear the stored token and any cookie jar, drop user state, and close the SSE stream.

### 1.9 Account management

- `PATCH /api/auth/account` — `{ email?, username? }` → `{ ok: true }`. 409 if taken.
- `POST /api/auth/account/password` — `{ currentPassword, newPassword }` → `{ ok: true }`. 401 if current password wrong; 429 (5 / 900s per user).
- `POST /api/auth/account/unlink` — `{ provider: 'discord' | 'google' }` → `{ ok: true }`. 400 with `code: 'needs_conversion'` if it's the only auth method.
- `POST /api/auth/account/convert` — `{ email, username, password }` → `{ ok: true }`. Converts an OAuth-only account to password-based. 400 if password already set.
- `DELETE /api/auth/account/delete` — → `{ ok: true }` (revokes session). 400 if the user still owns tenants (must delete tenants first).

### 1.10 Sessions & audit (device management)

- `GET /api/auth/sessions?page=1&pageSize=20` → `{ items: [{ id, createdAt, expiresAt, isCurrent, ip, userAgent }], meta: { page, pageSize, total, hasMore } }`
- `DELETE /api/auth/sessions/:id` → `{ ok: true }` (revoke a specific device; returns 200 even if id unknown).
- `GET /api/auth/audit?page=1&pageSize=20` → `{ items: [{ id, action, actorType, ip, userAgent, metadata, createdAt, tenantId, actorEmail, actorUsername }], meta: {...} }`

### 1.11 OAuth flows

**Discord (account linking only — Discord login is disabled):**

- `GET /api/auth/discord/link?redirect=<url>` (authed) → `{ url: "<discord authorize url>" }`. Open this in a Custom Tab / browser.
- `GET /api/auth/discord/callback?code=&state=` (public) → 302 redirect to `https://altare.sh/account?discord_linked=true`. The mobile client should intercept the redirect/deep-link and then re-fetch `/api/user/me`.
- `GET /api/auth/discord/login` → always 403 (disabled by design).

**Nexus-Schokr OAuth 2.0 (this panel acting as an OIDC provider — relevant only if your app is also an OAuth client of Nexus-Schokr, e.g. "Sign in with Nexus-Schokr"):**

- `GET /api/auth/altare/.well-known/openid-configuration` (public) → OIDC discovery doc.
- `GET /api/auth/altare/authorize` (authed; redirects to `/login?from=...` if not) — params `response_type=code`, `client_id`, `redirect_uri` (must exactly match configured `redirectUris`), `state?`, `scope?` (default `openid profile email`), `code_challenge?`, `code_challenge_method?` (`S256` default, or `plain`). → 302 to `{redirect_uri}?code=&state=`. Code valid 5 minutes.
- `POST /api/auth/altare/token` (public; form-encoded or JSON) — `grant_type=authorization_code`, `code`, `client_id`, `redirect_uri`, `client_secret?` (if client has one), `code_verifier?` (required if PKCE was used). → `{ access_token, token_type: "Bearer", expires_in, scope }`.
- `GET /api/auth/altare/userinfo` (Bearer or cookie) → `{ sub, email, preferred_username, name, avatar_url }`.
- `GET /api/auth/altare/openapi.json`, `GET /api/auth/altare/docs` — machine/human docs.

Scopes: `openid`, `profile`, `email`. PKCE: S256 and plain supported. For a native Android app implementing "Sign in with Nexus-Schokr," use **authorization code + PKCE (S256)** with a public client (no secret).

### 1.12 Error response convention

There is **no JSON envelope**. Success returns the raw payload. Errors return either `{ "error": string }` or `{ "message": string }` (and sometimes a `details` array for per-field validation messages, plus occasionally a `code` field e.g. `needs_conversion`). For non-JSON error bodies, fall back to the HTTP status text. Status codes: 400 validation, 401 auth, 403 disabled/forbidden, 404 not found, 409 conflict, 410 gone, 429 rate limit, 500/502/503 server/upstream.

---

## 2. Base URL & config

### 2.1 Discovery via `/config.json`

The client fetches `/config.json` (relative to the host the user enters) at startup. Shape:

```json
{
  "apiBaseUrl": "/" | "https://api.altare.sh/" | "/some/path",
  "developer": false,
  "locationFlags": { "<slug>": "<flag/emoji>" },
  "cap": { "enabled": false, "siteKey": null, "widgetApiEndpoint": null }
}
```

Fallback if fetch fails or is invalid: `{ apiBaseUrl: "/", developer: false }`. Parse loosely (ignore unknown fields).

### 2.2 Resolving `apiBaseUrl`

When `apiBaseUrl === "/"` (generic), the reference client infers:

- `localhost`/`127.0.0.1` (no port) → keep `/`
- `altare.sh` domain → rewrite to `https://api.altare.sh/`
- everything else → keep `/`

For Android there is no "current origin," so the user/app must supply a concrete base host (see Gotchas §8). Algorithm:

1. User enters a panel URL (e.g. `https://panel.example.com`).
2. Fetch `https://panel.example.com/config.json`.
3. If `apiBaseUrl` is an absolute URL → use it as the API base. If it is `/` or a relative path → resolve it against the entered host (`https://panel.example.com` + path).
4. Normalize: ensure the base ends with a trailing `/`.

### 2.3 The `/api` prefix and root forwarding

- All endpoints are documented with the `/api` prefix (e.g. `/api/auth/login`).
- **Every `/api/*` route is also forwarded at the root** (e.g. `/auth/login`, `/core/health`, `/tenants/:id/servers`) via `registerApiForwards`. Prefer the `/api/...` form everywhere; treat root forms as equivalent aliases.
- URL build rule: `base (with trailing slash) + path-without-leading-slash`. Example: base `https://api.altare.sh/` + `api/auth/login` → `https://api.altare.sh/api/auth/login`.

---

## 3. Active tenant model

**Tenant context is per-request, via the URL path parameter `/:tenantId` — never a header, never session state.**

- There is **no `X-Tenant-Id` header** and no server-side "active tenant" concept.
- Every tenant-scoped route begins `/api/tenants/{tenantId}/...`.
- The bearer token identifies the user; membership + RBAC are verified per `tenantId` per request (`requireMember()` → `requireMembershipRBAC()`).
- Console command/power endpoints under `/api/core/control/...` take `tenantId` in the request body. Stream scopes use `tenants` and `servers` query parameters. See §4/§5.

Android implementation:

1. `GET /api/tenants` → list of memberships (includes the user's `role` in each).
2. Let the user pick one; persist the chosen `tenantId` locally (reference client stores under `altare_selected_tenant_id`). This is purely client-side.
3. Inject that `tenantId` into the path of every tenant-scoped call.
4. Optionally `GET /api/tenants/{tenantId}/access` to learn the resolved permission set and gate UI before rendering.
5. On token change (login/logout), clear and re-fetch the tenant list.

---

## 4. Live console & stats protocol

All clients use authenticated SSE for console streaming. Node credentials stay on the API server.

### 4.1 Architecture (two layers)

1. **Server → client:** an SSE stream at `GET /api/core/updates/subscribe` carries authorized tenant events and the requested server output.
2. **Console relay:** the API keeps one Wings WebSocket per server (`tenantId:serverId`), shared across live viewers. The stream's `servers` query acquires its relay references; closing the stream releases them. Commands and power signals use HTTP.

### 4.2 Opening the SSE stream

```
GET /api/core/updates/subscribe?token=<bearer>&tenants=<tenantId1>,<tenantId2>&servers=<serverId1>,<serverId2>
Accept: text/event-stream
```

- Auth: **`?token=` query param** (EventSource cannot set headers). If you implement SSE over raw OkHttp you may instead send `Authorization: Bearer`.
- `?tenants=` comma-separated filter (subscribe only to tenants you care about). Optional.
- `?servers=` comma-separated local server IDs for console/stats/status/install events. Without it, the stream carries tenant events. Scopes are limited to 50 IDs and checked against current permissions.
- Response headers: `Content-Type: text/event-stream`, `Cache-Control: no-cache, no-transform`, `X-Accel-Buffering: no`.
- Server idle timeout for the socket is 120s; keep-alive `:ping` comments are sent every 5 seconds.

### 4.3 Wire format

SSE frames are `data: <JSON>\n\n`. There is **no `event:` field** — everything arrives as the default `message` type. Pings arrive as the comment line `:ping`.

**Handshake (first message):**

```json
data: {"type":"connected","tenantIds":["<...>"]}
```

Wait up to ~12s for this; if it doesn't arrive, close and reconnect.

**Event payloads (discriminated on `type`):**

```json
data: {"type":"console_output","tenantId":"...","data":{"serverId":"...","line":"<raw text>"}}
data: {"type":"console_connection","tenantId":"...","data":{"serverId":"...","state":"connecting|connected|failed"}}
data: {"type":"server_stats","tenantId":"...","data":{"serverId":"...","stats":{ ...unknown... }}}
data: {"type":"server_status","tenantId":"...","data":{"serverId":"...","status":"online|offline|starting|stopping"}}
data: {"type":"install_started","tenantId":"...","data":{"serverId":"..."}}
data: {"type":"install_output","tenantId":"...","data":{"serverId":"...","output":"..."}}
data: {"type":"install_completed","tenantId":"...","data":{"serverId":"..."}}
data: {"type":"credits_updated","tenantId":"...","data":{"balanceCents":12345}}
data: {"type":"afk_stats","data":{"activeCount":N,"partyMultiplier":1.2,"estimatedPerMinuteCents":X,"ratePerMinuteCents":Y}}
data: {"type":"tenant_created"|"tenant_deleted"|"server_created"|"member_added"|"member_removed"|"member_role_updated", ...}
```

- Global `afk_stats` events have no tenant ID. Validate known payloads and ignore unknown types.
- **`console_output.line` is raw text** — may contain ANSI escape codes, Unicode, or junk. Strip/normalize ANSI before rendering in Compose.
- **`server_stats.stats` has NO fixed schema.** Defensively parse. Two known shapes:
  - `{ cpu: { model, threads, used }, memory: { used, total }, disk: { used, total } }`
  - `{ cpu_absolute, memory_bytes, network_io: [...] }`
  - The CPU `used` value may be a **0–1 fraction OR a percentage** depending on Wings version — detect and normalize.
- Cached console history is replayed only after checking current permissions and the requested server scope. Financial snapshots are refreshed through the wallet API.

### 4.4 Stream-owned relay references

Request local server IDs through `?servers=`. A stream may acquire a relay only with current view or console
permission; each output event is checked against its specific permission. Closing or cancelling the stream
releases its references, including when credential fetching is still pending. The final viewer closes the
upstream connection. Manual `/attach` and `/detach` endpoints return 410; older clients must upgrade.

### 4.5 Sending commands

```
POST /api/core/control/servers/{serverId}/command
Content-Type: application/json
{ "tenantId": "<id>", "command": "<text>" }
→ { "success": true }
```

Requires `servers:console`. This is an HTTP POST (relayed to Pterodactyl Client API, which injects into stdin); output comes back over the SSE `console_output` stream. Errors: 400 (missing tenantId/command), 401, 403, 404, 500, 502.

### 4.6 Power signals

Two equivalent endpoints exist — pick one:

- **Control module:** `POST /api/core/control/servers/{serverId}/power` with body `{ "tenantId": "<id>", "signal": "start"|"stop"|"restart"|"kill" }` → `{ "success": true }`.
- **Tenants module:** `POST /api/tenants/{tenantId}/servers/{id}/power` with body `{ "signal": "start"|"stop"|"restart"|"kill" }` → `{ "ok": true }`.

Both require `servers:power`. Note the **response shape differs** (`{success:true}` vs `{ok:true}`) and the tenant id is in the body vs path. Recommendation: use the tenants-module form (`/api/tenants/{tenantId}/servers/{id}/power`) for consistency with the rest of the server API.

### 4.7 Auth, scoping, and reconnection on the stream

- The token, current membership, permission, and server scope are checked for private event delivery. Keepalive checks close revoked sessions and release unauthorized relay references.
- The API reconnects its upstream node socket. Clients reconnect their SSE stream with exponential backoff and jitter after an HTTP drop.
- Console replay is bounded to 100 events per active tenant. Slow authorization/output consumers are disconnected; reconcile current state through REST after reconnecting.

### 4.8 Retired raw Wings credentials endpoint

`GET /api/tenants/{tenantId}/servers/{id}/websocket` returns 410 after authorization. Use the scoped SSE stream;
the API retains node credentials so current application permissions govern output.

### Android SSE note

`EventSource` is not built into Android. Use OkHttp's `okhttp-sse` artifact (`EventSources.createFactory`). It lets you set the `Authorization: Bearer` header directly (so the `?token=` query param becomes optional), and you implement the backoff loop in the `EventSourceListener.onFailure`/`onClosed`.

---

## 5. Endpoint catalog

Conventions: all paths shown with the `/api` prefix (root-forwarded aliases without `/api` also work). Auth column: **public** | **bearer** (session cookie or `Authorization: Bearer`) | **member** (bearer + tenant membership) | **perm:X** (member + RBAC permission) | **owner** | **admin** | **mgmt-key**. "+DV" = requires Discord-verified status. "+econ" = requires economy eligibility (not economy-locked).

### 5.1 Auth & account (`/api/auth/*`)

| Method | Path | Auth | Body | Response |
| ------ | ---------------------------- | ------ | ------------------------------------------------------- | ------------------------------------------------------------------------------------------------- | ----------- |
| POST | `/api/auth/register` | public | `{email, username, password, referralCode?, capToken?}` | `{token, userId}` (201) |
| POST | `/api/auth/login` | public | `{identifier, password, capToken?}` | `{token, userId}` |
| POST | `/api/auth/logout` | bearer | none | `{ok:true}` |
| GET | `/api/auth/me` | bearer | – | `{user:{id,email,username,discordId,googleId,avatarUrl,hasPassword,isAdmin,createdAt,updatedAt}}` |
| PATCH | `/api/auth/account` | bearer | `{email?, username?}` | `{ok:true}` |
| POST | `/api/auth/account/password` | bearer | `{currentPassword, newPassword}` | `{ok:true}` |
| POST | `/api/auth/account/unlink` | bearer | `{provider:'discord'                                    | 'google'}` | `{ok:true}` |
| POST | `/api/auth/account/convert` | bearer | `{email, username, password}` | `{ok:true}` |
| DELETE | `/api/auth/account/delete` | bearer | none | `{ok:true}` |
| GET | `/api/auth/sessions` | bearer | `?page&pageSize` | `{items:[SessionEntry], meta}` |
| DELETE | `/api/auth/sessions/:id` | bearer | none | `{ok:true}` |
| GET | `/api/auth/audit` | bearer | `?page&pageSize` | `{items:[AuditEntry], meta}` |
| GET | `/api/auth/discord/link` | bearer | `?redirect` | `{url}` |
| GET | `/api/auth/discord/callback` | public | `?code&state` | 302 redirect |
| GET | `/api/auth/discord/login` | public | – | 403 (disabled) |

### 5.2 Nexus-Schokr OAuth provider (`/api/auth/altare/*`)

| Method | Path                                                | Auth                        | Notes                                                                                                                                                       |
| ------ | --------------------------------------------------- | --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GET    | `/api/auth/altare/.well-known/openid-configuration` | public                      | OIDC discovery                                                                                                                                              |
| GET    | `/api/auth/altare/authorize`                        | bearer (redirects to login) | `?response_type=code&client_id&redirect_uri&state?&scope?&code_challenge?&code_challenge_method?` → 302                                                     |
| POST   | `/api/auth/altare/token`                            | public                      | form/JSON: `grant_type=authorization_code, code, client_id, redirect_uri, client_secret?, code_verifier?` → `{access_token, token_type, expires_in, scope}` |
| GET    | `/api/auth/altare/userinfo`                         | bearer                      | `{sub, email, preferred_username, name, avatar_url}`                                                                                                        |
| GET    | `/api/auth/altare/openapi.json`                     | public                      | OpenAPI 3.0.3                                                                                                                                               |
| GET    | `/api/auth/altare/docs`                             | public                      | Markdown                                                                                                                                                    |

### 5.3 Core / public (`/api/core/*`, `/api/user/*`)

| Method | Path | Auth | Body / Query | Response |
| ------ | ----------------------------- | -------------------- | ------------------ | ------------------------------------ | ------ |
| GET | `/api/core/health` | public | – | `{ok:boolean}` |
| GET | `/api/core/info` | public | – | `{name?, version?}` |
| GET | `/api/core/locations` | public | – | `{items:[{id,name,slug}]}` |
| GET | `/api/core/eggs` | bearer | – | `{items:[{eggId,name,dockerImage}]}` |
| GET | `/api/core/nodes` | bearer | `?location=<slug>` | `{items:[PteroNode]}` |
| GET | `/api/core/updates/subscribe` | bearer (query token) | `?token&tenants` | SSE stream (see §4) |
| GET | `/api/user/me` | bearer | – | `{user:{...,maxTenants}              | null}` |

### 5.4 Console control (`/api/core/control/*`)

| Method | Path                                          | Auth                 | Body / Query          | Response            |
| ------ | --------------------------------------------- | -------------------- | --------------------- | ------------------- |
| POST   | `/api/core/control/servers/:serverId/attach`  | perm:servers:console | `?tenantId`           | 410; use scoped SSE |
| POST   | `/api/core/control/servers/:serverId/detach`  | perm:servers:console | `?tenantId`           | 410; close SSE      |
| POST   | `/api/core/control/servers/:serverId/command` | perm:servers:console | `{tenantId, command}` | `{success:true}`    |
| POST   | `/api/core/control/servers/:serverId/power`   | perm:servers:power   | `{tenantId, signal}`  | `{success:true}`    |

### 5.5 Tenants (`/api/tenants*`)

| Method | Path                                          | Auth                      | Body                                                                  | Response                                                                      |
| ------ | --------------------------------------------- | ------------------------- | --------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| GET    | `/api/tenants`                                | bearer                    | –                                                                     | `{items:[Tenant]}` (incl. `role`)                                             |
| POST   | `/api/tenants`                                | bearer                    | `{name?, packageId?}`                                                 | `{id, name, packageId}`                                                       |
| GET    | `/api/tenants/:tenantId/resources`            | member                    | –                                                                     | `{package, extra, used, remaining}`                                           |
| DELETE | `/api/tenants/:tenantId`                      | owner                     | –                                                                     | `{ok:true}`                                                                   |
| GET    | `/api/tenants/:tenantId/access`               | member                    | –                                                                     | `{role, roleName, customRoleId, permissions[], serverIds, dashboardSections}` |
| GET    | `/api/tenants/:tenantId/members`              | perm:team:members:view    | –                                                                     | `{items:[TenantMember]}`                                                      |
| POST   | `/api/tenants/:tenantId/members`              | perm:team:members:manage  | `{userId, role?}`                                                     | `{ok:true}`                                                                   |
| POST   | `/api/tenants/:tenantId/members/by-email`     | perm:team:members:manage  | `{email, role?}`                                                      | `{ok:true}`                                                                   |
| DELETE | `/api/tenants/:tenantId/members/:userId`      | perm:team:members:manage  | –                                                                     | `{ok:true}`                                                                   |
| PATCH  | `/api/tenants/:tenantId/members/:userId/role` | perm:team:members:manage  | `{role}`                                                              | `{ok:true, role, roleName, customRoleId}`                                     |
| POST   | `/api/tenants/:tenantId/transfer`             | owner                     | `{userId}`                                                            | `{ok:true}`                                                                   |
| GET    | `/api/tenants/:tenantId/roles`                | member                    | –                                                                     | `{items:[TenantRole]}`                                                        |
| POST   | `/api/tenants/:tenantId/roles`                | owner                     | `{name, description?, permissions?, serverIds?, dashboardSections?}`  | `TenantRole`                                                                  |
| PATCH  | `/api/tenants/:tenantId/roles/:roleId`        | owner                     | `{name?, description?, permissions?, serverIds?, dashboardSections?}` | `TenantRole`                                                                  |
| DELETE | `/api/tenants/:tenantId/roles/:roleId`        | owner                     | –                                                                     | `{ok:true}`                                                                   |
| GET    | `/api/tenants/:tenantId/password`             | perm:team:settings:view   | –                                                                     | `{password}` (SFTP plaintext)                                                 |
| POST   | `/api/tenants/:tenantId/password`             | perm:team:settings:manage | `{password}` (8–128)                                                  | `{ok:true}`                                                                   |
| POST   | `/api/tenants/:tenantId/password/rotate`      | perm:team:settings:manage | –                                                                     | `{password}` (new)                                                            |
| GET    | `/api/tenants/:tenantId/audit`                | perm:team:logs:view       | `?page&pageSize`                                                      | `{items:[AuditEntry], meta}`                                                  |

### 5.6 Wallet & pockets (`/api/tenants/:tenantId/wallet*`)

Wallet reads require `wallet:view`; transfers require `wallet:transfer`; settings and pocket mutations require
`wallet:manage`. Default members have visibility without spending authority. Monetary amounts are positive,
safe integer cents within the configured technical bounds. Preserve an `Idempotency-Key` for a transfer retry
when the first response is uncertain; a different request with that key returns 409.

| Method | Path                                                        | Body                                                | Response                                                                                              |
| ------ | ----------------------------------------------------------- | --------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| GET    | `/api/tenants/:tenantId/wallet`                             | –                                                   | `{balanceCents, paymentsEnabled, handle}`                                                             |
| GET    | `/api/tenants/:tenantId/wallet/transactions`                | `?page&pageSize`                                    | `{items:[WalletTransaction], meta}`                                                                   |
| POST   | `/api/tenants/:tenantId/wallet/transfer`                    | `{to, amountCents}`                                 | `{ok:true, balanceCents}`                                                                             |
| PATCH  | `/api/tenants/:tenantId/wallet/settings`                    | `{paymentsEnabled?, handle?}`                       | `{ok:true, paymentsEnabled, handle}`                                                                  |
| GET    | `/api/tenants/:tenantId/wallet/pockets`                     | –                                                   | `{items:[WalletPocket]}`                                                                              |
| POST   | `/api/tenants/:tenantId/wallet/pockets`                     | `{name, color?, icon?, type, stakingDurationDays?}` | `WalletPocket`                                                                                        |
| PATCH  | `/api/tenants/:tenantId/wallet/pockets/:pocketId`           | `{name?, color?, icon?}`                            | `WalletPocket`                                                                                        |
| DELETE | `/api/tenants/:tenantId/wallet/pockets/:pocketId`           | –                                                   | `{ok:true}`                                                                                           |
| POST   | `/api/tenants/:tenantId/wallet/pockets/:pocketId/transfer`  | `{amountCents, direction, toPocketId?}`             | `{ok:true, walletBalanceCents?, pocketBalanceCents?, fromPocketBalanceCents?, toPocketBalanceCents?}` |
| POST   | `/api/tenants/:tenantId/wallet/pockets/distribute-interest` | –                                                   | `{ok:true, distributed, updates}`                                                                     |

Pocket directions are `to_pocket`, `from_pocket`, or `to_pocket_id`.

### 5.7 Servers (`/api/tenants/:tenantId/servers*`)

| Method | Path | Auth | Body / Query | Response |
| ------ | ------------------------------------------------------- | ---------------------- | ------------------------------------------------------- | -------------------------------- | --------- | -------- | ----------- |
| GET | `/api/tenants/:tenantId/servers` | perm:servers:view | – | `{items:[ServerSummary]}` |
| POST | `/api/tenants/:tenantId/servers` | perm:servers:create | `{name, eggId, memoryMb, diskMb, cpuPercent, location}` | `{id, pteroServerId, name}` |
| GET | `/api/tenants/:tenantId/servers/:id/details` | perm:servers:view | – | `ServerDetails` |
| GET | `/api/tenants/:tenantId/servers/:id/websocket` | perm:servers:console | – | 410; use scoped SSE |
| DELETE | `/api/tenants/:tenantId/servers/:id` | perm:servers:delete | – | `{ok:true}` |
| POST | `/api/tenants/:tenantId/servers/:id/power` | perm:servers:power | `{signal:'start'                                        | 'stop'                           | 'restart' | 'kill'}` | `{ok:true}` |
| GET | `/api/tenants/:tenantId/servers/:id/settings` | perm:servers:settings | – | `ServerSettings` |
| PATCH | `/api/tenants/:tenantId/servers/:id/settings` | perm:servers:settings | `{name?, description?}` | `ServerSettings` |
| POST | `/api/tenants/:tenantId/servers/:id/settings/reinstall` | perm:servers:settings | – | `{ok:true}` |
| PATCH | `/api/tenants/:tenantId/servers/:id/resources` | perm:servers:resources | `{memoryMb, diskMb, cpuPercent}` | `{memoryMb, diskMb, cpuPercent}` |
| GET | `/api/tenants/:tenantId/servers/:id/startup` | perm:servers:startup | – | `StartupConfig` |
| PATCH | `/api/tenants/:tenantId/servers/:id/startup` | perm:servers:startup | `{startup?, dockerImage?, environment?, variables?}` | `StartupConfig` |
| GET | `/api/tenants/:tenantId/servers/:id/activity` | perm:servers:activity | – | `{items:[ActivityEntry]}` |

**Network allocations** (perm:servers:network) — all return `{items:[Allocation]}` except delete-by-id which also returns the updated list:

| Method | Path                                                                           |
| ------ | ------------------------------------------------------------------------------ |
| GET    | `/api/tenants/:tenantId/servers/:id/network/allocations`                       |
| POST   | `/api/tenants/:tenantId/servers/:id/network/allocations`                       |
| POST   | `/api/tenants/:tenantId/servers/:id/network/allocations/:allocationId/primary` |
| DELETE | `/api/tenants/:tenantId/servers/:id/network/allocations/:allocationId`         |

**Backups** (perm:servers:backups):

| Method | Path                                                            | Body      | Response                                                |
| ------ | --------------------------------------------------------------- | --------- | ------------------------------------------------------- |
| GET    | `/api/tenants/:tenantId/servers/:id/backups`                    | –         | `{items:[Backup]}`                                      |
| POST   | `/api/tenants/:tenantId/servers/:id/backups`                    | `{name?}` | `Backup` (limit 3 non-snapshot; 6 if snapshots enabled) |
| POST   | `/api/tenants/:tenantId/servers/:id/backups/:backupId/download` | –         | `{url}`                                                 |
| POST   | `/api/tenants/:tenantId/servers/:id/backups/:backupId/cancel`   | –         | 501 (not supported)                                     |
| DELETE | `/api/tenants/:tenantId/servers/:id/backups/:backupId`          | –         | `{ok:true}`                                             |

**Snapshots** (perm:servers:snapshots):

| Method | Path                                                   | Response                      |
| ------ | ------------------------------------------------------ | ----------------------------- |
| GET    | `/api/tenants/:tenantId/servers/:id/snapshots`         | `{enabled, times:[...]}`      |
| POST   | `/api/tenants/:tenantId/servers/:id/snapshots/enable`  | `{enabled:true, times:[...]}` |
| POST   | `/api/tenants/:tenantId/servers/:id/snapshots/disable` | `{enabled:false}`             |

**Schedules & tasks** (perm:servers:schedules):

| Method | Path                                                                     | Body                               | Response                       |
| ------ | ------------------------------------------------------------------------ | ---------------------------------- | ------------------------------ |
| GET    | `/api/tenants/:tenantId/servers/:id/schedules`                           | –                                  | `{items:[Schedule]}`           |
| POST   | `/api/tenants/:tenantId/servers/:id/schedules`                           | `{name, minute, hour, day_of_month | dayOfMonth, month, day_of_week | dayOfWeek, is_active | isActive?}` | `Schedule` |
| GET    | `/api/tenants/:tenantId/servers/:id/schedules/:scheduleId`               | –                                  | `Schedule`                     |
| PATCH  | `/api/tenants/:tenantId/servers/:id/schedules/:scheduleId`               | (same as create)                   | `Schedule`                     |
| DELETE | `/api/tenants/:tenantId/servers/:id/schedules/:scheduleId`               | –                                  | `{ok:true}`                    |
| POST   | `/api/tenants/:tenantId/servers/:id/schedules/:scheduleId/tasks`         | `{action, payload?, time_offset    | timeOffset?}`                  | `ScheduleTask`       |
| POST   | `/api/tenants/:tenantId/servers/:id/schedules/:scheduleId/tasks/:taskId` | `{action, payload?, time_offset    | timeOffset?}`                  | `ScheduleTask`       |
| DELETE | `/api/tenants/:tenantId/servers/:id/schedules/:scheduleId/tasks/:taskId` | –                                  | `{ok:true}`                    |

**Files** (perm:servers:files):

| Method | Path                                                   | Body / Query           | Response                         |
| ------ | ------------------------------------------------------ | ---------------------- | -------------------------------- |
| GET    | `/api/tenants/:tenantId/servers/:id/files`             | `?path` (default `/`)  | `{directory, items:[FileEntry]}` |
| GET    | `/api/tenants/:tenantId/servers/:id/files/contents`    | `?path` (required)     | `{path, content}`                |
| POST   | `/api/tenants/:tenantId/servers/:id/files/directories` | `{path?, name}`        | `{ok:true}`                      |
| POST   | `/api/tenants/:tenantId/servers/:id/files/write`       | `{path, content}`      | `{ok:true}`                      |
| POST   | `/api/tenants/:tenantId/servers/:id/files/delete`      | `{paths:[...]}`        | `{ok:true}`                      |
| POST   | `/api/tenants/:tenantId/servers/:id/files/rename`      | `{from, to}`           | `{ok:true}`                      |
| POST   | `/api/tenants/:tenantId/servers/:id/files/copy`        | `{location}`           | `{ok:true}`                      |
| POST   | `/api/tenants/:tenantId/servers/:id/files/compress`    | `{root?, files:[...]}` | `{ok:true}`                      |
| POST   | `/api/tenants/:tenantId/servers/:id/files/decompress`  | `{root?, file}`        | `{ok:true}`                      |
| GET    | `/api/tenants/:tenantId/servers/:id/files/download`    | `?path` (required)     | `{url}`                          |
| POST   | `/api/tenants/:tenantId/servers/:id/files/uploads/url` | `{directory?}`         | `{url}`                          |

### 5.8 Billing (`/api/tenants/:tenantId/billing/*`) — `billing:view` / `billing:manage`

| Method | Path                                                  | Body                              | Response                  |
| ------ | ----------------------------------------------------- | --------------------------------- | ------------------------- |
| POST   | `/api/tenants/:tenantId/billing/checkout`             | `{amountUsdCents}`                | `{url, sessionId}`        |
| POST   | `/api/tenants/:tenantId/billing/pay-with-card`        | –                                 | 410 (disabled)            |
| GET    | `/api/tenants/:tenantId/billing/purchases`            | –                                 | `{items:[Purchase]}`      |
| POST   | `/api/tenants/:tenantId/billing/confirm`              | `{sessionId}`                     | `{ok:true, balanceCents}` |
| POST   | `/api/tenants/:tenantId/billing/confirm-intent`       | `{purchaseId?, paymentIntentId?}` | `{ok:true, balanceCents}` |
| POST   | `/api/tenants/:tenantId/billing/purchases/:id/cancel` | –                                 | `{ok:true}`               |
| GET    | `/api/tenants/:tenantId/billing/stripe/public-key`    | –                                 | `{publishableKey}`        |

Limits: min $5 (500 cents), max $2000 (200000 cents), ≤3 pending/tenant, ≤10 attempts/hour/tenant, ≤8 attempts/10min/IP. `creditsPerUsd` default 750.

### 5.9 Store (`/api/tenants/:tenantId/store/*`) — `store:view` / `store:purchase`, +DV +econ

| Method | Path                                    | Body                                                            | Response                                                                      |
| ------ | --------------------------------------- | --------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| GET    | `/api/tenants/:tenantId/store/prices`   | –                                                               | `{prices:{memoryMb, diskMb, cpuPercent, serverSlot}}`                         |
| POST   | `/api/tenants/:tenantId/store/purchase` | `{memoryMb?, diskMb?, cpuPercent?, serverSlots?}` (≥1 required) | `{ok:true, balanceCents, extras:{memoryMb, diskMb, cpuPercent, serverSlots}}` |

### 5.10 Rewards & referrals (`/api/tenants/:tenantId/rewards/*` and `/api/rewards/*`)

| Method | Path                                           | Auth                               | Body             | Response                                                                                  |
| ------ | ---------------------------------------------- | ---------------------------------- | ---------------- | ----------------------------------------------------------------------------------------- |
| GET    | `/api/tenants/:tenantId/rewards`               | member +DV +econ                   | –                | `{daily:{...}, afk:{...}}`                                                                |
| POST   | `/api/tenants/:tenantId/rewards/claim`         | member +DV +econ                   | –                | `{ok:true, balanceCents, baseRewardCents, streakBonusCents, totalRewardCents, newStreak}` |
| POST   | `/api/tenants/:tenantId/rewards/afk/start`     | member +DV +econ (+CAP if enabled) | `{capToken?}`    | `{ok:true}`                                                                               |
| POST   | `/api/tenants/:tenantId/rewards/afk/heartbeat` | member +DV                         | –                | `{ok:true}`                                                                               |
| POST   | `/api/tenants/:tenantId/rewards/afk/stop`      | member +DV                         | –                | `{ok:true}`                                                                               |
| GET    | `/api/tenants/:tenantId/rewards/referral`      | member +DV                         | –                | `{referralCode, referralLink, totalReferred, totalEarnedCents}`                           |
| GET    | `/api/tenants/:tenantId/rewards/referrals`     | member                             | –                | `{items:[ReferralEntry]}`                                                                 |
| GET    | `/api/rewards/referral/:code`                  | public                             | –                | `{valid:true, referrerName}` or `{valid:false}`                                           |
| POST   | `/api/rewards/referral/claim`                  | bearer +DV +account<48h            | `{referralCode}` | `{ok:true, creditsAwarded}`                                                               |
| GET    | `/api/rewards/leaderboard`                     | bearer                             | –                | `{items:[{tenantId, tenantName, owner, creditsCents}]}`                                   |

AFK loop: call `afk/start`, then `afk/heartbeat` periodically (presence times out after ~70s; worker accrues every 60s, flushes every 10min). Daily reward = 7500 cents + streak bonus (500/day up to 5000 max).

### 5.11 Admin (`/api/admin/*`) — admin only

| Method | Path                               | Body / Query                                                          | Response                                                          |
| ------ | ---------------------------------- | --------------------------------------------------------------------- | ----------------------------------------------------------------- |
| GET    | `/api/admin/users`                 | `?limit=1-500`                                                        | `{items:[{id, email, username, isAdmin, maxTenants, createdAt}]}` |
| POST   | `/api/admin/users/:id/admin`       | `{isAdmin}`                                                           | `{ok:true}`                                                       |
| POST   | `/api/admin/users/:id/max-tenants` | `{maxTenants}`                                                        | `{ok:true, maxTenants}`                                           |
| GET    | `/api/admin/tenants`               | `?limit`                                                              | `{items:[...]}`                                                   |
| POST   | `/api/admin/tenants/:id/extras`    | `{extraMemoryMb?, extraDiskMb?, extraCpuPercent?, extraServerSlots?}` | `{ok:true}`                                                       |
| POST   | `/api/admin/tenants/:id/package`   | `{packageId}`                                                         | `{ok:true}`                                                       |
| GET    | `/api/admin/packages`              | –                                                                     | `{defaultPackage, items:{...}}`                                   |
| POST   | `/api/admin/packages`              | `{defaultPackage?, items?}`                                           | `{ok:true}`                                                       |
| GET    | `/api/admin/eggs`                  | –                                                                     | `{items:[EggInfo]}`                                               |
| POST   | `/api/admin/jobs/eggs/sync`        | –                                                                     | `{ok:true, count}`                                                |
| POST   | `/api/admin/jobs/reconcile/run`    | –                                                                     | `{ok:true, drifts, orphaned:[...]}`                               |
| GET    | `/api/admin/diagnostics`           | –                                                                     | `{pterodactyl:{url}, redis:{ok}, db:{ok}}`                        |

### 5.12 Management API (`/api/management/*`) — mgmt-key only

Auth via `Authorization: Bearer <management apiKey>` (SHA256-verified server-side). **This is a server-to-server key, not a user session.** Do not embed it in a distributed mobile app.

| Method | Path                              | Query / Body                          | Response                                                                 |
| ------ | --------------------------------- | ------------------------------------- | ------------------------------------------------------------------------ |
| GET    | `/api/management/balance`         | `?identifier=<id                      | handle>`                                                                 | `{tenantId, tenantName, walletAddress, balanceCents, balanceCredits}` |
| GET    | `/api/management/history`         | `?identifier&limit=1-100&offset`      | `{tenantId, transactions:[...], limit, offset, total}`                   |
| GET    | `/api/management/transaction/:id` | –                                     | `{...transaction detail}`                                                |
| POST   | `/api/management/set`             | `{identifier, creditsCents, reason?}` | `{success:true, previousBalance, newBalance, difference, transactionId}` |
| POST   | `/api/management/add`             | `{identifier, creditsCents, reason?}` | `{success:true, ..., amountAdded, transactionId}`                        |
| POST   | `/api/management/remove`          | `{identifier, creditsCents, reason?}` | `{success:true, ..., amountRemoved, transactionId}`                      |
| GET    | `/api/management/leaderboard`     | `?limit=1-1000`                       | `{leaderboard:[...], total}`                                             |
| GET    | `/api/management/stats`           | –                                     | `{tenants:{...}, transactions:{...}}`                                    |

---

## 6. Core data models (ready for Kotlin)

All ISO datetimes are strings; parse with `java.time.Instant`/`OffsetDateTime`. **All money is integer cents** (`*Cents`) — never use floating point; credits = cents / 100. Some booleans arrive as SQLite ints (0/1) — see `Tenant.paymentsEnabled`.

```kotlin
// ---- Auth wrappers ----
data class LoginResponse(val token: String, val userId: String)   // also register response
data class MeResponse(val user: UserProfile?)

data class UserProfile(
  val id: String, val email: String?, val username: String?,
  val discordId: String?, val googleId: String?, val avatarUrl: String?,
  val hasPassword: Boolean?, val isAdmin: Boolean?, val maxTenants: Int?,   // maxTenants only on /api/user/me
  val createdAt: String, val updatedAt: String,
)

data class SessionEntry(
  val id: String, val createdAt: String, val expiresAt: String,
  val isCurrent: Boolean, val ip: String?, val userAgent: String?,
)

data class AuditEntry(
  val id: String, val action: String, val actorType: String,
  val ip: String?, val userAgent: String?, val metadata: Map<String, Any?>?,
  val createdAt: String, val tenantId: String?, val actorEmail: String?, val actorUsername: String?,
)

// ---- Tenant / RBAC ----
data class Tenant(
  val id: String, val name: String, val ownerUserId: String, val packageId: String,
  val creditsCents: Long, val paymentsEnabled: Int,        // 0/1 from SQLite
  val handle: String?, val stripeCustomerId: String?,
  val extraMemoryMb: Int, val extraDiskMb: Int, val extraCpuPercent: Int, val extraServerSlots: Int,
  val lastDailyRewardClaimISO: String?, val currentStreak: Int, val lastStreakUpdateISO: String?,
  val afkLockedByUserId: String?, val createdAt: String, val updatedAt: String,
  val role: String,                                        // "owner" | "user" | "role:<id>"
)

data class TenantMember(
  val userId: String, val role: String, val email: String?, val username: String?,
  val avatarUrl: String?, val customRoleId: String?, val roleName: String,
)

data class AccessInfo(                                     // GET .../access
  val role: String, val roleName: String, val customRoleId: String?,
  val permissions: List<String>,                          // TenantPermission strings
  val serverIds: List<String>,                            // ["*"] = all
  val dashboardSections: List<String>,
)

data class TenantRole(                                     // custom role; array fields arrive JSON-encoded as strings
  val id: String, val tenantId: String, val name: String, val description: String?,
  val permissions: String, val serverIds: String?, val dashboardSections: String?,
  val createdAt: String, val updatedAt: String,
)

data class ResourceLimits(val memoryMb: Int, val diskMb: Int, val cpuPercent: Int, val serverSlots: Int)
data class ResourceUsage(val memoryMb: Int, val diskMb: Int, val cpuPercent: Int, val servers: Int)
data class TenantResources(val `package`: ResourceLimits, val extra: ResourceLimits, val used: ResourceUsage, val remaining: ResourceLimits)

// ---- Wallet ----
data class Wallet(val balanceCents: Long, val paymentsEnabled: Boolean, val handle: String?)
data class WalletTransaction(
  val id: String, val tenantId: String, val amountCents: Long,   // + credit, - debit
  val type: String,                                              // transfer | adjustment | pocket_transfer
  val counterpartyTenantId: String?, val counterpartyHandle: String?, val description: String?, val createdAt: String,
)
data class WalletPocket(
  val id: String, val tenantId: String, val name: String, val color: String, val icon: String,
  val type: String,                                              // regular | savings | staking
  val balanceCents: Long, val interestRatePerDay: Double, val stakingDurationDays: Int?,
  val lockedUntil: String?, val lastInterestAt: String?, val createdAt: String, val updatedAt: String,
)

// ---- Servers ----
data class ServerSummary(
  val id: String, val tenantId: String, val pteroServerId: Int, val pteroIdentifier: String,
  val name: String, val eggId: Int, val dockerImage: String,
  val memoryMb: Int, val diskMb: Int, val cpuPercent: Int, val locationId: Int, val createdAt: String,
)
data class ServerDetails(
  val id: String, val name: String, val description: String, val ip: String?,
  val network: NetworkInfo, val node: ServerNodeInfo, val location: LocationRef?, val sftp: SftpDetails,
)
data class NetworkInfo(val primary: PrimaryAllocation?, val count: Int)
data class PrimaryAllocation(val id: Int, val host: String, val port: Int?, val isDefault: Boolean)
data class LocationRef(val id: Int, val slug: String, val name: String)
data class ServerNodeInfo(val id: Any?, val name: String?, val fqdn: String?, val scheme: String?, val `public`: Boolean?)
data class SftpDetails(val host: String, val port: Int, val username: String, val url: String?)
data class ServerSettings(
  val id: String, val name: String, val description: String, val sftp: SftpDetails,
  val node: ServerNodeInfo, val pteroServerId: Int, val identifier: String, val createdAt: String?,
)
data class Allocation(
  val id: Int, val ip: String, val ipAlias: String?, val port: Int, val notes: String?,
  val isPrimary: Boolean, val displayHost: String, val displayAddress: String,
)
data class StartupConfig(
  val server: ServerRef, val startup: String, val dockerImage: String,
  val environment: Map<String, String>, val variables: List<StartupVariable>, val egg: EggRef,
)
data class ServerRef(val id: String, val name: String?)
data class EggRef(val id: Int?, val name: String?)
data class StartupVariable(
  val key: String, val name: String, val description: String, val value: String,
  val defaultValue: String, val isEditable: Boolean, val rules: String?,
)

// ---- Backups / Snapshots / Schedules / Files / Activity ----
data class Backup(
  val id: String, val name: String, val status: String,    // completed | processing
  val sizeBytes: Long?, val checksumSha256: String?, val createdAt: String, val completedAt: String?,
)
data class SnapshotConfig(val enabled: Boolean, val times: List<String>)
data class Schedule(
  val id: Int, val name: String, val cron: CronExpression, val isActive: Boolean, val isProcessing: Boolean,
  val lastRunAt: String?, val nextRunAt: String?, val createdAt: String, val updatedAt: String,
  val tasks: List<ScheduleTask>,
)
data class CronExpression(val minute: String, val hour: String, val dayOfMonth: String, val month: String, val dayOfWeek: String)
data class ScheduleTask(
  val id: Int, val sequenceId: Int, val action: String, val payload: String,
  val timeOffset: Int, val isQueued: Boolean?, val createdAt: String, val updatedAt: String,
)
data class FileEntry(
  val name: String, val mode: String, val size: Long, val isFile: Boolean, val isSymlink: Boolean,
  val mime: String?, val modifiedAt: String?,
)
data class FileList(val directory: String, val items: List<FileEntry>)
data class ActivityEntry(
  val uuid: String, val action: String, val description: String, val ip: String?,
  val occurredAt: String, val context: Map<String, Any?>?,
)

// ---- Catalog ----
data class EggInfo(val eggId: Int, val name: String, val dockerImage: String)
data class LocationInfo(val id: String, val name: String, val slug: String)   // /api/core/locations uses string id

// ---- Billing / Store / Rewards ----
data class Purchase(
  val id: String, val stripeSessionId: String, val amountUsdCents: Long, val creditsCents: Long,
  val status: String, val createdAt: String, val completedAt: String?,
)
data class StorePrices(val memoryMb: Double, val diskMb: Double, val cpuPercent: Double, val serverSlot: Double)
data class RewardsStatus(val daily: DailyRewards, val afk: AfkRewards)
data class DailyRewards(
  val canClaim: Boolean, val lastClaimISO: String?, val currentStreak: Int, val nextStreak: Int,
  val baseRewardCents: Long, val streakBonusCents: Long, val totalRewardCents: Long,
)
data class AfkRewards(val activeCount: Int, val ratePerMinuteCents: Long, val partyMultiplier: Double, val estimatedPerMinuteCents: Long)
data class ReferralInfo(val referralCode: String, val referralLink: String, val totalReferred: Int, val totalEarnedCents: Long)

// ---- Pagination ----
data class PageMeta(val page: Int, val pageSize: Int, val total: Int?, val hasMore: Boolean?, val pages: Int?)
data class Paginated<T>(val items: List<T>, val meta: PageMeta)

// ---- SSE envelope ----
data class SseEnvelope(val type: String, val tenantId: String?, val userId: String?, val data: Map<String, Any?>?)
```

> Note on `PageMeta`: auth-module pagination returns `{page, pageSize, total, hasMore}`; tenants-module pagination returns `{page, pageSize, total, pages}`. Make both `hasMore` and `pages` nullable.

The 34 RBAC permission strings (model as an enum):
`dashboard:view, dashboard:servers, dashboard:activity, team:members:view, team:members:manage, team:settings:view, team:settings:manage, team:logs:view, team:roles:view, team:roles:manage, servers:view, servers:create, servers:delete, servers:console, servers:power, servers:files, servers:backups, servers:snapshots, servers:schedules, servers:startup, servers:network, servers:resources, servers:settings, servers:activity, billing:view, billing:manage, wallet:view, wallet:transfer, wallet:manage, store:view, store:purchase, rewards:view`.

---

## 7. Recommended Android feature scope

Build in this order. Each screen lists the powering endpoints. Use the `access.permissions` set (and `tenant.role`) to show/hide actions client-side, but always handle 403 from the server as the source of truth.

### MVP (Phase 1 — must ship)

1. **Onboarding / base URL entry** — user enters panel host → `GET /config.json` (resolve `apiBaseUrl`, learn `cap`).
2. **Auth: login / register / logout** — `POST /api/auth/login`, `POST /api/auth/register`, `POST /api/auth/logout`; persist bearer token in EncryptedSharedPreferences / Keystore. Bootstrap via `GET /api/user/me`.
3. **Tenant switcher** — `GET /api/tenants`; persist selection locally; `GET /api/tenants/{id}/access` to resolve permissions for UI gating.
4. **Server list** — `GET /api/tenants/{id}/servers`. Live status badges from the SSE `server_status` events.
5. **Server detail + live console + stats + power** — the flagship screen:
   - Connection info: `GET /api/tenants/{id}/servers/{sid}/details`.
   - Open SSE: `GET /api/core/updates/subscribe?token=...&tenants={id}&servers={sid}`.
   - Cancel the stream on exit to release its relay reference.
   - Console output / stats / status: from SSE events.
   - Send command: `POST /api/core/control/servers/{sid}/command`.
   - Power: `POST /api/tenants/{id}/servers/{sid}/power` (start/stop/restart/kill).

### Phase 2 — server management

6. **File browser/editor** — list `GET .../files?path=`, read `GET .../files/contents?path=`, write `POST .../files/write`, plus directories/delete/rename/copy/compress/decompress; download/upload via `GET .../files/download` and `POST .../files/uploads/url` (presigned URLs — fetch with a plain HTTP client, no auth header needed on the signed URL).
7. **Backups** — `GET/POST/DELETE .../backups`, download `POST .../backups/{bid}/download`; snapshots `GET/enable/disable`.
8. **Resources & startup** — `GET/PATCH .../resources`, `GET/PATCH .../startup`; quota context from `GET /api/tenants/{id}/resources`.
9. **Network allocations** — `GET/POST/primary/DELETE .../network/allocations`.
10. **Schedules** — full schedules + tasks CRUD.
11. **Server settings / reinstall / activity** — `GET/PATCH .../settings`, `POST .../settings/reinstall`, `GET .../activity`.
12. **Create / delete server** — `POST /api/tenants/{id}/servers` (needs `GET /api/core/eggs`, `GET /api/core/locations`, `GET /api/core/nodes`), `DELETE .../servers/{sid}`.

### Phase 3 — economy & account

13. **Wallet & pockets** — `GET .../wallet`, `.../wallet/transactions`, `transfer`, `settings`; pockets list/create/edit/delete/transfer/distribute-interest. Live balance via SSE `credits_updated`.
14. **Store** — `GET .../store/prices`, `POST .../store/purchase` (gated on Discord-verified + economy).
15. **Rewards** — `GET .../rewards`, claim, AFK start/heartbeat/stop (with foreground service for heartbeats), referral info/list, public `GET /api/rewards/leaderboard`.
16. **Billing** — `POST .../billing/checkout` → open Stripe URL in Custom Tab → `POST .../billing/confirm`; purchases history; `GET .../billing/stripe/public-key`.
17. **Account & security** — `PATCH /api/auth/account`, password change, sessions list + revoke, audit log, Discord link, OAuth unlink/convert, delete account.

### Phase 4 — team & admin (optional)

18. **Team management** — members list/add/remove/role-change, roles CRUD, transfer ownership, SFTP password get/rotate, tenant audit log. (Gated on `team:*` permissions.)
19. **Admin console** — `/api/admin/*` (only if `user.isAdmin`).

> Do **not** ship the `/api/management/*` key in the app — it's a server-side secret.

---

## 8. Gotchas & open questions

1. **SSE has no Authorization header in the browser model.** The panel was designed for browser `EventSource`, so it accepts `?token=` in the query string. On Android, prefer OkHttp `okhttp-sse`, which lets you set `Authorization: Bearer` — but `?token=` is the documented contract, so support it as a fallback. Avoid logging the full URL (token leaks into logs/proxies).

2. **Request server scopes for console/stats.** Set `servers` on the SSE request and cancel collection when its screen is released. Manual attach/detach endpoints are retired.

3. **`server_stats.stats` is schema-less and version-dependent.** Two known shapes; the CPU `used` value can be a 0–1 fraction OR a percentage. Detect (`<=1.0` → multiply by 100) and clamp. Parse everything defensively; never crash on a missing field.

4. **Console lines contain ANSI/control codes and arbitrary Unicode.** Strip ANSI escape sequences before rendering, or render with an ANSI-aware component. Don't assume valid UTF-8 line structure.

5. **Permissions can change during a stream.** Private events use current permissions. Re-fetch `GET .../access` when returning to the app so controls reflect a role change too.

6. **Bounded SSE replay.** After reconnect, reconcile server lists and balances via REST; console replay is a recent history window, not a complete log. Slow consumers may be disconnected.

7. **Reconnect the HTTP stream; there is no Last-Event-ID resume.** Use exponential backoff with jitter, reset on the `connected` handshake, and treat a missing handshake within ~12s as a failed connection. The API separately reconnects node sockets.

8. **Base URL must be supplied by the user (no implicit origin).** Unlike the web client, Android has no current origin. Let the user enter the panel host, fetch `/config.json`, and resolve `apiBaseUrl` (absolute → use as-is; `/` or relative → resolve against the entered host). Validate the URL and require HTTPS for production (the `altare_session` cookie is `Secure`-only).

9. **Cookie `SameSite=Lax` / `Secure` / `Domain=.altare.sh`.** SameSite is irrelevant to a native client (no cross-site browser context). The `Domain=.altare.sh` is only set when the Host matches altare.sh — on self-hosted panels the cookie is host-only, which is fine. Because `Secure` is always set, **the cookie will not be stored/sent over plain HTTP** — another reason to require HTTPS and/or prefer the bearer-token strategy (no cookie dependency at all).

10. **Two power endpoints, two response shapes.** `/api/core/control/.../power` returns `{success:true}` (tenantId in body); `/api/tenants/{id}/servers/{sid}/power` returns `{ok:true}` (tenantId in path). Pick one and standardize. Likewise two `/me` endpoints — use `/api/user/me` for the extra `maxTenants` and null-instead-of-404 behavior.

11. **SQLite-flavored JSON quirks.** `Tenant.paymentsEnabled` is an int `0/1` (but `Wallet.paymentsEnabled` is a real boolean). Custom `TenantRole.permissions/serverIds/dashboardSections` arrive as JSON-encoded **strings** that you must parse again. `serverIds`/`dashboardSections` may be the literal `["*"]` (all) — handle the wildcard.

12. **No JSON envelope; mixed error keys.** Errors are `{error}` OR `{message}`, occasionally with `details[]` and/or `code` (e.g. `needs_conversion`). Some error bodies may be plain text. Build a tolerant error parser (try JSON → `error` → `message` → status text).

13. **Self-signed certificates.** Self-hosted panels may use self-signed/internal CAs. Decide policy explicitly: ship with system trust only (recommended), or offer an advanced "trust custom CA / pin certificate" option. Never disable TLS validation globally.

14. **Gated features can fail with 403.** Check the response message: membership, a specific permission, Discord linking, or a reviewed account restriction may be required. The abuse scanner records review signals and does not reset balances or lock accounts. Surface the server message and offer the relevant recovery action.

15. **Presigned file/backup URLs are absolute and unauthenticated.** `files/download`, `files/uploads/url`, and `backups/{id}/download` return a `url` pointing directly at Wings/object storage. Fetch it with a plain client (do not attach the Nexus-Schokr Bearer header); it may be on a different host (CORS/cert considerations apply to that host too).

16. **Rate limits.** Login 10/60s/IP, register 5/3600s/IP, password change 5/900s/user, billing checkout 10/h/tenant + 8/10min/IP. Handle 429 with the server's retry messaging and a client-side cooldown UI.

17. **AFK rewards need background heartbeats.** `afk/heartbeat` must fire within the ~70s presence window to keep accruing. On Android this implies a foreground service with a persistent notification; weigh against battery/Play-policy constraints before committing to it in MVP.

18. **Open questions to confirm against a live server:** exact `expires_in`/session TTL actually configured (7d vs 24h docs disagree); whether `/config.json` is served at the API host or the web host on a given deployment; whether root-forwarded (`/auth/...`) routes are enabled on the target deployment (`registerApiForwards` is config-dependent) — default to the `/api/...` form; and the precise CPU-unit semantics of the deployed Wings version for stats normalization.
