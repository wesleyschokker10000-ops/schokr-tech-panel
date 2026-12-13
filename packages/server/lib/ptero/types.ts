import type { EggRecord } from '../../../types/index';

// ---------------------------------------------------------------------------
// Raw Pterodactyl v1 API response envelopes and attribute shapes.
// Field optionality mirrors how this client reads the panel responses
// (defensively, with `??` fallbacks); legacy/alias fields read by the code
// are kept as optional members.
// ---------------------------------------------------------------------------

/** Standard single-object envelope: `{ object, attributes }`. */
export interface PteroItemResponse<T> {
  object?: string;
  attributes: T;
}

export interface PteroPagination {
  total: number;
  count: number;
  per_page: number;
  current_page: number;
  total_pages: number;
  links?: Record<string, unknown>;
}

/** Standard list envelope: `{ object: 'list', data: [{ attributes }] }`. */
export interface PteroListResponse<T> {
  object?: string;
  data: PteroItemResponse<T>[];
  meta?: { pagination?: PteroPagination };
}

/**
 * A value that may either be an `{ attributes }` envelope or the bare
 * attributes object itself. Used by mappers that accept both shapes.
 */
export type PteroMaybeWrapped<T> = Partial<T> & { object?: string; attributes?: T };

/** Response shape for signed URL endpoints (file/backup download, upload). */
export interface PteroSignedUrlResponse {
  object?: string;
  attributes?: { url?: string };
  url?: string;
  data?: { attributes?: { url?: string }; url?: string };
}

/** Application API node attributes (`GET /api/application/nodes`). */
export interface PteroNodeAttributes {
  id: number;
  uuid: string;
  public: boolean;
  name: string;
  description?: string | null;
  location_id: number;
  fqdn: string;
  scheme: string;
  behind_proxy: boolean;
  maintenance_mode: boolean;
  memory: number;
  memory_overallocate: number;
  disk: number;
  disk_overallocate: number;
  upload_size: number;
  daemon_listen: number;
  daemon_sftp: number;
  daemon_base: string;
  created_at: string;
  updated_at: string;
  allocated_resources?: { memory: number; disk: number };
}

export interface PteroSftpDetails {
  ip?: string | number;
  /** Legacy alias read defensively by this client. */
  host?: string | number;
  port?: number | string;
}

export interface PteroServerContainer {
  startup_command?: string;
  /** Legacy alias read defensively by this client. */
  startup?: string;
  image?: string;
  installed?: boolean | number;
  environment?: Record<string, unknown>;
}

/** Egg reference as it may appear inside a server's `relationships.egg`. */
export interface PteroEggRelationshipRef {
  id?: number;
  egg_id?: number;
  docker_image?: string;
  docker_images?: Record<string, string>;
  attributes?: PteroEggRelationshipRef;
}

export interface PteroServerRelationships {
  egg?: {
    object?: string;
    data?: PteroEggRelationshipRef;
    attributes?: PteroEggRelationshipRef;
  };
  variables?:
    | PteroMaybeWrapped<PteroEggVariableAttributes>[]
    | { object?: string; data?: PteroMaybeWrapped<PteroEggVariableAttributes>[] };
  node?: { object?: string; attributes?: PteroNodeAttributes };
}

/** Application API server attributes (plus client-API fields read defensively). */
export interface PteroServerAttributes {
  id: number;
  external_id?: string | null;
  uuid: string;
  identifier: string;
  name: string;
  description?: string | null;
  status?: string | null;
  suspended?: boolean;
  limits?: {
    memory: number;
    swap: number;
    disk: number;
    io: number;
    cpu: number;
    threads?: number | string | null;
    oom_disabled?: boolean;
  };
  feature_limits?: { databases: number; allocations: number; backups: number };
  user?: number;
  node?: number;
  allocation?: number;
  nest?: number;
  egg?: number;
  /** Legacy aliases read defensively by this client. */
  eggId?: number;
  egg_id?: number;
  container?: PteroServerContainer;
  environment?: Record<string, unknown>;
  image?: string;
  docker_image?: string;
  startup?: string;
  uuidShort?: string;
  sftp_details?: PteroSftpDetails;
  relationships?: PteroServerRelationships;
  created_at?: string;
  updated_at?: string;
}

/** Application API user attributes (`POST /api/application/users`). */
export interface PteroUserAttributes {
  id: number;
  external_id?: string | null;
  uuid?: string;
  username?: string;
  email?: string;
  first_name?: string;
  last_name?: string;
  language?: string;
  root_admin?: boolean;
  '2fa'?: boolean;
  created_at?: string;
  updated_at?: string;
}

