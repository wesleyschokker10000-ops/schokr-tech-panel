import Foundation

// MARK: - Auth

struct LoginResponse: Codable, Sendable {
    let token: String
    let userId: String?
}

struct MeResponse: Codable, Sendable {
    let user: UserProfile?
}

struct UserProfile: Codable, Sendable, Identifiable {
    let id: String
    var email: String?
    var username: String?
    var discordId: String?
    var googleId: String?
    var avatarUrl: String?
    var hasPassword: Bool?
    var isAdmin: Bool?
    var maxTenants: Int?
    var createdAt: String?
    var updatedAt: String?

    var displayName: String { username ?? email ?? String(id.prefix(8)) }
    var needsDiscordLink: Bool { (discordId ?? "").isEmpty }
}

struct SessionEntry: Codable, Sendable, Identifiable {
    let id: String
    var createdAt: String?
    var expiresAt: String?
    var isCurrent: Bool?
    var ip: String?
    var userAgent: String?
}

// MARK: - Tenant / RBAC

struct Tenant: Codable, Sendable, Identifiable {
    let id: String
    var name: String
    var ownerUserId: String?
    var packageId: String?
    var creditsCents: Int?
    var handle: String?
    var role: String?
}

struct TenantMember: Codable, Sendable, Identifiable {
    let userId: String
    var role: String?
    var email: String?
    var username: String?
    var avatarUrl: String?
    var customRoleId: String?
    var roleName: String?

    var id: String { userId }
    var displayName: String { username ?? email ?? String(userId.prefix(8)) }
}

struct AccessInfo: Codable, Sendable {
    var role: String?
    var roleName: String?
    var customRoleId: String?
    var permissions: [String]?
    var serverIds: [String]?
    var dashboardSections: [String]?

    func can(_ permission: String) -> Bool {
        guard let permissions else { return true }
        return permissions.contains(permission)
    }
}

struct TenantRole: Codable, Sendable, Identifiable {
    let id: String
    var tenantId: String?
    var name: String
    var description: String?
    var permissions: String?
    var serverIds: String?
    var dashboardSections: String?
}

struct ResourceLimits: Codable, Sendable {
    var memoryMb: Int = 0
    var diskMb: Int = 0
    var cpuPercent: Int = 0
    var serverSlots: Int = 0
}

struct ResourceUsage: Codable, Sendable {
    var memoryMb: Int = 0
    var diskMb: Int = 0
    var cpuPercent: Int = 0
    var servers: Int = 0
}

struct TenantResources: Codable, Sendable {
    var pkg: ResourceLimits = .init()
    var extra: ResourceLimits = .init()
    var used: ResourceUsage = .init()
    var remaining: ResourceLimits = .init()

    enum CodingKeys: String, CodingKey {
        case pkg = "package"
        case extra, used, remaining
    }

    var totalMemoryMb: Int { pkg.memoryMb + extra.memoryMb }
    var totalDiskMb: Int { pkg.diskMb + extra.diskMb }
    var totalCpuPercent: Int { pkg.cpuPercent + extra.cpuPercent }
    var totalSlots: Int { pkg.serverSlots + extra.serverSlots }
}

// MARK: - Wallet

struct Wallet: Codable, Sendable {
    var balanceCents: Int = 0
    var paymentsEnabled: Bool = false
    var handle: String?
}

struct WalletTransaction: Codable, Sendable, Identifiable {
    let id: String
    var tenantId: String?
    var amountCents: Int = 0
    var type: String?
    var counterpartyTenantId: String?
    var counterpartyHandle: String?
    var description: String?
    var createdAt: String?
}

struct WalletPocket: Codable, Sendable, Identifiable {
    let id: String
    var name: String
    var color: String?
    var icon: String?
    var type: String?
    var balanceCents: Int = 0
    var interestRatePerDay: Double?
    var stakingDurationDays: Int?
    var lockedUntil: String?
}

// MARK: - Servers

struct ServerSummary: Codable, Sendable, Identifiable {
    let id: String
    var tenantId: String?
    var pteroServerId: Int?
    var pteroIdentifier: String?
    var name: String
    var eggId: Int?
    var dockerImage: String?
    var memoryMb: Int = 0
    var diskMb: Int = 0
    var cpuPercent: Int = 0
    var locationId: Int?
    var createdAt: String?
}

struct PrimaryAllocation: Codable, Sendable {
    var id: Int?
    var host: String?
    var port: Int?
    var isDefault: Bool?
}

struct NetworkInfo: Codable, Sendable {
    var primary: PrimaryAllocation?
    var count: Int?
}

struct LocationRef: Codable, Sendable {
    var id: Int?
    var slug: String?
    var name: String?
}

struct ServerNodeInfo: Codable, Sendable {
    var name: String?
    var fqdn: String?
    var scheme: String?
}

struct SftpDetails: Codable, Sendable {
    var host: String?
    var port: Int?
    var username: String?
    var url: String?
}

struct ServerDetails: Codable, Sendable {
    let id: String
    var name: String?
    var description: String?
    var ip: String?
    var network: NetworkInfo?
    var node: ServerNodeInfo?
    var location: LocationRef?
    var sftp: SftpDetails?
}

struct ServerSettings: Codable, Sendable {
    let id: String
    var name: String?
    var description: String?
    var sftp: SftpDetails?
    var node: ServerNodeInfo?
    var identifier: String?
}

