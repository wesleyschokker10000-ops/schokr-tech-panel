import SwiftUI
import Observation

struct ServerInfoView: View {
    let tenantId: String
    let serverId: String
    let server: ServerSummary

    @State private var model: InfoModel

    init(tenantId: String, serverId: String, server: ServerSummary) {
        self.tenantId = tenantId
        self.serverId = serverId
        self.server = server
        _model = State(initialValue: InfoModel(tenantId: tenantId, serverId: serverId, server: server))
    }

    var body: some View {
        Group {
            if model.loading && model.details == nil {
                LoadingView()
            } else if let error = model.error, model.details == nil {
                ErrorStateView(title: "Couldn't load server", message: error, systemImage: "server.rack") {
                    Task { await model.load() }
                }
            } else {
                ScrollView {
                    VStack(spacing: 16) {
                        connectionCard
                        settingsCard
                        resourcesCard
                        startupCard
                        managementCard
                        dangerCard
                        activityCard
                    }
                    .padding()
                }
            }
        }
        .appBackground()
        .task { if model.details == nil && model.error == nil { await model.load() } }
        .refreshable { await model.load() }
        .alert("Error", isPresented: Binding(get: { model.actionError != nil }, set: { if !$0 { model.actionError = nil } })) {
            Button("OK", role: .cancel) { model.actionError = nil }
        } message: {
            Text(model.actionError ?? "")
        }
        .confirmationDialog(
            "Reinstall server?",
            isPresented: $model.confirmReinstall,
            titleVisibility: .visible
        ) {
            Button("Reinstall", role: .destructive) { Task { await model.reinstall() } }
            Button("Cancel", role: .cancel) {}
        } message: {
            Text("This wipes the install and re-runs the egg install script. Your files may be overwritten. This cannot be undone.")
        }
    }

    // MARK: - Connection

    private var connectionCard: some View {
        SectionCard(title: "Connection", systemImage: "network") {
            VStack(alignment: .leading, spacing: 10) {
                CopyRow(label: "Address", value: address)
                if let ip = model.details?.ip, !ip.isEmpty {
                    CopyRow(label: "IP", value: ip)
                }
                if let node = model.details?.node?.name ?? model.details?.node?.fqdn, !node.isEmpty {
                    CopyRow(label: "Node", value: node)
                }
                if let loc = model.details?.location?.name, !loc.isEmpty {
                    CopyRow(label: "Location", value: loc)
                }
                if let sftp = model.details?.sftp {
                    Divider()
                    Text("SFTP").font(.subheadline.weight(.semibold))
                    if let host = sftp.host, !host.isEmpty {
                        let port = sftp.port ?? 2022
                        CopyRow(label: "Host", value: "\(host):\(port)")
                    }
                    if let user = sftp.username, !user.isEmpty {
                        CopyRow(label: "Username", value: user)
                    }
                    if let url = sftp.url, !url.isEmpty {
                        CopyRow(label: "URL", value: url)
                    }
                }
            }
        }
    }

    private var address: String {
        if let primary = model.details?.network?.primary,
           let host = primary.host, let port = primary.port {
            return "\(host):\(port)"
        }
        if let ip = model.details?.ip, !ip.isEmpty { return ip }
        return "—"
    }

    // MARK: - Settings (editable)

    private var settingsCard: some View {
        SectionCard(title: "Details", systemImage: "pencil") {
            VStack(alignment: .leading, spacing: 12) {
                VStack(alignment: .leading, spacing: 6) {
                    Text("Name").font(.caption).foregroundStyle(.secondary)
                    TextField("Server name", text: $model.editName)
                        .textFieldStyle(.plain)
                        .altareField()
                }
                VStack(alignment: .leading, spacing: 6) {
                    Text("Description").font(.caption).foregroundStyle(.secondary)
                    TextField("Description", text: $model.editDescription, axis: .vertical)
                        .lineLimit(2...5)
                        .textFieldStyle(.plain)
                        .padding(10)
                        .glassEffect(.regular, in: .rect(cornerRadius: 12))
                }
                if model.settingsSaved {
                    Label("Saved", systemImage: "checkmark.circle.fill")
                        .font(.caption)
                        .foregroundStyle(Palette.running)
                }
                PrimaryButton(
                    title: "Save details",
                    systemImage: "checkmark",
                    isLoading: model.savingSettings,
                    enabled: model.canSaveSettings
                ) {
                    Task { await model.saveSettings() }
                }
            }
        }
    }

