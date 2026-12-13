import SwiftUI

// MARK: - View model

@MainActor
@Observable
final class AccountViewModel {
    enum LoadState {
        case loading
        case loaded(TenantResources)
        case failed(String)
    }

    var resourcesState: LoadState = .loading

    // Account details form
    var email = ""
    var username = ""
    var savingAccount = false
    var accountMessage: String?
    var accountMessageIsError = false

    // Change password form
    var currentPassword = ""
    var newPassword = ""
    var savingPassword = false
    var passwordMessage: String?
    var passwordMessageIsError = false

    // Discord
    var openingDiscord = false
    var discordError: String?

    private var didPrefill = false

    func prefill(from user: UserProfile?) {
        guard !didPrefill else { return }
        didPrefill = true
        email = user?.email ?? ""
        username = user?.username ?? ""
    }

    func loadResources(_ tenantId: String) async {
        guard !tenantId.isEmpty else {
            resourcesState = .failed("No active team selected.")
            return
        }
        do {
            let res = try await APIClient.shared.resources(tenantId)
            resourcesState = .loaded(res)
        } catch let error as APIError {
            resourcesState = .failed(error.message)
        } catch {
            resourcesState = .failed("Couldn't load resources.")
        }
    }

    func saveAccount(refresh: @escaping () async -> Void) async {
        savingAccount = true
        accountMessage = nil
        defer { savingAccount = false }
        let trimmedEmail = email.trimmingCharacters(in: .whitespacesAndNewlines)
        let trimmedUsername = username.trimmingCharacters(in: .whitespacesAndNewlines)
        do {
            try await APIClient.shared.updateAccount(
                email: trimmedEmail.isEmpty ? nil : trimmedEmail,
                username: trimmedUsername.isEmpty ? nil : trimmedUsername
            )
            await refresh()
            accountMessageIsError = false
            accountMessage = "Account updated."
        } catch let error as APIError {
            accountMessageIsError = true
            accountMessage = error.message
        } catch {
            accountMessageIsError = true
            accountMessage = "Couldn't update account."
        }
    }

    func savePassword() async {
        savingPassword = true
        passwordMessage = nil
        defer { savingPassword = false }
        guard !currentPassword.isEmpty, !newPassword.isEmpty else {
            passwordMessageIsError = true
            passwordMessage = "Enter your current and new password."
            return
        }
        do {
            try await APIClient.shared.changePassword(current: currentPassword, new: newPassword)
            currentPassword = ""
            newPassword = ""
            passwordMessageIsError = false
            passwordMessage = "Password changed."
        } catch let error as APIError {
            passwordMessageIsError = true
            passwordMessage = error.message
        } catch {
            passwordMessageIsError = true
            passwordMessage = "Couldn't change password."
        }
    }

    func discordLinkURL() async -> URL? {
        openingDiscord = true
        discordError = nil
        defer { openingDiscord = false }
        do {
            let urlString = try await APIClient.shared.discordLinkURL()
            guard let url = URL(string: urlString) else {
                discordError = "Invalid Discord link."
                return nil
            }
            return url
        } catch let error as APIError {
            discordError = error.message
            return nil
        } catch {
            discordError = "Couldn't start Discord linking."
            return nil
        }
    }
}

// MARK: - Screen

struct AccountScreen: View {
    @Environment(AppModel.self) private var app
    @Environment(\.openURL) private var openURL
    @State private var model = AccountViewModel()
    @State private var showSignOutConfirm = false

    var body: some View {
        ScrollView {
            VStack(spacing: 16) {
                profileHeader
                resourcesCard
                accountDetailsCard
                passwordCard
                appearanceCard
                discordCard
                billingLink
                teamLink
                sessionsLink
                signOutButton
            }
            .padding()
        }
        .appBackground()
        .navigationTitle("Account")
        .task {
            model.prefill(from: app.user)
            await model.loadResources(app.activeTenantId ?? "")
        }
        .refreshable {
            await model.loadResources(app.activeTenantId ?? "")
        }
        .alert("Sign out?", isPresented: $showSignOutConfirm) {
            Button("Sign out", role: .destructive) {
                Task { await app.logout() }
            }
            Button("Cancel", role: .cancel) {}
        } message: {
            Text("You'll need to sign in again to use Nexus-Schokr.")
        }
    }

