/** Read-only latency comparison from the console VM. Never prints tokens or file names. */
import { loadConfig } from '../lib/config';
import { createPteroClient } from '../lib/ptero';

const config = await loadConfig();
const external = createPteroClient(config);
const internal = createPteroClient({
  ...config,
  pterodactyl: { ...config.pterodactyl!, url: 'http://127.0.0.1:8080' },
});

const all = await external.fetchAllServers();
const candidate = all.find((server) => Number(server.node) > 0 && server.uuid && server.identifier);
if (!candidate) throw new Error('No server available for read-only benchmark');
const serverId = Number(candidate.id);
const identifier = String(candidate.identifier);
const uuid = String(candidate.uuid);
const nodeId = Number(candidate.node);
const connection = await internal.getNodeConnection(nodeId);
const samples: Record<string, number[]> = {};

async function sample(label: string, operation: () => Promise<unknown>) {
  const values: number[] = [];
  for (let i = 0; i < 6; i++) {
    const start = performance.now();
    await operation();
    if (i > 0) values.push(performance.now() - start);
  }
  samples[label] = values;
}

const wingsList = async () => {
  const response = await fetch(
    `${connection.baseUrl}/api/servers/${encodeURIComponent(uuid)}/files/list-directory?directory=%2F`,
    {
      headers: { Authorization: `Bearer ${connection.token}`, Accept: 'application/json' },
      signal: AbortSignal.timeout(5000),
    },
  );
  if (!response.ok) throw new Error(`Wings list returned ${response.status}`);
  await response.arrayBuffer();
};

await sample('panelExternalServerDetails', () => external.getServerDetails(serverId));
await sample('panelInternalServerDetails', () => internal.getServerDetails(serverId));
await sample('panelExternalFileList', () => external.listServerFiles(identifier, '/'));
await sample('panelInternalFileList', () => internal.listServerFiles(identifier, '/'));
await sample('wingsDirectFileList', wingsList);

for (const [label, values] of Object.entries(samples)) {
  const sorted = values.toSorted((a, b) => a - b);
  console.log(
    `${label}: median ${sorted[2].toFixed(0)} ms, range ${sorted[0].toFixed(0)}-${sorted.at(-1)!.toFixed(0)} ms`,
  );
}