/** Client API network allocation attributes. */
export interface PteroAllocationAttributes {
  id: number;
  ip: string;
  /** Legacy aliases read defensively by this client. */
  ip_address?: string;
  address?: string;
  ip_alias: string | null;
  port: number;
  notes: string | null;
  is_default: boolean;
  /** Legacy aliases read defensively by this client. */
  primary?: boolean;
  assigned?: boolean;
}

/** Client API backup attributes. */
export interface PteroBackupAttributes {
  uuid: string;
  /** Legacy alias read defensively by this client. */
  id?: string | number;
  name: string;
  ignored_files?: string[];
  sha256_hash: string | null;
  bytes: number;
  is_successful?: boolean;
  is_locked?: boolean;
  created_at: string;
  /** Legacy alias read defensively by this client. */
  createdAt?: string;
  completed_at: string | null;
}

/** Client API schedule task attributes. */
export interface PteroScheduleTaskAttributes {
  id: number;
  sequence_id?: number;
  /** Legacy aliases read defensively by this client. */
  sequenceId?: number;
  action?: string;
  payload?: string;
  time_offset?: number | string;
  /** Legacy alias read defensively by this client. */
  offset?: number | string;
  is_queued?: boolean;
  continue_on_failure?: boolean;
  created_at?: string;
  updated_at?: string;
}

/** Client API schedule attributes. */
export interface PteroScheduleAttributes {
  id: number;
  name: string;
  cron?: {
    minute?: string;
    hour?: string;
    day_of_month?: string;
    month?: string;
    day_of_week?: string;
  };
  is_active?: boolean;
  is_processing?: boolean;
  only_when_online?: boolean;
  last_run_at?: string | null;
  next_run_at?: string | null;
  created_at?: string;
  updated_at?: string;
  relationships?: {
    tasks?: { object?: string; data?: PteroMaybeWrapped<PteroScheduleTaskAttributes>[] };
  };
}

/** Application API nest attributes. */
export interface PteroNestAttributes {
  id: number;
  uuid?: string;
  author?: string;
  name?: string;
  description?: string | null;
  created_at?: string;
  updated_at?: string;
}

/**
 * Egg / server variable attributes. Covers application API egg variables,
 * server startup variables, and the legacy aliases this client reads.
 */
export interface PteroEggVariableAttributes {
  id?: number;
  egg_id?: number;
  name?: string;
  /** Legacy alias read defensively by this client. */
  friendly_name?: string;
  description?: string | null;
  env_variable?: string;
  /** Legacy aliases read defensively by this client. */
  variable?: string;
  key?: string;
  default_value?: string | number | null;
  server_value?: string | number | null;
  /** Older panels may return 0/1 or '0'/'1' instead of booleans. */
  user_viewable?: boolean | number | string;
  user_editable?: boolean | number | string;
  is_editable?: boolean;
  is_visible?: boolean;
  rules?: string | null;
  created_at?: string;
  updated_at?: string;
}

/** Application API egg attributes (with `include=variables`). */
export interface PteroEggAttributes {
  id: number;
  uuid?: string;
  name: string;
  nest?: number;
  /** Pterodactyl 2.0 keeps the old nest id on tag-era eggs when one exists. */
  legacy_nest_id?: number | null;
  author?: string;
  description?: string | null;
  docker_image: string;
  docker_images?: Record<string, string>;
  startup: string;
  created_at?: string;
  updated_at?: string;
  relationships?: {
    variables?: PteroListResponse<PteroEggVariableAttributes>;
  };
}

/** Client API file object attributes. */
export interface PteroFileAttributes {
  name: string;
  mode: string;
  mode_bits?: string;
  size: number;
  is_file: boolean;
  is_symlink: boolean;
  mimetype?: string;
  /** Legacy alias read defensively by this client. */
  mime?: string | null;
  created_at?: string;
  modified_at?: string | null;
}

/** Client API activity log attributes. */
export interface PteroActivityAttributes {
  id?: string;
  uuid?: string;
  batch?: string | null;
  event?: string;
  /** Legacy alias read defensively by this client. */
  action?: string;
  description?: string | null;
  ip?: string | null;
  /** Legacy alias read defensively by this client. */
  ip_address?: string | null;
  is_api?: boolean;
  properties?: Record<string, unknown>;
  metadata?: Record<string, unknown> | null;
  timestamp?: string;
  created_at?: string;
}

/**
 * Client API websocket credentials response. The panel returns
 * `{ data: { token, socket } }`; the bare top-level fields mirror the
 * defensive fallback read performed by this client.
 */
export interface PteroWebSocketCredentialsResponse {
  data: { token: string; socket: string };
  token: string;
  socket: string;
}

