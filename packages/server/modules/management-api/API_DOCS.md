# Credits Management API Documentation

The Heliactyl Next 11 Management API provides external access to credit management operations. All requests require Bearer token authentication using an API key configured in `config.yml`.

## Configuration

Set your API key in `config.yml`:

```yaml
api:
  management:
    apiKey: 'your-secure-api-key-here'
```

Generate a secure key (32 bytes recommended):

```bash
openssl rand -hex 32
```

## Authentication

All requests must include the `Authorization` header:

```
Authorization: Bearer YOUR_API_KEY
```

## Base URL

```
http://localhost:8787/api/management
```

## Endpoints

### Get Balance

Retrieve current credit balance for a tenant.

**Request:**

```http
GET /api/management/balance?identifier=TENANT_ID_OR_HANDLE
Authorization: Bearer YOUR_API_KEY
```

**Parameters:**

- `identifier` (required): Tenant ID (UUID) or wallet address (handle)

**Response (200):**

```json
{
  "tenantId": "123e4567-e89b-12d3-a456-426614174000",
  "tenantName": "My Team",
  "walletAddress": "my-team-handle",
  "balanceCents": 10000,
  "balanceCredits": 100.0
}
```

**Example:**

```bash
curl -H "Authorization: Bearer YOUR_API_KEY" \
  "http://localhost:8787/api/management/balance?identifier=my-team-handle"
```

---

### Get Transaction History

Retrieve transaction history for a tenant.

**Request:**

```http
GET /api/management/history?identifier=TENANT_ID_OR_HANDLE&limit=50&offset=0
Authorization: Bearer YOUR_API_KEY
```

**Parameters:**

- `identifier` (required): Tenant ID (UUID) or wallet address (handle)
- `limit` (optional): Number of transactions to return (default: 50, max: 100)
- `offset` (optional): Pagination offset (default: 0)

**Response (200):**

```json
{
  "tenantId": "123e4567-e89b-12d3-a456-426614174000",
  "transactions": [
    {
      "id": "tx-uuid",
      "amountCents": 5000,
      "amountCredits": 50.0,
      "type": "adjustment",
      "description": "Credits added via API",
      "counterparty": null,
      "createdAt": "2024-11-16T12:34:56Z"
    }
  ],
  "limit": 50,
  "offset": 0,
  "total": 1
}
```

**Example:**

```bash
curl -H "Authorization: Bearer YOUR_API_KEY" \
  "http://localhost:8787/api/management/history?identifier=my-team-handle&limit=25"
```

---

### Set Credits

Set credit balance to a specific amount.

**Request:**

```http
POST /api/management/set
Authorization: Bearer YOUR_API_KEY
Content-Type: application/json
```

**Body:**

```json
{
  "identifier": "TENANT_ID_OR_HANDLE",
  "creditsCents": 50000,
  "reason": "Promotional credit"
}
```

**Parameters:**

- `identifier` (required): Tenant ID (UUID) or wallet address (handle)
- `creditsCents` (required): New balance in cents (integer)
- `reason` (optional): Description for audit trail

**Response (200):**

```json
{
  "success": true,
  "tenantId": "123e4567-e89b-12d3-a456-426614174000",
  "previousBalance": 10000,
  "newBalance": 50000,
  "difference": 40000,
  "transactionId": "tx-uuid"
}
```

**Example:**

```bash
curl -X POST -H "Authorization: Bearer YOUR_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "identifier": "my-team-handle",
    "creditsCents": 50000,
    "reason": "Welcome bonus"
  }' \
  http://localhost:8787/api/management/set
```

---

### Add Credits

Add credits to a tenant's balance.

**Request:**

```http
POST /api/management/add
Authorization: Bearer YOUR_API_KEY
Content-Type: application/json
```

**Body:**

```json
{
  "identifier": "TENANT_ID_OR_HANDLE",
  "creditsCents": 25000,
  "reason": "Referral bonus"
}
```

**Parameters:**

