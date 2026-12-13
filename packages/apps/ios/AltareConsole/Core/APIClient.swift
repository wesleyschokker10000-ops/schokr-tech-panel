import Foundation

struct APIError: Error, LocalizedError {
    let status: Int
    let message: String
    var errorDescription: String? { message }
    var isUnauthorized: Bool { status == 401 }
}

/// Single async/await client for the Nexus-Schokr panel REST API.
/// Token is read from the Keychain on each request, so login/logout just
/// update the Keychain and every subsequent call picks it up.
final class APIClient {
    static let shared = APIClient()

    /// The official Nexus-Schokr panel (mirrors the Android client).
    let baseURL = URL(string: "https://altare.gg/")!
    private let session: URLSession
    private let decoder = JSONDecoder()

    // The in-memory token is the source of truth so auth works even where the
    // Keychain is unavailable (e.g. an unsigned app on the simulator). The
    // Keychain is a best-effort persistence layer across launches.
    private let tokenLock = NSLock()
    private var memoryToken: String?

    init() {
        let config = URLSessionConfiguration.default
        config.timeoutIntervalForRequest = 30
        config.waitsForConnectivity = true
        session = URLSession(configuration: config)
        memoryToken = Keychain.load()
    }

    func currentToken() -> String? {
        tokenLock.lock(); defer { tokenLock.unlock() }
        return memoryToken
    }

    func setToken(_ token: String?) {
        tokenLock.lock(); memoryToken = token; tokenLock.unlock()
        if let token { Keychain.save(token) } else { Keychain.clear() }
    }

    // MARK: - Core request

    func send<T: Decodable>(_ path: String, method: String = "GET", query: [URLQueryItem] = [], body: Data? = nil) async throws -> T {
        let (data, http) = try await raw(path, method: method, query: query, body: body)
        try Self.throwIfError(data: data, http: http)
        if T.self == Empty.self { return Empty() as! T }
        do {
            return try decoder.decode(T.self, from: data)
        } catch {
            throw APIError(status: http.statusCode, message: "Unexpected response from server.")
        }
    }

    func send<B: Encodable, T: Decodable>(_ path: String, method: String, body: B, query: [URLQueryItem] = []) async throws -> T {
        let data = try JSONEncoder().encode(body)
        return try await send(path, method: method, query: query, body: data)
    }

    @discardableResult
    func sendAck(_ path: String, method: String = "POST", query: [URLQueryItem] = [], body: Data? = nil) async throws -> Ack {
        try await send(path, method: method, query: query, body: body)
    }

    private func raw(_ path: String, method: String, query: [URLQueryItem], body: Data?) async throws -> (Data, HTTPURLResponse) {
        let trimmed = path.hasPrefix("/") ? String(path.dropFirst()) : path
        var components = URLComponents(url: baseURL.appendingPathComponent(trimmed), resolvingAgainstBaseURL: false)!
        if !query.isEmpty { components.queryItems = query }
        var request = URLRequest(url: components.url!)
        request.httpMethod = method
        if method != "GET" && method != "HEAD" {
            request.setValue(UUID().uuidString, forHTTPHeaderField: "Idempotency-Key")
        }
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        if let body {
            request.httpBody = body
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        }
        if let token = currentToken() {
            request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        }
        do {
            let (data, response) = try await session.data(for: request)
            guard let http = response as? HTTPURLResponse else {
                throw APIError(status: -1, message: "No response from server.")
            }
            return (data, http)
        } catch let error as APIError {
            throw error
        } catch {
            throw APIError(status: -1, message: "Can't reach Nexus-Schokr. Check your connection.")
        }
    }