/** Application API `POST /servers` creation payload. */
export interface PteroCreateServerSpec {
  name: string;
  user: number;
  egg: number;
  docker_image: string;
  startup: string;
  environment: Record<string, string>;
  limits: {
    memory: number;
    swap: number;
    disk: number;
    io: number;
    cpu: number;
    threads?: number | string | null;
    oom_disabled?: boolean;
  };
  feature_limits: { databases?: number; allocations?: number; backups?: number };
  allocation?: { default?: number; additional?: number[] };
  deploy?: { locations: number[]; dedicated_ip: boolean; port_range: string[] };
  description?: string;
  external_id?: string | null;
  skip_scripts?: boolean;
  start_on_completion?: boolean;
}

export interface PteroNode {
  id: number;
  uuid: string;
  name: string;
  locationId: number;
  fqdn: string;
  scheme: string;
  behindProxy: boolean;
  maintenanceMode: boolean;
  memory: number;
  memoryOverallocate: number;
  disk: number;
  diskOverallocate: number;
  uploadSize: number;
  daemonListen: number;
  daemonSftp: number;
  daemonBase: string;
  createdAt: string;
  updatedAt: string;
}

export interface PteroAllocation {
  id: number;
  ip: string;
  ipAlias: string | null;
  port: number;
  notes: string | null;
  isDefault: boolean;
}

export interface PteroBackup {
  successful?: boolean;
  uuid: string;
  name: string;
  sha256Hash: string | null;
  bytes: number;
  createdAt: string;
  completedAt: string | null;
}

