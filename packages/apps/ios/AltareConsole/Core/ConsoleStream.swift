import Foundation
import Observation

/// Live console + stats for one server over the panel's SSE relay.
/// The scoped stream owns its relay reference and reconnects with exponential backoff.
/// All observable state is mutated on the main actor.
@MainActor
@Observable
final class ConsoleStream {
    private(set) var lines: [String] = []
    private(set) var status: String = "offline"
    private(set) var connected = false
    private(set) var cpuPercent: Double = 0
    private(set) var memoryUsedBytes: Int = 0
    private(set) var memoryTotalBytes: Int = 0

    let tenantId: String
    let serverId: String
    private var task: Task<Void, Never>?

    private static let streamSession: URLSession = {
        let config = URLSessionConfiguration.default
        config.timeoutIntervalForRequest = 75
        config.timeoutIntervalForResource = .infinity
        config.waitsForConnectivity = true
        return URLSession(configuration: config)
    }()

    init(tenantId: String, serverId: String) {
        self.tenantId = tenantId
        self.serverId = serverId
    }

    func start() {
        guard task == nil else { return }
        task = Task { [weak self] in await self?.run() }
    }

    func stop() {
        task?.cancel()
        task = nil
        connected = false
    }

    private func run() async {
        var backoff = 1.0
        while !Task.isCancelled {
            do {
                try await connectOnce { backoff = 1.0 }
            } catch {
                // fall through to backoff
            }
            if Task.isCancelled { break }
            let jitter = Double.random(in: 0.5...1.5)
            let delay = min(30.0, backoff) * jitter
            try? await Task.sleep(nanoseconds: UInt64(delay * 1_000_000_000))
            backoff = min(30.0, backoff * 2)
        }
    }

    private func connectOnce(onConnected: () -> Void) async throws {
        guard let token = APIClient.shared.currentToken() else { return }
        var comps = URLComponents(
            url: APIClient.shared.baseURL.appendingPathComponent("api/core/updates/subscribe"),
            resolvingAgainstBaseURL: false
        )!
        comps.queryItems = [
            URLQueryItem(name: "token", value: token),
            URLQueryItem(name: "tenants", value: tenantId),
            URLQueryItem(name: "servers", value: serverId),
        ]
        var request = URLRequest(url: comps.url!)
        request.setValue("text/event-stream", forHTTPHeaderField: "Accept")

        let (bytes, response) = try await Self.streamSession.bytes(for: request)
        guard let http = response as? HTTPURLResponse, (200...299).contains(http.statusCode) else {
            throw APIError(status: -1, message: "stream failed")
        }
        defer { connected = false }
        for try await line in bytes.lines {
            if Task.isCancelled { break }
            if line.hasPrefix("data:") {
                handle(frame: String(line.dropFirst(5)).trimmingCharacters(in: .whitespaces), onConnected: onConnected)
            }
        }
    }

    private func handle(frame: String, onConnected: () -> Void) {
        guard let data = frame.data(using: .utf8),
              let obj = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any],
              let type = obj["type"] as? String
        else { return }
        let payload = obj["data"] as? [String: Any]

        switch type {
        case "connected":
            onConnected()
        case "console_connection":
            if matches(payload) { connected = (payload?["state"] as? String) == "connected" }
        case "console_output", "install_output":
            if matches(payload), let line = (payload?["line"] ?? payload?["output"]) as? String {
                append(Format.stripAnsi(line))
            }
        case "install_started":
            if matches(payload) { append("[installing…]") }
        case "install_completed":
            if matches(payload) { append("[install complete]") }
        case "server_status":
            if matches(payload), let s = payload?["status"] as? String { status = s }
        case "server_stats":
            if matches(payload), let stats = payload?["stats"] as? [String: Any] { parseStats(stats) }
        default:
            break
        }
    }

    private func matches(_ payload: [String: Any]?) -> Bool {
        (payload?["serverId"] as? String) == serverId
    }

    private func append(_ line: String) {
        lines.append(line)
        if lines.count > 600 { lines.removeFirst(lines.count - 600) }
    }

    private func parseStats(_ stats: [String: Any]) {
        if let cpu = stats["cpu"] as? [String: Any] {
            let used = doubleValue(cpu["used"])
            cpuPercent = used <= 1.0 ? used * 100 : used
        } else if let abs = stats["cpu_absolute"] {
            cpuPercent = doubleValue(abs)
        }
        if let mem = stats["memory"] as? [String: Any] {
            memoryUsedBytes = Int(doubleValue(mem["used"]))
            memoryTotalBytes = Int(doubleValue(mem["total"]))
        } else if let bytes = stats["memory_bytes"] {
            memoryUsedBytes = Int(doubleValue(bytes))
        }
    }

    private func doubleValue(_ any: Any?) -> Double {
        if let d = any as? Double { return d }
        if let i = any as? Int { return Double(i) }
        if let s = any as? String, let d = Double(s) { return d }
        return 0
    }
}
