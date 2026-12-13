export interface ServerStats {
  memory_bytes: number;
  memory_limit_bytes: number;
  cpu_absolute: number;
  network: {
    rx_bytes: number;
    tx_bytes: number;
  };
  state: string;
  disk_bytes: number;
}

export interface ServerResources {
  memory: number;
  swap: number;
  disk: number;
  io: number;
  cpu: number;
}

/**
 * Response of GET https://<node-fqdn>:8080/api/stats (external node daemon).
 * All fields are optional: the endpoint is outside this codebase and the UI
 * already falls back to defaults for every field.
 */
export interface NodeStats {
  cpu?: {
    model?: string;
    threads?: number;
    freq_mhz?: number;
    used?: number;
  };
  memory?: {
    used?: number;
    total?: number;
    swap_used?: number;
    swap_total?: number;
  };
  disk?: {
    used?: number;
    total?: number;
  };
  system?: {
    os?: string;
    load_1?: number;
    load_5?: number;
    load_15?: number;
  };
  daemon?: {
    servers_running?: number;
    servers_total?: number;
  };
}

/**
 * SSE `update.data` payload for console-related events
 * (console_output, server_stats, server_status, install_*).
 */
export interface ConsoleSSEData {
  serverId?: string;
  state?: 'connecting' | 'connected' | 'failed';
  /** console_output */
  line?: string;
  /** server_stats: JSON-encoded string or already-parsed object */
  stats?: string | ServerStats;
  /** server_status */
  status?: string;
  /** install_output */
  output?: string;
}