export interface PteroScheduleTask {
  id: number;
  sequenceId: number;
  action: string;
  payload: string;
  timeOffset: number;
  isQueued: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface PteroSchedule {
  id: number;
  name: string;
  cron: { minute: string; hour: string; dayOfMonth: string; month: string; dayOfWeek: string };
  isActive: boolean;
  isProcessing: boolean;
  lastRunAt: string | null;
  nextRunAt: string | null;
  createdAt: string;
  updatedAt: string;
  tasks: PteroScheduleTask[];
}

export interface PteroClient {
  listNodes(): Promise<PteroNode[]>;
  getNodeConnection(nodeId: number): Promise<{ baseUrl: string; token: string }>;
  listNodeAllocations(nodeId: number): Promise<Array<{ id: number; ip: string; port: number; assigned: boolean }>>;
  cancelServerTransfer(serverId: number): Promise<void>;
  transferServer(serverId: number, nodeId: number, allocationId: number, additional: number[]): Promise<void>;
  createUser(payload: {
    email: string;
    username: string;
    first_name: string;
    last_name: string;
    password: string;
  }): Promise<{ id: number }>;
  updateUser(
    id: number,
    payload: Partial<{ email: string; username: string; first_name: string; last_name: string; password: string }>,
  ): Promise<void>;
  deleteUser(id: number): Promise<void>;
  fetchAllUsers(): Promise<PteroUserAttributes[]>;
  getUser(id: number): Promise<PteroUserAttributes>;
  findUserByEmail(email: string): Promise<PteroUserAttributes | null>;
  setServerSuspended(id: number, suspended: boolean): Promise<void>;
  createServer(spec: PteroCreateServerSpec): Promise<{ id: number; uuid: string; identifier: string; name: string }>;
  deleteServer(serverId: number): Promise<void>;
  fetchAllServers(): Promise<PteroServerAttributes[]>;
  fetchEggs(): Promise<EggRecord[]>;
  getWebSocketCredentials(serverIdentifier: string): Promise<{ token: string; socket: string }>;
  sendPowerSignal(serverIdentifier: string, signal: 'start' | 'stop' | 'restart' | 'kill'): Promise<void>;
  sendCommand(serverIdentifier: string, command: string): Promise<void>;
  listServerFiles(serverIdentifier: string, directory: string): Promise<PteroFileEntry[]>;
  getServerFileContents(serverIdentifier: string, filePath: string): Promise<string>;
  createServerDirectory(serverIdentifier: string, root: string, name: string): Promise<void>;
  writeServerFile(serverIdentifier: string, filePath: string, contents: string): Promise<void>;
  deleteServerFiles(serverIdentifier: string, paths: string[]): Promise<void>;
  renameServerPath(serverIdentifier: string, fromPath: string, toPath: string): Promise<void>;
  getServerDetails(serverId: number): Promise<ServerDetails>;
  getServerLifecycle(
    serverIdentifier: string,
  ): Promise<{ status: string | null; transferring: boolean; installing: boolean }>;
  listServerAllocations(serverIdentifier: string): Promise<PteroAllocation[]>;
  createServerAllocation(serverIdentifier: string): Promise<unknown>;
  setPrimaryServerAllocation(serverIdentifier: string, allocationId: number): Promise<void>;
  deleteServerAllocation(serverIdentifier: string, allocationId: number): Promise<void>;
  listServerActivity(serverIdentifier: string): Promise<ServerActivityRecord[]>;
  updateServerDetails(
    serverId: number,
    payload: { name: string; description?: string; userId: number; externalId?: string | null },
  ): Promise<void>;
  reinstallServerByIdentifier(serverIdentifier: string): Promise<void>;
  getFileDownloadUrl(serverIdentifier: string, filePath: string): Promise<string>;
  duplicateServerPath(serverIdentifier: string, location: string): Promise<void>;
  compressServerPaths(serverIdentifier: string, root: string, files: string[]): Promise<void>;
  decompressServerPath(serverIdentifier: string, root: string, file: string): Promise<void>;
  getFileUploadUrl(serverIdentifier: string, directory: string): Promise<string>;
  getServerStartup(serverId: number): Promise<ServerStartupConfig>;
  updateServerStartup(
    serverId: number,
    payload: {
      startup?: string;
      image?: string;
      environment?: Record<string, string>;
      eggId?: number;
      skipScripts?: boolean;
    },
  ): Promise<void>;
  updateServerBuild(
    serverId: number,
    payload: {
      allocation?: number;
      memory: number;
      disk: number;
      cpu: number;
      swap?: number;
      io?: number;
      threads?: number | string | null;
      feature_limits?: { databases?: number; allocations?: number; backups?: number };
    },
  ): Promise<void>;
  // Backups
  listServerBackups(serverIdentifier: string): Promise<PteroBackup[]>;
  createServerBackup(serverIdentifier: string, options?: { name?: string }): Promise<PteroBackup>;
  getServerBackupDetails(serverIdentifier: string, backupUuid: string): Promise<PteroBackup>;
  getServerBackupDownloadUrl(serverIdentifier: string, backupUuid: string): Promise<string>;
  deleteServerBackup(serverIdentifier: string, backupUuid: string): Promise<void>;
  restoreServerBackup(serverIdentifier: string, backupUuid: string, truncate: boolean): Promise<void>;
  // Schedules
  listServerSchedules(serverIdentifier: string): Promise<PteroSchedule[]>;
  createServerSchedule(
    serverIdentifier: string,
    payload: {
      name: string;
      minute: string;
      hour: string;
      dayOfMonth: string;
      month: string;
      dayOfWeek: string;
      isActive?: boolean;
    },
  ): Promise<PteroSchedule>;
  getServerSchedule(serverIdentifier: string, scheduleId: number): Promise<PteroSchedule>;
  updateServerSchedule(
    serverIdentifier: string,
    scheduleId: number,
    payload: {
      name: string;
      minute: string;
      hour: string;
      dayOfMonth: string;
      month: string;
      dayOfWeek: string;
      isActive?: boolean;
    },
  ): Promise<PteroSchedule>;
  deleteServerSchedule(serverIdentifier: string, scheduleId: number): Promise<void>;
  createServerScheduleTask(
    serverIdentifier: string,
    scheduleId: number,
    payload: {
      action: string;
      payload: string;
      timeOffset: number | string;
    },
  ): Promise<PteroScheduleTask>;
  updateServerScheduleTask(
    serverIdentifier: string,
    scheduleId: number,
    taskId: number,
    payload: {
      action: string;
      payload: string;
      timeOffset: number | string;
    },
  ): Promise<PteroScheduleTask>;
  deleteServerScheduleTask(serverIdentifier: string, scheduleId: number, taskId: number): Promise<void>;
}

export interface PteroFileEntry {
  name: string;
  mode: string;
  size: number;
  isFile: boolean;
  isSymlink: boolean;
  mime: string | null;
  modifiedAt: string | null;
}

export interface ServerDetails {
  name: string;
  description: string;
  sftp: {
    host: string;
    port: number;
    username: string;
    url: string;
  };
  node: {
    id: number | string | null;
    name: string | null;
    fqdn: string | null;
    scheme: string | null;
    public: boolean | null;
  };
  raw: unknown;
}

export interface ServerStartupVariable {
  id: number | string;
  key: string;
  name: string;
  description: string;
  defaultValue: string;
  serverValue: string;
  rules: string | null;
  isEditable: boolean;
  isViewable: boolean;
}

export interface ServerStartupConfig {
  startup: string;
  dockerImage: string;
  dockerImages?: Record<string, string>;
  eggId: number | null;
  environment: Record<string, string>;
  variables: ServerStartupVariable[];
  raw: unknown;
}

export interface ServerActivityRecord {
  uuid: string;
  action: string;
  description: string;
  occurredAt: string;
  ip: string | null;
  metadata: Record<string, unknown> | null;
  raw: unknown;
}
