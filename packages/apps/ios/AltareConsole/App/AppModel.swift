import SwiftUI
import Observation

enum ColorSchemePref: String, CaseIterable, Identifiable, Sendable {
    case system, light, dark
    var id: String { rawValue }
    var label: String { rawValue.capitalized }
    var colorScheme: ColorScheme? {
        switch self {
        case .system: return nil
        case .light: return .light
        case .dark: return .dark
        }
    }
}

@MainActor
@Observable
final class AppModel {
    enum Phase { case booting, loggedOut, needsDiscord, ready }

    var phase: Phase = .booting
    var user: UserProfile?
    var tenants: [Tenant] = []
    var activeTenantId: String?
    var access: AccessInfo?
    var recheckingDiscord = false
    var colorScheme: ColorSchemePref

    private let tenantKey = "altare_selected_tenant_id"
    private let schemeKey = "altare_color_scheme"

    init() {
        let raw = UserDefaults.standard.string(forKey: schemeKey) ?? ""
        colorScheme = ColorSchemePref(rawValue: raw) ?? .system
    }

    var activeTenant: Tenant? { tenants.first { $0.id == activeTenantId } }

    func can(_ permission: String) -> Bool { access?.can(permission) ?? true }

    // MARK: lifecycle

    func bootstrap() async {
        guard APIClient.shared.currentToken() != nil else { phase = .loggedOut; return }
        await loadAfterAuth()
    }

    func login(identifier: String, password: String) async throws {
        let res = try await APIClient.shared.login(identifier: identifier, password: password)
        APIClient.shared.setToken(res.token)
        await loadAfterAuth()
    }

    func register(email: String, username: String, password: String, referralCode: String?) async throws {
        let res = try await APIClient.shared.register(email: email, username: username, password: password, referralCode: referralCode)
        APIClient.shared.setToken(res.token)
        await loadAfterAuth()
    }

    func logout() async {
        await APIClient.shared.logout()
        APIClient.shared.setToken(nil)
        user = nil
        tenants = []
        activeTenantId = nil
        access = nil
        phase = .loggedOut
    }

    func setColorScheme(_ pref: ColorSchemePref) {
        colorScheme = pref
        UserDefaults.standard.set(pref.rawValue, forKey: schemeKey)
    }

    func selectTenant(_ id: String) {
        guard id != activeTenantId else { return }
        activeTenantId = id
        UserDefaults.standard.set(id, forKey: tenantKey)
        Task { await loadAccess() }
    }

    func recheckDiscord() async {
        guard !recheckingDiscord else { return }
        recheckingDiscord = true
        defer { recheckingDiscord = false }
        if let u = try? await APIClient.shared.me() {
            user = u
            phase = u.needsDiscordLink ? .needsDiscord : .ready
        }
    }

    func refreshUser() async {
        if let u = try? await APIClient.shared.me() { user = u }
    }

    // MARK: internals

    private func loadAfterAuth() async {
        do {
            guard let u = try await APIClient.shared.me() else {
                APIClient.shared.setToken(nil)
                phase = .loggedOut
                return
            }
            user = u
            await loadTenants()
            phase = u.needsDiscordLink ? .needsDiscord : .ready
        } catch let error as APIError where error.isUnauthorized {
            APIClient.shared.setToken(nil)
            phase = .loggedOut
        } catch {
            // transient — let the user retry from login
            phase = .loggedOut
        }
    }

    private func loadTenants() async {
        guard let list = try? await APIClient.shared.tenants() else { return }
        tenants = list
        let saved = UserDefaults.standard.string(forKey: tenantKey)
        if let saved, list.contains(where: { $0.id == saved }) {
            activeTenantId = saved
        } else {
            activeTenantId = list.first?.id
        }
        await loadAccess()
    }

    private func loadAccess() async {
        guard let tid = activeTenantId else { access = nil; return }
        access = try? await APIClient.shared.access(tid)
    }
}