- `identifier` (required): Tenant ID (UUID) or wallet address (handle)
- `creditsCents` (required): Amount to add in cents (positive integer)
- `reason` (optional): Description for audit trail

**Response (200):**

```json
{
  "success": true,
  "tenantId": "123e4567-e89b-12d3-a456-426614174000",
  "previousBalance": 10000,
  "newBalance": 35000,
  "amountAdded": 25000,
  "transactionId": "tx-uuid"
}
```

**Example:**

```bash
curl -X POST -H "Authorization: Bearer YOUR_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "identifier": "my-team-handle",
    "creditsCents": 25000,
    "reason": "Monthly allowance"
  }' \
  http://localhost:8787/api/management/add
```

---

### Remove Credits

Deduct credits from a tenant's balance.

**Request:**

```http
POST /api/management/remove
Authorization: Bearer YOUR_API_KEY
Content-Type: application/json
```

**Body:**

```json
{
  "identifier": "TENANT_ID_OR_HANDLE",
  "creditsCents": 10000,
  "reason": "Service charge"
}
```

**Parameters:**

- `identifier` (required): Tenant ID (UUID) or wallet address (handle)
- `creditsCents` (required): Amount to remove in cents (positive integer)
- `reason` (optional): Description for audit trail

**Response (200):**

```json
{
  "success": true,
  "tenantId": "123e4567-e89b-12d3-a456-426614174000",
  "previousBalance": 35000,
  "newBalance": 25000,
  "amountRemoved": 10000,
  "transactionId": "tx-uuid"
}
```

**Errors:**

- `400`: Insufficient balance

**Example:**

```bash
curl -X POST -H "Authorization: Bearer YOUR_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "identifier": "my-team-handle",
    "creditsCents": 10000,
    "reason": "Account suspension fine"
  }' \
  http://localhost:8787/api/management/remove
```

---

### Get Transaction Details

Retrieve details for a specific transaction.

**Request:**

```http
GET /api/management/transaction/TX_ID
Authorization: Bearer YOUR_API_KEY
```

**Parameters:**

- `TX_ID` (path): Transaction ID (UUID)

**Response (200):**

```json
{
  "id": "tx-uuid",
  "tenantId": "123e4567-e89b-12d3-a456-426614174000",
  "tenantName": "My Team",
  "walletAddress": "my-team-handle",
  "amountCents": 5000,
  "amountCredits": 50.0,
  "type": "adjustment",
  "description": "Credits added via API",
  "counterparty": null,
  "createdAt": "2024-11-16T12:34:56Z"
}
```

**Example:**

```bash
curl -H "Authorization: Bearer YOUR_API_KEY" \
  http://localhost:8787/api/management/transaction/tx-uuid
```

---

### Get Leaderboard

Retrieve top teams by credit balance.

**Request:**

```http
GET /api/management/leaderboard?limit=100
Authorization: Bearer YOUR_API_KEY
```

**Parameters:**

- `limit` (optional): Number of teams to return (default: 100, max: 1000)

**Response (200):**

```json
{
  "leaderboard": [
    {
      "rank": 1,
      "tenantId": "123e4567-e89b-12d3-a456-426614174000",
      "tenantName": "Top Team",
      "walletAddress": "top-team",
      "balanceCents": 500000,
      "balanceCredits": 5000.0
    },
    {
      "rank": 2,
      "tenantId": "234f5678-f89c-23e4-b567-526725285111",
      "tenantName": "Second Team",
      "walletAddress": "second-team",
      "balanceCents": 250000,
      "balanceCredits": 2500.0
    }
  ],
  "total": 2
}
```

**Example:**

```bash
curl -H "Authorization: Bearer YOUR_API_KEY" \
  "http://localhost:8787/api/management/leaderboard?limit=50"
```

---

### Get Statistics

Retrieve overall credit system statistics.

**Request:**

```http
GET /api/management/stats
Authorization: Bearer YOUR_API_KEY
```

**Response (200):**

