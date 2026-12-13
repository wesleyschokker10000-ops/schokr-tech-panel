import SwiftUI

// MARK: - View model

@MainActor
@Observable
final class ServersViewModel {
    enum LoadState: Equatable {
        case idle
        case loading
        case loaded
        case failed(String)
    }

    var state: LoadState = .idle
    var resources: TenantResources?
    var servers: [ServerSummary] = []
    var actionError: String?

    private var lastTenantId: String?

    /// Load resources + server list for the given tenant.
    /// `showLoading` drives the full-screen LoadingView (first load / tenant change only).
    func load(tenantId: String, showLoading: Bool) async {
        guard !tenantId.isEmpty else {
            resources = nil
            servers = []
            state = .failed("No team selected.")
            return
        }

        if showLoading { state = .loading }
        lastTenantId = tenantId

        do {
            async let res = APIClient.shared.resources(tenantId)
            async let list = APIClient.shared.servers(tenantId)
            let (loadedResources, loadedServers) = try await (res, list)

            // Guard against an out-of-order response after a tenant switch.
            guard tenantId == lastTenantId else { return }

            resources = loadedResources
            servers = loadedServers
            state = .loaded
        } catch let error as APIError {
            guard tenantId == lastTenantId else { return }
            state = .failed(error.message)
        } catch {
            guard tenantId == lastTenantId else { return }
            state = .failed("Something went wrong. Please try again.")
        }
    }

    func delete(_ server: ServerSummary, tenantId: String) async {
        do {
            try await APIClient.shared.deleteServer(tenantId, server.id)
            servers.removeAll { $0.id == server.id }
        } catch let error as APIError {
            actionError = error.message
        } catch {
            actionError = "Couldn't delete the server."
        }
    }
}

// MARK: - Screen

struct ServersScreen: View {
    @Environment(AppModel.self) private var app
    @State private var model = ServersViewModel()
    @State private var showCreate = false
    @State private var pendingDelete: ServerSummary?

    private var tenantId: String { app.activeTenantId ?? "" }

    var body: some View {
        content
            .appBackground()
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .principal) { TenantSwitcherMenu() }
                ToolbarItem(placement: .topBarTrailing) {
                    Button { showCreate = true } label: { Image(systemName: "plus") }
                        .accessibilityLabel("New server")
                }
            }
            .task(id: app.activeTenantId) {
                await model.load(tenantId: tenantId, showLoading: true)
            }
            .sheet(isPresented: $showCreate) {
                CreateServerScreen(tenantId: tenantId) {
                    Task { await model.load(tenantId: tenantId, showLoading: false) }
                }
            }
            .confirmationDialog(
                "Delete \(pendingDelete?.name ?? "server")?",
                isPresented: Binding(get: { pendingDelete != nil }, set: { if !$0 { pendingDelete = nil } }),
                presenting: pendingDelete
            ) { server in
                Button("Delete", role: .destructive) {
                    Task { await model.delete(server, tenantId: tenantId) }
                    pendingDelete = nil
                }
                Button("Cancel", role: .cancel) { pendingDelete = nil }
            } message: { _ in
                Text("This permanently deletes the server and all its data.")
            }
            .alert("Delete failed", isPresented: Binding(get: { model.actionError != nil }, set: { if !$0 { model.actionError = nil } })) {
                Button("OK") { model.actionError = nil }
            } message: { Text(model.actionError ?? "") }
    }

    @ViewBuilder
    private var content: some View {
        switch model.state {
        case .idle, .loading:
            LoadingView()
        case let .failed(message):
            ErrorStateView(
                title: "Couldn't load servers",
                message: message,
                systemImage: "server.rack",
                retry: { Task { await model.load(tenantId: tenantId, showLoading: true) } }
            )
        case .loaded:
            loadedBody
        }
    }

    private var loadedBody: some View {
        ScrollView {
            VStack(spacing: 16) {
                if let res = model.resources {
                    resourcesCard(res)
                }
                serverList
            }
            .padding()
        }
        .refreshable {
            await model.load(tenantId: tenantId, showLoading: false)
        }
    }

    // MARK: Resources

    private func resourcesCard(_ res: TenantResources) -> some View {
        SectionCard(title: "Resources", systemImage: "gauge.with.dots.needle.67percent") {
            VStack(spacing: 16) {
                ResourceBar(
                    systemImage: "memorychip",
                    label: "Memory",
                    used: res.used.memoryMb,
                    total: res.totalMemoryMb,
                    render: Format.megabytes
                )
                ResourceBar(
                    systemImage: "internaldrive",
                    label: "Disk",
                    used: res.used.diskMb,
                    total: res.totalDiskMb,
                    render: Format.megabytes
                )
                ResourceBar(
                    systemImage: "cpu",
                    label: "CPU",
                    used: res.used.cpuPercent,
                    total: res.totalCpuPercent,
                    render: { "\($0)%" }
                )
                ResourceBar(
                    systemImage: "square.stack.3d.up",
                    label: "Servers",
                    used: res.used.servers,
                    total: res.totalSlots
                )
            }
        }
    }

    // MARK: Server list

    @ViewBuilder
    private var serverList: some View {
        if model.servers.isEmpty {
            ContentUnavailableView {
                Label("No servers yet", systemImage: "server.rack")
            } description: {
                Text("Servers you create in this team will appear here.")
            }
            .padding(.top, 24)
        } else {
            VStack(spacing: 12) {
                ForEach(model.servers) { server in
                    NavigationLink {
                        ServerDetailScreen(server: server, tenantId: tenantId)
                    } label: {
                        ServerRow(server: server)
                    }
                    .buttonStyle(.plain)
                    .contextMenu {
                        Button(role: .destructive) { pendingDelete = server } label: {
                            Label("Delete server", systemImage: "trash")
                        }
                    }
                }
            }
        }
    }
}

// MARK: - Row

private struct ServerRow: View {
    let server: ServerSummary

    private var specLine: String {
        "\(Format.megabytes(server.memoryMb)) RAM · \(Format.megabytes(server.diskMb)) disk · \(server.cpuPercent)% CPU"
    }

    var body: some View {
        GlassCard {
            HStack(spacing: 12) {
                VStack(alignment: .leading, spacing: 4) {
                    Text(server.name)
                        .font(.headline)
                        .foregroundStyle(.primary)
                        .lineLimit(1)
                    Text(specLine)
                        .font(.caption)
                        .foregroundStyle(.secondary)
                        .lineLimit(1)
                        .minimumScaleFactor(0.7)
                }
                Spacer(minLength: 8)
                Image(systemName: "chevron.right")
                    .font(.subheadline.weight(.semibold))
                    .foregroundStyle(.tertiary)
            }
        }
    }
}
