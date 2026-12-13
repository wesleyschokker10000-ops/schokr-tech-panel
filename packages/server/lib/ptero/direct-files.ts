import type { PteroClient, PteroFileEntry, PteroServerAttributes } from './types';

type ServerRef = { pteroServerId: number; pteroIdentifier: string };
type WingsStat = {
  name?: unknown;
  mode?: unknown;
  size?: unknown;
  file?: unknown;
  symlink?: unknown;
  mime?: unknown;
  modified?: unknown;
};

const directCooldown = new Map<number, number>();

/** Keep the node's master token on the API server; never return it to a browser. */
export async function listServerFilesOptimized(
  ptero: PteroClient,
  server: ServerRef,
  directory: string,
): Promise<PteroFileEntry[]> {
  if ((directCooldown.get(server.pteroServerId) || 0) > Date.now()) {
    return ptero.listServerFiles(server.pteroIdentifier, directory);
  }

  try {
    // Resolve the current node for every request so transfers cannot route a
    // listing to the previous node. Only the node connection is cached.
    const details = await ptero.getServerDetails(server.pteroServerId);
    const raw = details.raw as {
      attributes?: Partial<PteroServerAttributes>;
      data?: { attributes?: Partial<PteroServerAttributes> };
    };
    const attrs = raw?.attributes ?? raw?.data?.attributes;
    const nodeId = Number(attrs?.node);
    const uuid = attrs?.uuid;
    if (!uuid || !Number.isInteger(nodeId) || nodeId < 1) throw new Error('Missing server node');

    const connection = await ptero.getNodeConnection(nodeId);
    const url = `${connection.baseUrl}/api/servers/${encodeURIComponent(uuid)}/files/list-directory?directory=${encodeURIComponent(directory)}`;
    const response = await fetch(url, {
      headers: { Authorization: `Bearer ${connection.token}`, Accept: 'application/json' },
      signal: AbortSignal.timeout(3_000),
    });
    if (!response.ok) throw new Error(`Wings file listing returned ${response.status}`);
    const payload: unknown = await response.json();
    if (!Array.isArray(payload)) throw new Error('Invalid Wings file listing');

    directCooldown.delete(server.pteroServerId);
    return payload.map((item: WingsStat): PteroFileEntry => ({
      name: String(item.name ?? ''),
      mode: String(item.mode ?? ''),
      size: Number(item.size ?? 0),
      isFile: item.file === true,
      isSymlink: item.symlink === true,
      mime: typeof item.mime === 'string' ? item.mime : null,
      modifiedAt: typeof item.modified === 'string' ? item.modified : null,
    }));
  } catch (error) {
    // Keep file browsing available when a node is moving, restarting, or has
    // rotated its token. Avoid retrying the failed direct path on every click.
    directCooldown.set(server.pteroServerId, Date.now() + 30_000);
    console.warn('[Server Files] Direct node listing unavailable; using panel.', (error as Error)?.message);
    return ptero.listServerFiles(server.pteroIdentifier, directory);
  }
}