    // MARK: - Resources

    private var resourcesCard: some View {
        SectionCard(title: "Resources", systemImage: "cpu") {
            VStack(alignment: .leading, spacing: 16) {
                ResourceStepper(
                    systemImage: "memorychip",
                    label: "Memory",
                    value: $model.editMemoryMb,
                    step: 256,
                    min: 256,
                    max: model.maxMemoryMb,
                    render: Format.megabytes
                )
                ResourceStepper(
                    systemImage: "internaldrive",
                    label: "Disk",
                    value: $model.editDiskMb,
                    step: 512,
                    min: 512,
                    max: model.maxDiskMb,
                    render: Format.megabytes
                )
                ResourceStepper(
                    systemImage: "gauge.with.dots.needle.67percent",
                    label: "CPU",
                    value: $model.editCpuPercent,
                    step: 25,
                    min: 25,
                    max: model.maxCpuPercent,
                    render: { "\($0)%" }
                )
                if model.resources != nil {
                    Text("Each limit caps at this server's current value plus your team's remaining allocation.")
                        .font(.caption2)
                        .foregroundStyle(.secondary)
                }
                if model.resourcesSaved {
                    Label("Saved", systemImage: "checkmark.circle.fill")
                        .font(.caption)
                        .foregroundStyle(Palette.running)
                }
                PrimaryButton(
                    title: "Save resources",
                    systemImage: "checkmark",
                    isLoading: model.savingResources,
                    enabled: model.canSaveResources
                ) {
                    Task { await model.saveResources() }
                }
            }
        }
    }

    // MARK: - Startup

    private var startupCard: some View {
        SectionCard(title: "Startup", systemImage: "terminal") {
            VStack(alignment: .leading, spacing: 12) {
                VStack(alignment: .leading, spacing: 6) {
                    Text("Startup command").font(.caption).foregroundStyle(.secondary)
                    TextField("Startup command", text: $model.editStartup, axis: .vertical)
                        .lineLimit(2...6)
                        .font(.system(.footnote, design: .monospaced))
                        .textFieldStyle(.plain)
                        .padding(10)
                        .glassEffect(.regular, in: .rect(cornerRadius: 12))
                }

                if !model.editVariables.isEmpty {
                    Divider()
                    Text("Variables").font(.subheadline.weight(.semibold))
                    ForEach($model.editVariables) { $variable in
                        VStack(alignment: .leading, spacing: 6) {
                            Text(variable.name ?? variable.key).font(.subheadline)
                            if let desc = variable.description, !desc.isEmpty {
                                Text(desc).font(.caption).foregroundStyle(.secondary)
                            }
                            if variable.isEditable == false {
                                Text(variable.value ?? variable.defaultValue ?? "—")
                                    .font(.system(.footnote, design: .monospaced))
                                    .foregroundStyle(.secondary)
                                    .textSelection(.enabled)
                                    .frame(maxWidth: .infinity, alignment: .leading)
                            } else {
                                TextField(
                                    variable.defaultValue ?? variable.key,
                                    text: Binding(
                                        get: { variable.value ?? "" },
                                        set: { variable.value = $0 }
                                    )
                                )
                                .textInputAutocapitalization(.never)
                                .autocorrectionDisabled()
                                .font(.system(.footnote, design: .monospaced))
                                .textFieldStyle(.plain)
                                .altareField()
                            }
                        }
                        .frame(maxWidth: .infinity, alignment: .leading)
                    }
                }

                if model.startupSaved {
                    Label("Saved", systemImage: "checkmark.circle.fill")
                        .font(.caption)
                        .foregroundStyle(Palette.running)
                }
                PrimaryButton(
                    title: "Save startup",
                    systemImage: "checkmark",
                    isLoading: model.savingStartup,
                    enabled: model.canSaveStartup
                ) {
                    Task { await model.saveStartup() }
                }
            }
        }
    }

