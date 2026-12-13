// Heliactyl Next unified types

export interface AppMetadata {
  name: string; // e.g., "Heliactyl Next"
  version: string; // e.g., "20.11.0"
}

/** Customer-facing branding. Every value is configuration, never hardcoded in the UI. */
export interface ProductBranding {
  name: string;
  logoUrl?: string | null;
  accentColor?: string;
  supportEmail?: string | null;
  domain?: string | null;
  legal?: {
    privacyUrl?: string | null;
    termsUrl?: string | null;
    statusUrl?: string | null;
    processorAgreementUrl?: string | null;
  };
}

/**
 * `heliactyl` keeps every consumer feature; `practice-hub` is the training
 * profile and hides AFK, daily rewards, referrals, Halloween, staking and
 * savings. Individual features can still be overridden in `features`.
 */
export interface ProductConfig {
  profile: 'heliactyl' | 'practice-hub';
  branding: ProductBranding;
  features?: Record<string, boolean>;
}

export interface ServerConfig {
  app: AppMetadata;
  product?: ProductConfig;
  server: {
    host: string;
    port: number;
    basePath?: string;
    trustProxyHeaders?: boolean; // Enable only behind a proxy that replaces client IP headers.
    cors?: {
      origins: string[];
      allowCredentials?: boolean;
      allowHeaders?: string[];
      allowMethods?: string[];
    };
  };
  security: {
    sessionTtlSeconds: number; // TTL for bearer sessions in Redis
    passwordHashing: {
      algorithm: 'bcrypt';
      bcryptRounds: number; // cost factor
    };
    encryptionKey?: string; // AES-256 key for reversible encryption
    disableRateLimits?: boolean; // skip request rate limiting (tests, trusted private deployments)
    cap?: {
      enabled?: boolean;
      siteKey?: string; // public key id used by the CAP widget
      scriptUrl?: string; // JS source for the CAP widget runtime
      widgetApiEndpoint?: string; // e.g. https://captcha.example.com/<siteKey>/api/
      verifyUrl?: string; // e.g. https://captcha.example.com/<siteKey>/siteverify
      secretKey?: string; // secret used for siteverify
    };
  };
  database: {
    url: string; // e.g., sqlite://./server/data/heliactyl.db
  };
  redis: {
    url: string; // e.g., redis://localhost:6379
    namespace?: string; // key prefix, e.g., "heliactyl:v15"
    // Allow runtime option to fall back to in-memory store (dev/test).
    allowInMemoryFallback?: boolean;
  };
  pterodactyl?: {
    url: string;
    apiKey: string; // Application API key (admin functions)
    clientKey: string; // Client API key (user functions)
  };
  billing?: {
    creditsPerUsd: number; // e.g., 750 credits per $1 USD
    currency?: string; // default 'usd'
    stripe?: {
      secretKey: string; // Stripe secret key for server-side API
      publishableKey?: string; // Optional publishable key for client if needed in future
      webhookSecret?: string; // Signing secret for POST /api/billing/webhook.
    };
    antiAbuse?: {
      enabled?: boolean;
      minAmountUsdCents?: number; // default $5.00
      maxAmountUsdCents?: number; // default $2,000.00
      maxPendingPerTenant?: number; // default 3
      maxAttemptsPerHourPerTenant?: number; // default 10
      maxAttemptsPer10MinPerIp?: number; // default 8
    };
  };
  jobs?: {
    enabled: boolean;
    startupRun?: boolean;
    eggSyncIntervalMinutes?: number;
    reconcileIntervalMinutes?: number;
  };
  packages?: {
    defaultPackage: string;
    items: Record<string, PackageResources>;
    maxTenantsDefault?: number; // default 2
  };
  developer?: boolean;
  labs?: {
    /** Upper bound for simultaneously active lab servers in one workspace. */
    maxConcurrentPerTenant?: number;
    defaultExpiryDays?: number;
  };
  store?: {
    prices?: {
      memoryMb?: number;
      diskMb?: number;
      cpuPercent?: number;
      serverSlot?: number;
    };
  };
  cloudSnapshots?: {
    /** Enable only when the Pterodactyl Panel backup driver is configured for R2/S3. */
    enabled?: boolean;
  };
  locations?: Array<{ id: number; slug: string; name: string; lockedPackage?: string }>;
  locationFlags?: Record<string, string>; // SVG flags for locations, keyed by location slug
  oauth?: {
    discord?: OAuthProviderConfig;
    [provider: string]: OAuthProviderConfig | undefined;
  };
  discord?: {
    botToken: string;
    guildId: string;
    /** Role granted on Discord when a user completes an event like the Halloween hunt. */
    halloweenRoleId?: string;
  };
  api?: {
    management?: {
      apiKey?: string; // API key for credit management and external integrations
    };
  };
}