struct Allocation: Codable, Sendable, Identifiable {
    let id: Int
    var ip: String?
    var ipAlias: String?
    var port: Int?
    var notes: String?
    var isPrimary: Bool?
    var displayHost: String?
    var displayAddress: String?
}

struct EggRef: Codable, Sendable {
    var id: Int?
    var name: String?
}

struct ServerRef: Codable, Sendable {
    var id: String?
    var name: String?
}

struct StartupVariable: Codable, Sendable, Identifiable {
    let key: String
    var name: String?
    var description: String?
    var value: String?
    var defaultValue: String?
    var isEditable: Bool?
    var rules: String?
    var id: String { key }
}

struct StartupConfig: Codable, Sendable {
    var server: ServerRef?
    var startup: String?
    var dockerImage: String?
    var environment: [String: String]?
    var variables: [StartupVariable]?
    var egg: EggRef?
}

// MARK: - Backups / Files / Activity / Schedules

struct Backup: Codable, Sendable, Identifiable {
    let id: String
    var name: String?
    var status: String?
    var sizeBytes: Int?
    var checksumSha256: String?
    var createdAt: String?
    var completedAt: String?
}

struct FileEntry: Codable, Sendable, Identifiable {
    let name: String
    var mode: String?
    var size: Int = 0
    var isFile: Bool = true
    var isSymlink: Bool = false
    var mime: String?
    var modifiedAt: String?
    var id: String { name }
}

struct FileList: Codable, Sendable {
    var directory: String?
    var items: [FileEntry] = []
}

struct FileContents: Codable, Sendable {
    var path: String?
    var content: String = ""
}

struct ActivityEntry: Codable, Sendable, Identifiable {
    let uuid: String
    var action: String?
    var description: String?
    var ip: String?
    var occurredAt: String?
    var id: String { uuid }
}

// MARK: - Catalog / Economy

struct EggInfo: Codable, Sendable, Identifiable {
    let eggId: Int
    var name: String?
    var dockerImage: String?
    var id: Int { eggId }
}

struct LocationInfo: Codable, Sendable, Identifiable {
    let id: String
    var name: String?
    var slug: String?
}

struct DailyRewards: Codable, Sendable {
    var canClaim: Bool = false
    var lastClaimISO: String?
    var currentStreak: Int = 0
    var nextStreak: Int = 0
    var baseRewardCents: Int = 0
    var streakBonusCents: Int = 0
    var totalRewardCents: Int = 0
}

struct AfkRewards: Codable, Sendable {
    var activeCount: Int = 0
    var ratePerMinuteCents: Double = 0
    var partyMultiplier: Double = 1
    var estimatedPerMinuteCents: Double = 0
}

struct RewardsStatus: Codable, Sendable {
    var daily: DailyRewards = .init()
    var afk: AfkRewards = .init()
}

struct RewardsClaimResult: Codable, Sendable {
    var ok: Bool = false
    var balanceCents: Int = 0
    var totalRewardCents: Int = 0
    var newStreak: Int = 0
}

struct ReferralInfo: Codable, Sendable {
    var referralCode: String = ""
    var referralLink: String = ""
    var totalReferred: Int = 0
    var totalEarnedCents: Int = 0
}

struct LeaderboardEntry: Codable, Sendable, Identifiable {
    var tenantId: String
    var tenantName: String?
    var owner: String?
    var creditsCents: Int = 0
    var id: String { tenantId }
}

// MARK: - Schedules

struct CronExpression: Codable, Sendable {
    var minute: String = "*"
    var hour: String = "*"
    var dayOfMonth: String = "*"
    var month: String = "*"
    var dayOfWeek: String = "*"
}

struct ScheduleTask: Codable, Sendable, Identifiable {
    let id: Int
    var sequenceId: Int?
    var action: String?
    var payload: String?
    var timeOffset: Int?
}

struct Schedule: Codable, Sendable, Identifiable {
    let id: Int
    var name: String?
    var cron: CronExpression?
    var isActive: Bool = false
    var isProcessing: Bool = false
    var lastRunAt: String?
    var nextRunAt: String?
    var tasks: [ScheduleTask] = []
}

// MARK: - Snapshots

struct SnapshotConfig: Codable, Sendable {
    var enabled: Bool = false
    var times: [String] = []
}

// MARK: - Billing

struct Purchase: Codable, Sendable, Identifiable {
    let id: String
    var amountUsdCents: Int = 0
    var creditsCents: Int = 0
    var status: String?
    var createdAt: String?
    var completedAt: String?
}

// MARK: - Store

struct StorePrices: Codable, Sendable {
    var memoryMb: Double = 0
    var diskMb: Double = 0
    var cpuPercent: Double = 0
    var serverSlot: Double = 0
}

struct StorePurchaseResult: Codable, Sendable {
    var ok: Bool = false
    var balanceCents: Int = 0
    var extras: ResourceLimits = .init()
}

// MARK: - Generic wrappers

struct Items<T: Codable & Sendable>: Codable, Sendable {
    var items: [T] = []
}

struct Ack: Codable, Sendable {
    var ok: Bool?
    var success: Bool?
}

struct URLResponsePayload: Codable, Sendable {
    var url: String = ""
}

struct PageMeta: Codable, Sendable {
    var page: Int?
    var pageSize: Int?
    var total: Int?
    var hasMore: Bool?
    var pages: Int?
}

struct Paginated<T: Codable & Sendable>: Codable, Sendable {
    var items: [T] = []
    var meta: PageMeta?
}