    // MARK: - Management

    private var managementCard: some View {
        SectionCard(title: "Management", systemImage: "slider.horizontal.3") {
            VStack(spacing: 0) {
                NavigationLink {
                    ServerNetworkView(tenantId: tenantId, serverId: serverId)
                } label: {
                    ManagementRow(
                        systemImage: "point.3.connected.trianglepath.dotted",
                        title: "Network allocations",
                        subtitle: "Manage ports and primary address"
                    )
                }
                .buttonStyle(.plain)
                Divider()
                NavigationLink {
                    ServerSchedulesView(tenantId: tenantId, serverId: serverId)
                } label: {
                    ManagementRow(
                        systemImage: "calendar.badge.clock",
                        title: "Schedules",
                        subtitle: "Automate power and command tasks"
                    )
                }
                .buttonStyle(.plain)
            }
        }
    }

    // MARK: - Danger zone

    private var dangerCard: some View {
        SectionCard(title: "Danger zone", systemImage: "exclamationmark.triangle") {
            VStack(alignment: .leading, spacing: 10) {
                Text("Reinstalling re-runs the egg install script. Your files may be overwritten.")
                    .font(.caption)
                    .foregroundStyle(.secondary)
                SecondaryButton(
                    title: model.reinstalling ? "Reinstalling…" : "Reinstall server",
                    systemImage: "arrow.triangle.2.circlepath",
                    tint: Palette.danger
                ) {
                    model.confirmReinstall = true
                }
                .disabled(model.reinstalling)
            }
        }
    }

    // MARK: - Activity

    private var activityCard: some View {
        SectionCard(title: "Recent activity", systemImage: "clock.arrow.circlepath") {
            if model.activity.isEmpty {
                Text("No recent activity.").font(.footnote).foregroundStyle(.secondary)
            } else {
                VStack(alignment: .leading, spacing: 12) {
                    ForEach(model.activity) { entry in
                        VStack(alignment: .leading, spacing: 2) {
                            Text(entry.action ?? entry.description ?? "Activity")
                                .font(.subheadline)
                            if let action = entry.action, let desc = entry.description,
                               !desc.isEmpty, desc != action {
                                Text(desc).font(.caption).foregroundStyle(.secondary)
                            }
                            HStack(spacing: 6) {
                                Text(Format.relative(entry.occurredAt))
                                if let ip = entry.ip, !ip.isEmpty {
                                    Text("·")
                                    Text(ip)
                                }
                            }
                            .font(.caption)
                            .foregroundStyle(.secondary)
                        }
                        .frame(maxWidth: .infinity, alignment: .leading)
                    }
                }
            }
        }
    }
}

// MARK: - Copyable row

private struct CopyRow: View {
    let label: String
    let value: String
    @State private var copied = false

    var body: some View {
        HStack(alignment: .top, spacing: 8) {
            Text(label).font(.subheadline).foregroundStyle(.secondary)
            Spacer(minLength: 12)
            Text(value)
                .font(.subheadline)
                .multilineTextAlignment(.trailing)
                .textSelection(.enabled)
            Button {
                UIPasteboard.general.string = value
                copied = true
                Task {
                    try? await Task.sleep(for: .seconds(1.5))
                    copied = false
                }
            } label: {
                Image(systemName: copied ? "checkmark" : "doc.on.doc")
                    .font(.caption)
                    .foregroundStyle(copied ? Palette.running : Palette.accent)
            }
            .buttonStyle(.plain)
        }
    }
}