export interface OAuthProviderConfig {
  enabled: boolean;
  clientId: string;
  clientSecret: string;
  redirectUri: string; // absolute URL back to our server
  scopes?: string[];
}

export interface ModuleManifest {
  name: string; // e.g., "Auth"
  author: string; // e.g., "Your Name"
  targetVersion: string; // e.g., "20.11.0"
  description?: string;
  dependencies?: string[]; // other module names this depends on
}

export interface HeliaModule {
  manifest: ModuleManifest;
  register: (ctx: ModuleRegisterContext) => Promise<void> | void;
}

export interface ModuleRegisterContext<App = unknown, Db = unknown, Redis = unknown> {
  // Deliberately narrow surface shared with modules
  app: App; // Hono<AppEnv>
  config: ServerConfig;
  db: Db; // Bun SQL client
  redis: Redis; // Redis client
}

export interface UserRecord {
  id: string; // UUID (or adapter-specific UID)
  email: string | null;
  username: string | null;
  passwordHash: string | null; // null for OAuth-only users
  discordId: string | null;
  googleId?: string | null;
  avatarUrl?: string | null;
  isAdmin?: boolean;
  maxTenants?: number | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface SessionRecord {
  id: string; // session id (uuid)
  token: string; // opaque bearer
  userId: string;
  createdAt: number; // epoch seconds
  expiresAt: number; // epoch seconds
}

export type AuditActorType = 'user' | 'system';
export type AuditAction =
  | 'auth:success'
  | 'auth:fail'
  | 'auth:logout'
  | 'auth:register'
  | 'server:action'
  | 'account:update'
  | 'session:revoke'
  | 'session:issue';

export interface AuditLogRecord {
  id: string;
  userId: string;
  tenantId: string | null;
  action: AuditAction;
  actorType: AuditActorType;
  ip: string | null;
  userAgent: string | null;
  metadata: Record<string, unknown> | null;
  createdAt: Date;
  actorEmail?: string | null;
  actorUsername?: string | null;
}

// ===== Heliactyl Pterodactyl/Tenant Types =====

export interface PackageResources {
  memoryMb: number; // MB
  diskMb: number; // MB
  cpuPercent: number; // 100 = 1 vCPU
  serverSlots: number;
}

export type TenantRole = 'owner' | 'user';

export interface TenantRecord {
  id: string;
  name: string;
  ownerUserId: string;
  packageId: string;
  creditsCents: number;
  paymentsEnabled: boolean;
  handle: string | null;
  extraMemoryMb: number;
  extraDiskMb: number;
  extraCpuPercent: number;
  extraServerSlots: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface TenantMemberRecord {
  tenantId: string;
  userId: string;
  role: TenantRole; // 'owner' | 'user'
}

export interface TenantPteroAccountRecord {
  tenantId: string;
  pteroUserId: number;
  email: string;
  encryptedPassword: string; // AES-256-GCM payload (iv:tag:ciphertext)
}

export type WalletPocketType = 'regular' | 'savings' | 'staking';

export interface WalletPocketRecord {
  id: string;
  tenantId: string;
  name: string;
  color: string;
  icon: string;
  type: WalletPocketType;
  balanceCents: number;
  interestRatePerDay: number;
  stakingDurationDays: number | null;
  lockedUntil: Date | null;
  lastInterestAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface WalletTransactionRecord {
  id: string;
  tenantId: string;
  amountCents: number; // positive for credit, negative for debit
  type: 'transfer' | 'adjustment' | 'pocket_transfer';
  counterpartyTenantId: string | null;
  counterpartyHandle: string | null;
  pocketId: string | null;
  description: string | null;
  createdAt: Date;
}

export interface EggRecord {
  id: string; // uuid
  nestId: number;
  eggId: number;
  name: string;
  dockerImage: string;
  startup: string;
  environment: Record<string, string>;
}

export interface ServerModelRecord {
  id: string; // uuid local
  tenantId: string;
  pteroServerId: number;
  pteroIdentifier: string; // Short identifier used for websockets
  name: string;
  eggId: number;
  dockerImage: string;
  memoryMb: number;
  diskMb: number;
  cpuPercent: number;
  locationId: number;
  createdAt: Date;
}