```json
{
  "tenants": {
    "total": 100,
    "totalCreditsCents": 1000000,
    "totalCredits": 10000.0,
    "avgCreditsCents": 10000,
    "avgCredits": 100.0,
    "maxCreditsCents": 500000,
    "minCreditsCents": 0
  },
  "transactions": {
    "total": 523,
    "totalAddedCents": 2000000,
    "totalRemovedCents": 1000000,
    "totalAdded": 20000.0,
    "totalRemoved": 10000.0
  }
}
```

**Example:**

```bash
curl -H "Authorization: Bearer YOUR_API_KEY" \
  http://localhost:8787/api/management/stats
```

---

## Error Responses

### Unauthorized (401)

```json
{
  "error": "Unauthorized"
}
```

### Not Found (404)

```json
{
  "error": "Tenant not found"
}
```

### Bad Request (400)

```json
{
  "error": "Missing required fields: identifier, creditsCents"
}
```

### Insufficient Balance (400)

```json
{
  "error": "Insufficient balance"
}
```

### Server Error (500)

```json
{
  "error": "Failed to set credits"
}
```

---

## Usage Examples

### Python

```python
import requests
import json

API_KEY = "your-secure-api-key"
BASE_URL = "http://localhost:8787/api/management"
HEADERS = {"Authorization": f"Bearer {API_KEY}"}

# Get balance
response = requests.get(
  f"{BASE_URL}/balance?identifier=my-team-handle",
  headers=HEADERS
)
balance = response.json()
print(f"Current balance: {balance['balanceCredits']} credits")

# Add credits
response = requests.post(
  f"{BASE_URL}/add",
  headers={**HEADERS, "Content-Type": "application/json"},
  json={
    "identifier": "my-team-handle",
    "creditsCents": 50000,
    "reason": "Promotional bonus"
  }
)
result = response.json()
print(f"New balance: {result['newBalance'] / 100} credits")
```

### JavaScript

```javascript
const API_KEY = 'your-secure-api-key';
const BASE_URL = 'http://localhost:8787/api/management';

const headers = {
  Authorization: `Bearer ${API_KEY}`,
  'Content-Type': 'application/json',
};

// Get balance
const balance = await fetch(`${BASE_URL}/balance?identifier=my-team-handle`, { headers }).then((r) => r.json());
console.log(`Current balance: ${balance.balanceCredits} credits`);

// Add credits
const result = await fetch(`${BASE_URL}/add`, {
  method: 'POST',
  headers,
  body: JSON.stringify({
    identifier: 'my-team-handle',
    creditsCents: 50000,
    reason: 'Promotional bonus',
  }),
}).then((r) => r.json());
console.log(`New balance: ${result.newBalance / 100} credits`);
```

### cURL

```bash
API_KEY="your-secure-api-key"
BASE_URL="http://localhost:8787/api/management"

# Get balance
curl -H "Authorization: Bearer $API_KEY" \
  "$BASE_URL/balance?identifier=my-team-handle"

# Add credits
curl -X POST \
  -H "Authorization: Bearer $API_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "identifier": "my-team-handle",
    "creditsCents": 50000,
    "reason": "Promotional bonus"
  }' \
  "$BASE_URL/add"
```

---

## Enable Transfers (anti-abuse override)

```
POST /api/management/transfers/enable
```

The 30-day account-age wait has been removed. When Discord OAuth is enabled, the economy requires a linked Discord account instead. This endpoint still stores `transfersVerified`, and nothing reads that flag.

**Body**

```json
{ "identifier": "<tenantId | handle>", "enabled": true }
```

- `identifier` (required) — tenant ID or wallet handle.
- `enabled` (optional, default `true`) — pass `false` to revoke.

**Example**

```bash
curl -X POST -H "Authorization: Bearer $KEY" -H "Content-Type: application/json" \
  -d '{"identifier":"some-handle"}' \
  https://altare.gg/api/management/transfers/enable
```

The owning user's `transfersVerified` flag is set. It no longer changes whether transfers are allowed.