    private static func throwIfError(data: Data, http: HTTPURLResponse) throws {
        guard !(200...299).contains(http.statusCode) else { return }
        var message = HTTPURLResponse.localizedString(forStatusCode: http.statusCode)
        if let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any] {
            message = (obj["error"] as? String) ?? (obj["message"] as? String) ?? message
        } else if let text = String(data: data, encoding: .utf8), !text.isEmpty {
            message = String(text.prefix(200))
        }
        switch http.statusCode {
        case 401: message = message.isEmpty ? "Your session expired. Please sign in again." : message
        case 429: message = "Too many requests — please wait a moment and try again."
        default: break
        }
        throw APIError(status: http.statusCode, message: message)
    }

    // MARK: - Auth

    struct Empty: Codable, Sendable {}
    private struct LoginBody: Encodable { let identifier: String; let password: String }
    private struct RegisterBody: Encodable { let email: String; let username: String; let password: String; let referralCode: String? }

    func login(identifier: String, password: String) async throws -> LoginResponse {
        try await send("api/auth/login", method: "POST", body: LoginBody(identifier: identifier, password: password))
    }

    func register(email: String, username: String, password: String, referralCode: String?) async throws -> LoginResponse {
        try await send("api/auth/register", method: "POST", body: RegisterBody(email: email, username: username, password: password, referralCode: referralCode))
    }

    func logout() async {
        _ = try? await sendAck("api/auth/logout")
    }

    func me() async throws -> UserProfile? {
        let res: MeResponse = try await send("api/user/me")
        return res.user
    }

    // MARK: - Account

    private struct UpdateAccountBody: Encodable { let email: String?; let username: String? }
    private struct ChangePasswordBody: Encodable { let currentPassword: String; let newPassword: String }

    func updateAccount(email: String?, username: String?) async throws {
        try await sendAck("api/auth/account", method: "PATCH", body: encode(UpdateAccountBody(email: email, username: username)))
    }

    func changePassword(current: String, new: String) async throws {
        try await sendAck("api/auth/account/password", body: encode(ChangePasswordBody(currentPassword: current, newPassword: new)))
    }

    func sessions(page: Int = 1) async throws -> [SessionEntry] {
        let res: Paginated<SessionEntry> = try await send("api/auth/sessions", query: [.init(name: "page", value: "\(page)"), .init(name: "pageSize", value: "50")])
        return res.items
    }

    func revokeSession(_ id: String) async throws {
        try await sendAck("api/auth/sessions/\(id)", method: "DELETE")
    }

    func discordLinkURL() async throws -> String {
        let res: URLResponsePayload = try await send("api/auth/discord/link")
        return res.url
    }

    // MARK: - Tenants

    func tenants() async throws -> [Tenant] {
        let res: Items<Tenant> = try await send("api/tenants")
        return res.items
    }

    func access(_ tenantId: String) async throws -> AccessInfo {
        try await send("api/tenants/\(tenantId)/access")
    }

    func resources(_ tenantId: String) async throws -> TenantResources {
        try await send("api/tenants/\(tenantId)/resources")
    }

    func members(_ tenantId: String) async throws -> [TenantMember] {
        let res: Items<TenantMember> = try await send("api/tenants/\(tenantId)/members")
        return res.items
    }

    func roles(_ tenantId: String) async throws -> [TenantRole] {
        let res: Items<TenantRole> = try await send("api/tenants/\(tenantId)/roles")
        return res.items
    }

    // MARK: - Servers

    func servers(_ tenantId: String) async throws -> [ServerSummary] {
        let res: Items<ServerSummary> = try await send("api/tenants/\(tenantId)/servers")
        return res.items
    }

    func serverDetails(_ tenantId: String, _ serverId: String) async throws -> ServerDetails {
        try await send("api/tenants/\(tenantId)/servers/\(serverId)/details")
    }

    private struct PowerBody: Encodable { let signal: String }
    func power(_ tenantId: String, _ serverId: String, signal: String) async throws {
        try await sendAck("api/tenants/\(tenantId)/servers/\(serverId)/power", body: encode(PowerBody(signal: signal)))
    }

    func serverSettings(_ tenantId: String, _ serverId: String) async throws -> ServerSettings {
        try await send("api/tenants/\(tenantId)/servers/\(serverId)/settings")
    }

    private struct SettingsBody: Encodable { let name: String?; let description: String? }
    func updateServerSettings(_ tenantId: String, _ serverId: String, name: String?, description: String?) async throws -> ServerSettings {
        try await send("api/tenants/\(tenantId)/servers/\(serverId)/settings", method: "PATCH", body: SettingsBody(name: name, description: description))
    }

    func startup(_ tenantId: String, _ serverId: String) async throws -> StartupConfig {
        try await send("api/tenants/\(tenantId)/servers/\(serverId)/startup")
    }

    func activity(_ tenantId: String, _ serverId: String) async throws -> [ActivityEntry] {
        let res: Items<ActivityEntry> = try await send("api/tenants/\(tenantId)/servers/\(serverId)/activity")
        return res.items
    }

    // MARK: - Catalog + create / delete

    func eggs() async throws -> [EggInfo] {
        let res: Items<EggInfo> = try await send("api/core/eggs")
        return res.items
    }

    func locations() async throws -> [LocationInfo] {
        let res: Items<LocationInfo> = try await send("api/core/locations")
        return res.items
    }

    struct CreateServerResult: Codable, Sendable { let id: String; var name: String? }
    private struct CreateServerBody: Encodable {
        let name: String; let eggId: Int; let memoryMb: Int; let diskMb: Int; let cpuPercent: Int; let location: String
    }
    func createServer(_ tenantId: String, name: String, eggId: Int, memoryMb: Int, diskMb: Int, cpuPercent: Int, location: String) async throws -> CreateServerResult {
        try await send("api/tenants/\(tenantId)/servers", method: "POST",
                       body: CreateServerBody(name: name, eggId: eggId, memoryMb: memoryMb, diskMb: diskMb, cpuPercent: cpuPercent, location: location))
    }

    func deleteServer(_ tenantId: String, _ serverId: String) async throws {
        try await sendAck("api/tenants/\(tenantId)/servers/\(serverId)", method: "DELETE")
    }

    // MARK: - Server config (resources / startup / reinstall)

    private struct ResourcesBody: Encodable { let memoryMb: Int; let diskMb: Int; let cpuPercent: Int }
    func updateResources(_ tenantId: String, _ serverId: String, memoryMb: Int, diskMb: Int, cpuPercent: Int) async throws {
        let _: Empty = try await send("api/tenants/\(tenantId)/servers/\(serverId)/resources", method: "PATCH",
                                      body: ResourcesBody(memoryMb: memoryMb, diskMb: diskMb, cpuPercent: cpuPercent))
    }

    struct StartupVarUpdate: Encodable, Sendable { let key: String; let value: String }
    private struct StartupBody: Encodable { let startup: String?; let variables: [StartupVarUpdate]? }
    func updateStartup(_ tenantId: String, _ serverId: String, startup: String?, variables: [StartupVarUpdate]?) async throws -> StartupConfig {
        try await send("api/tenants/\(tenantId)/servers/\(serverId)/startup", method: "PATCH",
                       body: StartupBody(startup: startup, variables: variables))
    }

    func reinstall(_ tenantId: String, _ serverId: String) async throws {
        try await sendAck("api/tenants/\(tenantId)/servers/\(serverId)/settings/reinstall", method: "POST")
    }

    // MARK: - Network allocations

    func allocations(_ tenantId: String, _ serverId: String) async throws -> [Allocation] {
        let res: Items<Allocation> = try await send("api/tenants/\(tenantId)/servers/\(serverId)/network/allocations")
        return res.items
    }
    func createAllocation(_ tenantId: String, _ serverId: String) async throws -> [Allocation] {
        let res: Items<Allocation> = try await send("api/tenants/\(tenantId)/servers/\(serverId)/network/allocations", method: "POST")
        return res.items
    }
    func setPrimaryAllocation(_ tenantId: String, _ serverId: String, _ allocationId: Int) async throws -> [Allocation] {
        let res: Items<Allocation> = try await send("api/tenants/\(tenantId)/servers/\(serverId)/network/allocations/\(allocationId)/primary", method: "POST")
        return res.items
    }
    func deleteAllocation(_ tenantId: String, _ serverId: String, _ allocationId: Int) async throws -> [Allocation] {
        let res: Items<Allocation> = try await send("api/tenants/\(tenantId)/servers/\(serverId)/network/allocations/\(allocationId)", method: "DELETE")
        return res.items
    }

    // MARK: - Schedules

    func schedules(_ tenantId: String, _ serverId: String) async throws -> [Schedule] {
        let res: Items<Schedule> = try await send("api/tenants/\(tenantId)/servers/\(serverId)/schedules")
        return res.items
    }
    struct ScheduleBody: Encodable, Sendable {
        let name: String
        let minute: String
        let hour: String
        let day_of_month: String
        let month: String
        let day_of_week: String
        let is_active: Bool
    }
    func createSchedule(_ tenantId: String, _ serverId: String, _ body: ScheduleBody) async throws -> Schedule {
        try await send("api/tenants/\(tenantId)/servers/\(serverId)/schedules", method: "POST", body: body)
    }
    func deleteSchedule(_ tenantId: String, _ serverId: String, _ scheduleId: Int) async throws {
        try await sendAck("api/tenants/\(tenantId)/servers/\(serverId)/schedules/\(scheduleId)", method: "DELETE")
    }

    // MARK: - Store

    private struct StorePricesResponse: Codable { var prices: StorePrices }
    func storePrices(_ tenantId: String) async throws -> StorePrices {
        let res: StorePricesResponse = try await send("api/tenants/\(tenantId)/store/prices")
        return res.prices
    }
    struct StorePurchaseBody: Encodable, Sendable {
        var memoryMb: Int?
        var diskMb: Int?
        var cpuPercent: Int?
        var serverSlots: Int?
    }
    func storePurchase(_ tenantId: String, _ body: StorePurchaseBody) async throws -> StorePurchaseResult {
        try await send("api/tenants/\(tenantId)/store/purchase", method: "POST", body: body)
    }

    // MARK: - Snapshots

    func snapshots(_ tenantId: String, _ serverId: String) async throws -> SnapshotConfig {
        try await send("api/tenants/\(tenantId)/servers/\(serverId)/snapshots")
    }
    func enableSnapshots(_ tenantId: String, _ serverId: String) async throws -> SnapshotConfig {
        try await send("api/tenants/\(tenantId)/servers/\(serverId)/snapshots/enable", method: "POST")
    }
    func disableSnapshots(_ tenantId: String, _ serverId: String) async throws -> SnapshotConfig {
        try await send("api/tenants/\(tenantId)/servers/\(serverId)/snapshots/disable", method: "POST")
    }

    // MARK: - Schedule tasks

    func schedule(_ tenantId: String, _ serverId: String, _ scheduleId: Int) async throws -> Schedule {
        try await send("api/tenants/\(tenantId)/servers/\(serverId)/schedules/\(scheduleId)")
    }
    struct TaskBody: Encodable, Sendable { let action: String; let payload: String; let time_offset: Int }
    func createTask(_ tenantId: String, _ serverId: String, _ scheduleId: Int, _ body: TaskBody) async throws -> ScheduleTask {
        try await send("api/tenants/\(tenantId)/servers/\(serverId)/schedules/\(scheduleId)/tasks", method: "POST", body: body)
    }
    func deleteTask(_ tenantId: String, _ serverId: String, _ scheduleId: Int, _ taskId: Int) async throws {
        try await sendAck("api/tenants/\(tenantId)/servers/\(serverId)/schedules/\(scheduleId)/tasks/\(taskId)", method: "DELETE")
    }

    // MARK: - Billing

    struct CheckoutResult: Codable, Sendable { var url: String = ""; var sessionId: String = "" }
    private struct CheckoutBody: Encodable { let amountUsdCents: Int }
    func checkout(_ tenantId: String, amountUsdCents: Int) async throws -> CheckoutResult {
        try await send("api/tenants/\(tenantId)/billing/checkout", method: "POST", body: CheckoutBody(amountUsdCents: amountUsdCents))
    }
    struct ConfirmResult: Codable, Sendable { var ok: Bool = false; var balanceCents: Int = 0 }
    private struct ConfirmBody: Encodable { let sessionId: String }
    func confirmBilling(_ tenantId: String, sessionId: String) async throws -> ConfirmResult {
        try await send("api/tenants/\(tenantId)/billing/confirm", method: "POST", body: ConfirmBody(sessionId: sessionId))
    }
    func purchases(_ tenantId: String) async throws -> [Purchase] {
        let res: Items<Purchase> = try await send("api/tenants/\(tenantId)/billing/purchases")
        return res.items
    }

    // MARK: - Team

    private struct AddMemberBody: Encodable { let email: String; let role: String? }
    func addMember(_ tenantId: String, email: String, role: String?) async throws {
        try await sendAck("api/tenants/\(tenantId)/members/by-email", body: encode(AddMemberBody(email: email, role: role)))
    }
    func removeMember(_ tenantId: String, userId: String) async throws {
        try await sendAck("api/tenants/\(tenantId)/members/\(userId)", method: "DELETE")
    }
    private struct RoleBody: Encodable { let role: String }
    func assignMemberRole(_ tenantId: String, userId: String, role: String) async throws {
        try await sendAck("api/tenants/\(tenantId)/members/\(userId)/role", method: "PATCH", body: encode(RoleBody(role: role)))
    }

    // MARK: - Console control

    private struct CommandBody: Encodable { let tenantId: String; let command: String }
    func sendCommand(_ tenantId: String, _ serverId: String, command: String) async throws {
        try await sendAck("api/core/control/servers/\(serverId)/command", body: encode(CommandBody(tenantId: tenantId, command: command)))
    }

    // MARK: - Backups

    func backups(_ tenantId: String, _ serverId: String) async throws -> [Backup] {
        let res: Items<Backup> = try await send("api/tenants/\(tenantId)/servers/\(serverId)/backups")
        return res.items
    }

    private struct CreateBackupBody: Encodable { let name: String? }
    func createBackup(_ tenantId: String, _ serverId: String, name: String?) async throws -> Backup {
        try await send("api/tenants/\(tenantId)/servers/\(serverId)/backups", method: "POST", body: CreateBackupBody(name: name))
    }

    func deleteBackup(_ tenantId: String, _ serverId: String, _ backupId: String) async throws {
        try await sendAck("api/tenants/\(tenantId)/servers/\(serverId)/backups/\(backupId)", method: "DELETE")
    }

    func backupDownloadURL(_ tenantId: String, _ serverId: String, _ backupId: String) async throws -> String {
        let res: URLResponsePayload = try await send("api/tenants/\(tenantId)/servers/\(serverId)/backups/\(backupId)/download", method: "POST")
        return res.url
    }

    // MARK: - Files

    func files(_ tenantId: String, _ serverId: String, path: String) async throws -> FileList {
        try await send("api/tenants/\(tenantId)/servers/\(serverId)/files", query: [.init(name: "path", value: path)])
    }

    func fileContents(_ tenantId: String, _ serverId: String, path: String) async throws -> FileContents {
        try await send("api/tenants/\(tenantId)/servers/\(serverId)/files/contents", query: [.init(name: "path", value: path)])
    }

    private struct WriteFileBody: Encodable { let path: String; let content: String }
    func writeFile(_ tenantId: String, _ serverId: String, path: String, content: String) async throws {
        try await sendAck("api/tenants/\(tenantId)/servers/\(serverId)/files/write", body: encode(WriteFileBody(path: path, content: content)))
    }

    private struct MkdirBody: Encodable { let path: String; let name: String }
    func createDirectory(_ tenantId: String, _ serverId: String, path: String, name: String) async throws {
        try await sendAck("api/tenants/\(tenantId)/servers/\(serverId)/files/directories", body: encode(MkdirBody(path: path, name: name)))
    }

    private struct DeleteFilesBody: Encodable { let paths: [String] }
    func deleteFiles(_ tenantId: String, _ serverId: String, paths: [String]) async throws {
        try await sendAck("api/tenants/\(tenantId)/servers/\(serverId)/files/delete", body: encode(DeleteFilesBody(paths: paths)))
    }

    private struct RenameBody: Encodable { let from: String; let to: String }
    func renameFile(_ tenantId: String, _ serverId: String, from: String, to: String) async throws {
        try await sendAck("api/tenants/\(tenantId)/servers/\(serverId)/files/rename", body: encode(RenameBody(from: from, to: to)))
    }

    private struct UploadURLBody: Encodable { let directory: String }
    func uploadURL(_ tenantId: String, _ serverId: String, directory: String) async throws -> String {
        let res: URLResponsePayload = try await send("api/tenants/\(tenantId)/servers/\(serverId)/files/uploads/url", method: "POST", body: UploadURLBody(directory: directory))
        return res.url
    }

    /// Upload bytes to a presigned Wings URL (no auth header — different host).
    func uploadData(to urlString: String, fileName: String, data: Data, mime: String) async throws {
        guard let url = URL(string: urlString) else { throw APIError(status: -1, message: "Bad upload URL.") }
        let boundary = "Boundary-\(UUID().uuidString)"
        var request = URLRequest(url: url)
        request.httpMethod = "POST"
        request.setValue("multipart/form-data; boundary=\(boundary)", forHTTPHeaderField: "Content-Type")
        var body = Data()
        body.append("--\(boundary)\r\n".data(using: .utf8)!)
        body.append("Content-Disposition: form-data; name=\"file\"; filename=\"\(fileName)\"\r\n".data(using: .utf8)!)
        body.append("Content-Type: \(mime)\r\n\r\n".data(using: .utf8)!)
        body.append(data)
        body.append("\r\n--\(boundary)--\r\n".data(using: .utf8)!)
        let (respData, response) = try await session.upload(for: request, from: body)
        if let http = response as? HTTPURLResponse, !(200...299).contains(http.statusCode) {
            throw APIError(status: http.statusCode, message: "Upload failed (HTTP \(http.statusCode)).")
        }
        _ = respData
    }

    // MARK: - Wallet

    func wallet(_ tenantId: String) async throws -> Wallet {
        try await send("api/tenants/\(tenantId)/wallet")
    }

    func transactions(_ tenantId: String, page: Int = 1) async throws -> [WalletTransaction] {
        let res: Paginated<WalletTransaction> = try await send("api/tenants/\(tenantId)/wallet/transactions", query: [.init(name: "page", value: "\(page)"), .init(name: "pageSize", value: "30")])
        return res.items
    }

    private struct TransferBody: Encodable { let to: String; let amountCents: Int }
    func transfer(_ tenantId: String, to: String, amountCents: Int) async throws {
        try await sendAck("api/tenants/\(tenantId)/wallet/transfer", body: encode(TransferBody(to: to, amountCents: amountCents)))
    }

    func pockets(_ tenantId: String) async throws -> [WalletPocket] {
        let res: Items<WalletPocket> = try await send("api/tenants/\(tenantId)/wallet/pockets")
        return res.items
    }

    // MARK: - Rewards

    func rewards(_ tenantId: String) async throws -> RewardsStatus {
        try await send("api/tenants/\(tenantId)/rewards")
    }

    func claimDaily(_ tenantId: String) async throws -> RewardsClaimResult {
        try await send("api/tenants/\(tenantId)/rewards/claim", method: "POST", body: Data())
    }

    func afkStart(_ tenantId: String) async throws { try await sendAck("api/tenants/\(tenantId)/rewards/afk/start") }
    func afkHeartbeat(_ tenantId: String) async throws { try await sendAck("api/tenants/\(tenantId)/rewards/afk/heartbeat") }
    func afkStop(_ tenantId: String) async throws { try await sendAck("api/tenants/\(tenantId)/rewards/afk/stop") }

    func referral(_ tenantId: String) async throws -> ReferralInfo {
        try await send("api/tenants/\(tenantId)/rewards/referral")
    }

    func leaderboard() async throws -> [LeaderboardEntry] {
        let res: Items<LeaderboardEntry> = try await send("api/rewards/leaderboard")
        return res.items
    }

    // MARK: - Helpers

    private func encode<B: Encodable>(_ value: B) -> Data {
        (try? JSONEncoder().encode(value)) ?? Data()
    }
}