    // MARK: Profile header

    private var profileHeader: some View {
        GlassCard {
            HStack(spacing: 14) {
                Avatar(url: app.user?.avatarUrl, name: app.user?.displayName ?? "?", size: 64)
                VStack(alignment: .leading, spacing: 4) {
                    Text(app.user?.displayName ?? "Account")
                        .font(.title3.weight(.semibold))
                        .lineLimit(1)
                    if let email = app.user?.email, !email.isEmpty {
                        Text(email)
                            .font(.subheadline)
                            .foregroundStyle(.secondary)
                            .lineLimit(1)
                    }
                    if app.user?.isAdmin == true {
                        Text("Admin")
                            .font(.caption.weight(.semibold))
                            .padding(.horizontal, 10)
                            .padding(.vertical, 3)
                            .foregroundStyle(Palette.accent)
                            .background(Palette.accent.opacity(0.18), in: Capsule())
                    }
                }
                Spacer(minLength: 0)
            }
        }
    }

    // MARK: Resources

    private var resourcesCard: some View {
        SectionCard(title: "Resources", systemImage: "chart.bar.fill") {
            switch model.resourcesState {
            case .loading:
                ProgressView().frame(maxWidth: .infinity, alignment: .center).padding(.vertical, 8)
            case let .failed(message):
                VStack(alignment: .leading, spacing: 10) {
                    Label(message, systemImage: "exclamationmark.triangle")
                        .font(.subheadline)
                        .foregroundStyle(.secondary)
                    SecondaryButton(title: "Retry", systemImage: "arrow.clockwise") {
                        Task { await model.loadResources(app.activeTenantId ?? "") }
                    }
                }
            case let .loaded(res):
                VStack(spacing: 14) {
                    ResourceBar(
                        systemImage: "memorychip",
                        label: "Memory",
                        used: res.used.memoryMb,
                        total: res.totalMemoryMb,
                        render: { Format.megabytes($0) }
                    )
                    ResourceBar(
                        systemImage: "internaldrive",
                        label: "Disk",
                        used: res.used.diskMb,
                        total: res.totalDiskMb,
                        render: { Format.megabytes($0) }
                    )
                    ResourceBar(
                        systemImage: "cpu",
                        label: "CPU",
                        used: res.used.cpuPercent,
                        total: res.totalCpuPercent,
                        render: { "\($0)%" }
                    )
                    ResourceBar(
                        systemImage: "server.rack",
                        label: "Servers",
                        used: res.used.servers,
                        total: res.totalSlots,
                        render: { "\($0)" }
                    )
                }
            }
        }
    }

    // MARK: Account details

    private var accountDetailsCard: some View {
        SectionCard(title: "Account details", systemImage: "person.text.rectangle") {
            VStack(alignment: .leading, spacing: 12) {
                VStack(alignment: .leading, spacing: 4) {
                    Text("Email").font(.caption).foregroundStyle(.secondary)
                    TextField("Email", text: $model.email)
                        .textFieldStyle(.roundedBorder)
                        .textContentType(.emailAddress)
                        .keyboardType(.emailAddress)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                }
                VStack(alignment: .leading, spacing: 4) {
                    Text("Username").font(.caption).foregroundStyle(.secondary)
                    TextField("Username", text: $model.username)
                        .textFieldStyle(.roundedBorder)
                        .textContentType(.username)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                }
                if let message = model.accountMessage {
                    Text(message)
                        .font(.caption)
                        .foregroundStyle(model.accountMessageIsError ? Palette.danger : Palette.running)
                }
                PrimaryButton(title: "Save", systemImage: "checkmark", isLoading: model.savingAccount) {
                    Task { await model.saveAccount(refresh: { await app.refreshUser() }) }
                }
            }
        }
    }

    // MARK: Change password

