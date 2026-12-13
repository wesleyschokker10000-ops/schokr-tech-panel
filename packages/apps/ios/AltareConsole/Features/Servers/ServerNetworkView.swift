import SwiftUI

struct ServerNetworkView: View {
    let tenantId: String
    let serverId: String

    @State private var model: NetworkModel
    @State private var pendingDelete: Allocation?

    init(tenantId: String, serverId: String) {
        self.tenantId = tenantId
        self.serverId = serverId
        _model = State(initialValue: NetworkModel(tenantId: tenantId, serverId: serverId))
    }

    var body: some View {
        Group {
            if model.loading && model.allocations.isEmpty {
                LoadingView()
            } else if let error = model.error, model.allocations.isEmpty {
                ErrorStateView(title: "Couldn't load allocations", message: error, systemImage: "network.slash") {
                    Task { await model.load() }
                }
            } else if model.allocations.isEmpty {
                ContentUnavailableView(
                    "No Allocations",
                    systemImage: "network",
                    description: Text("Add an allocation to give your server another address to listen on.")
                )
            } else {
                List {
                    ForEach(model.allocations) { allocation in
                        AllocationRow(allocation: allocation, busy: model.busyId == allocation.id)
                            .contextMenu {
                                rowActions(for: allocation)
                            }
                            .swipeActions(edge: .trailing) {
                                if !(allocation.isPrimary ?? false) {
                                    Button(role: .destructive) {
                                        pendingDelete = allocation
                                    } label: { Label("Delete", systemImage: "trash") }

                                    Button {
                                        Task { await model.makePrimary(allocation) }
                                    } label: { Label("Make Primary", systemImage: "star") }
                                    .tint(.primary)
                                }
                            }
                    }
                }
                .listStyle(.plain)
                .scrollContentBackground(.hidden)
            }
        }
        .appBackground()
        .navigationTitle("Network")
        .navigationBarTitleDisplayMode(.inline)
        .task { if model.allocations.isEmpty && model.error == nil { await model.load() } }
        .refreshable { await model.load() }
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                Button {
                    Task { await model.create() }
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
        .confirmationDialog(
            "Delete Allocation",
            isPresented: Binding(get: { pendingDelete != nil }, set: { if !$0 { pendingDelete = nil } }),
            titleVisibility: .visible,
            presenting: pendingDelete
        ) { allocation in
            Button("Delete", role: .destructive) {
                Task { await model.delete(allocation) }
            }
            Button("Cancel", role: .cancel) {}
        } message: { allocation in
            Text("Remove \(allocation.displayAddress ?? addressText(allocation))? This frees the address for other servers.")
        }
        .alert(
            "Error",
            isPresented: Binding(get: { model.actionError != nil }, set: { if !$0 { model.actionError = nil } })
        ) {
            Button("OK", role: .cancel) { model.actionError = nil }
        } message: {
            Text(model.actionError ?? "")
        }
    }

    @ViewBuilder
    private func rowActions(for allocation: Allocation) -> some View {
        if !(allocation.isPrimary ?? false) {
            Button {
                Task { await model.makePrimary(allocation) }
            } label: { Label("Make Primary", systemImage: "star") }

            Button(role: .destructive) {
                pendingDelete = allocation
            } label: { Label("Delete", systemImage: "trash") }
        }
    }

    private func addressText(_ allocation: Allocation) -> String {
        Self.address(for: allocation)
    }

    static func address(for allocation: Allocation) -> String {
        if let display = allocation.displayAddress, !display.isEmpty { return display }
        let host = allocation.displayHost ?? allocation.ipAlias ?? allocation.ip ?? "—"
        if let port = allocation.port { return "\(host):\(port)" }
        return host
    }
}

// MARK: - Row

private struct AllocationRow: View {
    let allocation: Allocation
    let busy: Bool

    private var isPrimary: Bool { allocation.isPrimary ?? false }

    var body: some View {
        HStack(spacing: 12) {
            Image(systemName: "network")
                .foregroundStyle(Palette.accent)
                .frame(width: 24)
            VStack(alignment: .leading, spacing: 3) {
                Text(ServerNetworkView.address(for: allocation))
                    .font(.body.monospacedDigit())
                    .lineLimit(1)
                if let notes = allocation.notes?.trimmingCharacters(in: .whitespacesAndNewlines), !notes.isEmpty {
                    Text(notes)
                        .font(.caption)
                        .foregroundStyle(.secondary)
                        .lineLimit(2)
                }
            }
            Spacer()
            if busy {
                ProgressView().controlSize(.small)
            } else if isPrimary {
                PrimaryBadge()
            }
        }
        .padding(.vertical, 4)
    }
}

private struct PrimaryBadge: View {
    var body: some View {
        HStack(spacing: 5) {
            StatusDot(status: "running")
            Text("Primary")
                .font(.caption.weight(.semibold))
                .foregroundStyle(.primary)
        }
        .padding(.vertical, 4)
        .padding(.horizontal, 9)
        .background(Color(.secondarySystemBackground), in: Capsule())
        .overlay(Capsule().strokeBorder(Color.primary.opacity(0.12), lineWidth: 1))
    }
}

// MARK: - Model

@MainActor
@Observable
final class NetworkModel {
    let tenantId: String
    let serverId: String

    var allocations: [Allocation] = []
    var loading = false
    var creating = false
    var busyId: Int?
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
            allocations = try await APIClient.shared.allocations(tenantId, serverId)
            error = nil
        } catch let e as APIError {
            error = e.message
        } catch {
            self.error = error.localizedDescription
        }
    }

    func create() async {
        creating = true
        defer { creating = false }
        do {
            allocations = try await APIClient.shared.createAllocation(tenantId, serverId)
            error = nil
        } catch let e as APIError {
            actionError = e.message
        } catch {
            actionError = error.localizedDescription
        }
    }

    func makePrimary(_ allocation: Allocation) async {
        busyId = allocation.id
        defer { busyId = nil }
        do {
            allocations = try await APIClient.shared.setPrimaryAllocation(tenantId, serverId, allocation.id)
            error = nil
        } catch let e as APIError {
            actionError = e.message
        } catch {
            actionError = error.localizedDescription
        }
    }

    func delete(_ allocation: Allocation) async {
        busyId = allocation.id
        defer { busyId = nil }
        do {
            allocations = try await APIClient.shared.deleteAllocation(tenantId, serverId, allocation.id)
            error = nil
        } catch let e as APIError {
            actionError = e.message
        } catch {
            actionError = error.localizedDescription
        }
    }
}
