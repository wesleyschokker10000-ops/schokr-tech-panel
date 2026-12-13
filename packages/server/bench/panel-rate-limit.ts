/** Read one credential endpoint's status and rate limit headers. No token output. */
import { loadConfig } from '../lib/config';
import { createPteroClient } from '../lib/ptero';

const config = await loadConfig();
const candidate = (await createPteroClient(config).fetchAllServers()).find((server) => server.identifier);
if (!candidate) throw new Error('No server available');
const response = await fetch(
  `http://127.0.0.1:8080/api/client/servers/${encodeURIComponent(String(candidate.identifier))}/websocket`,
  {
    headers: { Authorization: `Bearer ${config.pterodactyl?.clientKey}`, Accept: 'application/json' },
  },
);
console.log({
  status: response.status,
  limit: response.headers.get('x-ratelimit-limit'),
  remaining: response.headers.get('x-ratelimit-remaining'),
  retryAfter: response.headers.get('retry-after'),
});