// MARK: - Resource stepper

private struct ResourceStepper: View {
    let systemImage: String
    let label: String
    @Binding var value: Int
    let step: Int
    let min: Int
    let max: Int
    var render: (Int) -> String

    private var canDecrement: Bool { value - step >= min }
    private var canIncrement: Bool { value + step <= max }

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(spacing: 8) {
                Image(systemName: systemImage).foregroundStyle(.secondary).frame(width: 18)
                Text(label).font(.subheadline)
                Spacer()
                Text(render(value))
                    .font(.subheadline.monospacedDigit().weight(.semibold))
            }
            HStack {
                Button {
                    value = Swift.max(min, value - step)
                } label: {
                    Image(systemName: "minus")
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, 8)
                }
                .buttonStyle(.glass)
                .disabled(!canDecrement)

                Button {
                    value = Swift.min(max, value + step)
                } label: {
                    Image(systemName: "plus")
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, 8)
                }
                .buttonStyle(.glass)
                .disabled(!canIncrement)
            }
            Text("Max \(render(max))")
                .font(.caption2)
                .foregroundStyle(.secondary)
        }
    }
}

// MARK: - Management row

private struct ManagementRow: View {
    let systemImage: String
    let title: String
    let subtitle: String

    var body: some View {
        HStack(spacing: 12) {
            Image(systemName: systemImage)
                .font(.body)
                .foregroundStyle(Palette.accent)
                .frame(width: 26)
            VStack(alignment: .leading, spacing: 2) {
                Text(title).font(.subheadline.weight(.medium)).foregroundStyle(.primary)
                Text(subtitle).font(.caption).foregroundStyle(.secondary)
            }
            Spacer()
            Image(systemName: "chevron.right")
                .font(.caption.weight(.semibold))
                .foregroundStyle(.secondary)
        }
        .padding(.vertical, 10)
        .contentShape(Rectangle())
    }
}

// MARK: - Model

@MainActor
@Observable
final class InfoModel {
    let tenantId: String
    let serverId: String
    let server: ServerSummary

    var details: ServerDetails?
    var settings: ServerSettings?
    var startup: StartupConfig?
    var resources: TenantResources?
    var activity: [ActivityEntry] = []

    // Settings
    var editName = ""
    var editDescription = ""
    var savingSettings = false
    var settingsSaved = false

    // Resources
    var editMemoryMb = 0
    var editDiskMb = 0
    var editCpuPercent = 0
    var savingResources = false
    var resourcesSaved = false

    // Startup
    var editStartup = ""
    var editVariables: [StartupVariable] = []
    var savingStartup = false
    var startupSaved = false

    // Danger
    var confirmReinstall = false
    var reinstalling = false

    var loading = false
    var error: String?
    var actionError: String?

    init(tenantId: String, serverId: String, server: ServerSummary) {
        self.tenantId = tenantId
        self.serverId = serverId
        self.server = server
        editMemoryMb = server.memoryMb
        editDiskMb = server.diskMb
        editCpuPercent = server.cpuPercent
    }

    // MARK: derived caps

    var maxMemoryMb: Int { server.memoryMb + (resources?.remaining.memoryMb ?? 0) }
    var maxDiskMb: Int { server.diskMb + (resources?.remaining.diskMb ?? 0) }
    var maxCpuPercent: Int { server.cpuPercent + (resources?.remaining.cpuPercent ?? 0) }

    // MARK: validation

    var canSaveSettings: Bool {
        guard !savingSettings else { return false }
        let trimmed = editName.trimmingCharacters(in: .whitespaces)
        guard !trimmed.isEmpty else { return false }
        let baseName = settings?.name ?? details?.name ?? server.name
        let baseDesc = settings?.description ?? details?.description ?? ""
        return trimmed != baseName || editDescription != baseDesc
    }