    private var passwordCard: some View {
        SectionCard(title: "Change password", systemImage: "lock.rotation") {
            let hasPassword = app.user?.hasPassword != false
            VStack(alignment: .leading, spacing: 12) {
                if !hasPassword {
                    Label(
                        "Your account uses a social login. There's no password to change.",
                        systemImage: "info.circle"
                    )
                    .font(.caption)
                    .foregroundStyle(.secondary)
                }
                SecureField("Current password", text: $model.currentPassword)
                    .textFieldStyle(.roundedBorder)
                    .textContentType(.password)
                    .disabled(!hasPassword)
                SecureField("New password", text: $model.newPassword)
                    .textFieldStyle(.roundedBorder)
                    .textContentType(.newPassword)
                    .disabled(!hasPassword)
                if let message = model.passwordMessage {
                    Text(message)
                        .font(.caption)
                        .foregroundStyle(model.passwordMessageIsError ? Palette.danger : Palette.running)
                }
                PrimaryButton(
                    title: "Save",
                    systemImage: "checkmark",
                    isLoading: model.savingPassword,
                    enabled: hasPassword
                ) {
                    Task { await model.savePassword() }
                }
            }
        }
    }

    // MARK: Appearance

    private var appearanceCard: some View {
        SectionCard(title: "Appearance", systemImage: "paintpalette") {
            Picker("Appearance", selection: Binding(
                get: { app.colorScheme },
                set: { app.setColorScheme($0) }
            )) {
                ForEach(ColorSchemePref.allCases) { pref in
                    Text(pref.label).tag(pref)
                }
            }
            .pickerStyle(.segmented)
        }
    }

    // MARK: Discord

    private var discordCard: some View {
        SectionCard(title: "Discord", systemImage: "bubble.left.and.bubble.right") {
            VStack(alignment: .leading, spacing: 10) {
                if app.user?.needsDiscordLink == false {
                    Label("Discord linked", systemImage: "checkmark.seal.fill")
                        .font(.subheadline)
                        .foregroundStyle(Palette.running)
                } else {
                    Text("Link your Discord account to unlock rewards and verification.")
                        .font(.caption)
                        .foregroundStyle(.secondary)
                    if let error = model.discordError {
                        Text(error)
                            .font(.caption)
                            .foregroundStyle(Palette.danger)
                    }
                    SecondaryButton(title: "Link Discord", systemImage: "link") {
                        Task {
                            if let url = await model.discordLinkURL() {
                                openURL(url)
                            }
                        }
                    }
                    .disabled(model.openingDiscord)
                }
            }
        }
    }

    // MARK: Sessions link

    private var sessionsLink: some View {
        NavigationLink {
            SessionsScreen()
        } label: {
            HStack(spacing: 12) {
                Image(systemName: "laptopcomputer.and.iphone")
                    .foregroundStyle(Palette.accent)
                    .frame(width: 24)
                Text("Active sessions").font(.body)
                Spacer()
                Image(systemName: "chevron.right")
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(.secondary)
            }
            .padding(16)
            .frame(maxWidth: .infinity, alignment: .leading)
            .glassEffect(.regular, in: .rect(cornerRadius: 22))
            .contentShape(.rect(cornerRadius: 22))
        }
        .buttonStyle(.plain)
    }

    private func navRow<Destination: View>(_ title: String, systemImage: String, @ViewBuilder destination: @escaping () -> Destination) -> some View {
        NavigationLink {
            destination()
        } label: {
            HStack(spacing: 12) {
                Image(systemName: systemImage).foregroundStyle(Palette.accent).frame(width: 24)
                Text(title).font(.body)
                Spacer()
                Image(systemName: "chevron.right").font(.caption.weight(.semibold)).foregroundStyle(.secondary)
            }
            .padding(16)
            .frame(maxWidth: .infinity, alignment: .leading)
            .glassEffect(.regular, in: .rect(cornerRadius: 22))
            .contentShape(.rect(cornerRadius: 22))
        }
        .buttonStyle(.plain)
    }

    private var billingLink: some View { navRow("Billing & top-up", systemImage: "creditcard") { BillingView() } }
    private var teamLink: some View { navRow("Team & roles", systemImage: "person.2") { TeamScreen() } }

    // MARK: Sign out

    private var signOutButton: some View {
        SecondaryButton(title: "Sign out", systemImage: "rectangle.portrait.and.arrow.right", tint: Palette.danger) {
            showSignOutConfirm = true
        }
    }
}
