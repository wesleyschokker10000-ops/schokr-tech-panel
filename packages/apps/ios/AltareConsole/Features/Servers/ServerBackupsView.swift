import SwiftUI

struct ServerBackupsView: View {
    let tenantId: String
    let serverId: String

    @Environment(\.openURL) private var openURL
    @State private var model: BackupsModel
    @State private var snapshots: SnapshotsModel

    @State private var showCreate = false
    @State private var newBackupName = ""

    init(tenantId: String, serverId: String) {
        self.tenantId = tenantId
        self.serverId = serverId
        _model = State(initialValue: BackupsModel(tenantId: tenantId, serverId: serverId))
        _snapshots = State(initialValue: SnapshotsModel(tenantId: tenantId, serverId: serverId))
    }

    var body: some View {
        ScrollView {
            VStack(spacing: 16) {
                snapshotsCard
                backupsSection
            }
            .padding(16)
        }
        .appBackground()
        .task {
            if model.backups.isEmpty && model.error == nil { await model.load() }
            if snapshots.config == nil && snapshots.error == nil { await snapshots.load() }
        }
        .refreshable {
            await model.load()
            await snapshots.load()
        }
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                Button {
                    newBackupName = ""
                    showCreate = true
                } label: {
                    if model.creating {
                        ProgressView().controlSize(.small)
                    } else {
                        Image(systemName: "plus")
                    }
                }
                .disabled(model.creating)
            }
        }
        .alert("Create Backup", isPresented: $showCreate) {
            TextField("Name (optional)", text: $newBackupName)
            Button("Cancel", role: .cancel) {}
            Button("Create") {
                let name = newBackupName.trimmingCharacters(in: .whitespaces)
                Task { await model.create(name: name.isEmpty ? nil : name) }
            }
        } message: {
            Text("Backups capture the current state of your server files.")
        }
        .alert("Error", isPresented: Binding(get: { actionError != nil }, set: { if !$0 { model.actionError = nil; snapshots.actionError = nil } })) {
            Button("OK", role: .cancel) { model.actionError = nil; snapshots.actionError = nil }
        } message: {
            Text(actionError ?? "")
        }
    }

    private var actionError: String? {
        model.actionError ?? snapshots.actionError
    }

    // MARK: - Snapshots card

    @ViewBuilder
    private var snapshotsCard: some View {
        SectionCard(title: "Snapshots", systemImage: "clock.arrow.2.circlepath") {
            if snapshots.loading && snapshots.config == nil {
                HStack { Spacer(); ProgressView(); Spacer() }
                    .padding(.vertical, 8)
            } else if let error = snapshots.error, snapshots.config == nil {
                VStack(alignment: .leading, spacing: 10) {
                    Text(error)
                        .font(.subheadline)
                        .foregroundStyle(.secondary)
                    SecondaryButton(title: "Retry", systemImage: "arrow.clockwise") {
                        Task { await snapshots.load() }
                    }
                }
            } else {
                let config = snapshots.config ?? SnapshotConfig()
                VStack(alignment: .leading, spacing: 14) {
                    HStack(alignment: .top, spacing: 12) {
                        VStack(alignment: .leading, spacing: 2) {
                            Text("Automatic snapshots")
                                .font(.subheadline)
                            Text("Capture daily backups of your server automatically.")
                                .font(.caption)
                                .foregroundStyle(.secondary)
                        }
                        Spacer()
                        Toggle("", isOn: Binding(
                            get: { config.enabled },
                            set: { snapshots.setEnabled($0) }
                        ))
                        .labelsHidden()
                        .tint(Palette.accent)
                        .disabled(snapshots.updating)
                    }

                    if snapshots.updating {
                        HStack(spacing: 8) {
                            ProgressView().controlSize(.small)
                            Text("Updating…")
                                .font(.caption)
                                .foregroundStyle(.secondary)
                        }
                    }

                    if config.enabled {
                        Divider()
                        if config.times.isEmpty {
                            Text("No snapshot times configured.")
                                .font(.caption)
                                .foregroundStyle(.secondary)
                        } else {
                            VStack(alignment: .leading, spacing: 8) {
                                Text("Daily snapshot times")
                                    .font(.caption.weight(.semibold))
                                    .foregroundStyle(.secondary)
                                ForEach(config.times, id: \.self) { time in
                                    HStack(spacing: 10) {
                                        Image(systemName: "clock")
                                            .foregroundStyle(Palette.accent)
                                            .frame(width: 20)
                                        Text(time)
                                            .font(.body.monospacedDigit())
                                        Spacer()
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    // MARK: - Backups section

    @ViewBuilder
    private var backupsSection: some View {
        if model.loading && model.backups.isEmpty {
            LoadingView()
                .frame(maxWidth: .infinity)
                .padding(.top, 40)
        } else if let error = model.error, model.backups.isEmpty {
            ErrorStateView(title: "Couldn't load backups", message: error, systemImage: "externaldrive.badge.xmark") {
                Task { await model.load() }
            }
        } else if model.backups.isEmpty {
            ContentUnavailableView("No Backups", systemImage: "externaldrive", description: Text("Create a backup to keep a snapshot of your server."))
        } else {
            SectionCard(title: "Backups", systemImage: "externaldrive") {
                VStack(spacing: 0) {
                    ForEach(model.backups) { backup in
                        BackupRow(backup: backup, downloading: model.downloadingId == backup.id) {
                            Task {
                                if let url = await model.downloadURL(backup) {
                                    openURL(url)
                                }
                            }
                        }
                        .swipeActions(edge: .trailing) {
                            Button(role: .destructive) {
                                Task { await model.delete(backup) }
                            } label: { Label("Delete", systemImage: "trash") }
                        }
                        if backup.id != model.backups.last?.id {
                            Divider()
                        }
                    }
                }
            }
        }
    }
}

// MARK: - Row

private struct BackupRow: View {
    let backup: Backup
    let downloading: Bool
    let download: () -> Void

    var body: some View {
        HStack(spacing: 12) {
            Image(systemName: "externaldrive.fill")
                .foregroundStyle(Palette.accent)
                .frame(width: 24)
            VStack(alignment: .leading, spacing: 2) {
                Text(backup.name ?? "Backup").font(.body).lineLimit(1)
                HStack(spacing: 6) {
                    if let status = backup.status {
                        StatusDot(status: status)
                        Text(status.capitalized)
                    }
                    Text("·")
                    Text(Format.bytes(backup.sizeBytes ?? 0))
                    Text("·")
                    Text(Format.relative(backup.createdAt))
                }
                .font(.caption)
                .foregroundStyle(.secondary)
            }
            Spacer()
            Button(action: download) {
                if downloading {
                    ProgressView().controlSize(.small)
                } else {
                    Image(systemName: "arrow.down.circle")
                }
            }
            .buttonStyle(.glass)
            .disabled(downloading || isInProgress)
        }
        .padding(.vertical, 8)
    }

    private var isInProgress: Bool {
        guard let status = backup.status?.lowercased() else { return false }
        return status == "in_progress" || status == "creating" || status == "pending"
    }
}

// MARK: - Backups Model

@MainActor
@Observable
final class BackupsModel {
    let tenantId: String
    let serverId: String

    var backups: [Backup] = []
    var loading = false
    var creating = false
    var downloadingId: String?
    var error: String?
    var actionError: String?

    init(tenantId: String, serverId: String) {
        self.tenantId = tenantId
        self.serverId = serverId
    }

    func load() async {
        loading = true
        defer { loading = false }
        do {
            backups = try await APIClient.shared.backups(tenantId, serverId)
            error = nil
        } catch let e as APIError {
            error = e.message
        } catch {
            self.error = error.localizedDescription
        }
    }

    func create(name: String?) async {
        creating = true
        defer { creating = false }
        do {
            _ = try await APIClient.shared.createBackup(tenantId, serverId, name: name)
            await load()
        } catch let e as APIError {
            actionError = e.message
        } catch {
            actionError = error.localizedDescription
        }
    }

    func delete(_ backup: Backup) async {
        do {
            try await APIClient.shared.deleteBackup(tenantId, serverId, backup.id)
            await load()
        } catch let e as APIError {
            actionError = e.message
        } catch {
            actionError = error.localizedDescription
        }
    }

    func downloadURL(_ backup: Backup) async -> URL? {
        downloadingId = backup.id
        defer { downloadingId = nil }
        do {
            let str = try await APIClient.shared.backupDownloadURL(tenantId, serverId, backup.id)
            guard let url = URL(string: str) else {
                actionError = "Invalid download URL."
                return nil
            }
            return url
        } catch let e as APIError {
            actionError = e.message
            return nil
        } catch {
            actionError = error.localizedDescription
            return nil
        }
    }
}

// MARK: - Snapshots Model

@MainActor
@Observable
final class SnapshotsModel {
    let tenantId: String
    let serverId: String

    var config: SnapshotConfig?
    var loading = false
    var updating = false
    var error: String?
    var actionError: String?

    init(tenantId: String, serverId: String) {
        self.tenantId = tenantId
        self.serverId = serverId
    }

    func load() async {
        loading = true
        defer { loading = false }
        do {
            config = try await APIClient.shared.snapshots(tenantId, serverId)
            error = nil
        } catch let e as APIError {
            error = e.message
        } catch {
            self.error = error.localizedDescription
        }
    }

    func setEnabled(_ enabled: Bool) {
        guard !updating else { return }
        Task { await apply(enabled: enabled) }
    }

    private func apply(enabled: Bool) async {
        updating = true
        defer { updating = false }
        do {
            if enabled {
                config = try await APIClient.shared.enableSnapshots(tenantId, serverId)
            } else {
                config = try await APIClient.shared.disableSnapshots(tenantId, serverId)
            }
            error = nil
        } catch let e as APIError {
            actionError = e.message
        } catch {
            actionError = error.localizedDescription
        }
    }
}