    var canSaveResources: Bool {
        guard !savingResources else { return false }
        return editMemoryMb != server.memoryMb
            || editDiskMb != server.diskMb
            || editCpuPercent != server.cpuPercent
    }

    var canSaveStartup: Bool {
        guard !savingStartup else { return false }
        let baseStartup = startup?.startup ?? ""
        if editStartup != baseStartup { return true }
        let original = startup?.variables ?? []
        guard original.count == editVariables.count else { return true }
        for (a, b) in zip(original, editVariables) where (a.value ?? "") != (b.value ?? "") {
            return true
        }
        return false
    }

    // MARK: load

    func load() async {
        loading = true
        defer { loading = false }
        do {
            async let d = APIClient.shared.serverDetails(tenantId, serverId)
            async let s = APIClient.shared.serverSettings(tenantId, serverId)
            async let st = APIClient.shared.startup(tenantId, serverId)
            async let act = APIClient.shared.activity(tenantId, serverId)
            async let res = APIClient.shared.resources(tenantId)
            let (details, settings, startup, activity, resources) = try await (d, s, st, act, res)
            self.details = details
            self.settings = settings
            self.startup = startup
            self.activity = activity
            self.resources = resources

            editName = settings.name ?? details.name ?? server.name
            editDescription = settings.description ?? details.description ?? ""

            editMemoryMb = server.memoryMb
            editDiskMb = server.diskMb
            editCpuPercent = server.cpuPercent

            editStartup = startup.startup ?? ""
            editVariables = startup.variables ?? []
            error = nil
        } catch let e as APIError {
            error = e.message
        } catch {
            self.error = error.localizedDescription
        }
    }

    // MARK: save settings

    func saveSettings() async {
        savingSettings = true
        settingsSaved = false
        defer { savingSettings = false }
        do {
            let updated = try await APIClient.shared.updateServerSettings(
                tenantId, serverId,
                name: editName.trimmingCharacters(in: .whitespaces),
                description: editDescription
            )
            settings = updated
            editName = updated.name ?? editName
            editDescription = updated.description ?? editDescription
            settingsSaved = true
        } catch let e as APIError {
            actionError = e.message
        } catch {
            actionError = error.localizedDescription
        }
    }

    // MARK: save resources

    func saveResources() async {
        savingResources = true
        resourcesSaved = false
        defer { savingResources = false }
        do {
            try await APIClient.shared.updateResources(
                tenantId, serverId,
                memoryMb: editMemoryMb,
                diskMb: editDiskMb,
                cpuPercent: editCpuPercent
            )
            // Refresh remaining limits so caps stay accurate after a change.
            resources = try? await APIClient.shared.resources(tenantId)
            resourcesSaved = true
        } catch let e as APIError {
            actionError = e.message
        } catch {
            actionError = error.localizedDescription
        }
    }

    // MARK: save startup

    func saveStartup() async {
        savingStartup = true
        startupSaved = false
        defer { savingStartup = false }
        do {
            let edits = editVariables
                .filter { $0.isEditable != false }
                .map { APIClient.StartupVarUpdate(key: $0.key, value: $0.value ?? "") }
            let updated = try await APIClient.shared.updateStartup(
                tenantId, serverId,
                startup: editStartup,
                variables: edits
            )
            startup = updated
            editStartup = updated.startup ?? editStartup
            editVariables = updated.variables ?? editVariables
            startupSaved = true
        } catch let e as APIError {
            actionError = e.message
        } catch {
            actionError = error.localizedDescription
        }
    }

    // MARK: reinstall

    func reinstall() async {
        reinstalling = true
        defer { reinstalling = false }
        do {
            try await APIClient.shared.reinstall(tenantId, serverId)
            activity = (try? await APIClient.shared.activity(tenantId, serverId)) ?? activity
        } catch let e as APIError {
            actionError = e.message
        } catch {
            actionError = error.localizedDescription
        }
    }
}
