import SwiftUI

// MARK: - View model

@MainActor
@Observable
final class SessionsViewModel {
    enum LoadState {
        case loading
        case loaded([SessionEntry])
        case failed(String)
    }

    var state: LoadState = .loading
    var revokingIds: Set<String> = []
    var actionError: String?

    func load() async {
        if case .loaded = state {} else { state = .loading }
        do {
            let sessions = try await APIClient.shared.sessions()
            state = .loaded(sessions)
        } catch let error as APIError {
            state = .failed(error.message)
        } catch {
            state = .failed("Couldn't load sessions.")
        }
    }

    func revoke(_ id: String) async {
        revokingIds.insert(id)
        actionError = nil
        defer { revokingIds.remove(id) }
        do {
            try await APIClient.shared.revokeSession(id)
            await load()
        } catch let error as APIError {
            actionError = error.message
        } catch {
            actionError = "Couldn't revoke that session."
        }
    }
}

// MARK: - Screen

struct SessionsScreen: View {
    @State private var model = SessionsViewModel()

    var body: some View {
        Group {
            switch model.state {
            case .loading:
                LoadingView()
            case let .failed(message):
                ErrorStateView(
                    title: "Couldn't load sessions",
                    message: message,
                    systemImage: "exclamationmark.triangle"
                ) {
                    Task { await model.load() }
                }
            case let .loaded(sessions):
                if sessions.isEmpty {
                    ContentUnavailableView(
                        "No active sessions",
                        systemImage: "laptopcomputer.slash",
                        description: Text("You're not signed in anywhere else.")
                    )
                } else {
                    sessionList(sessions)
                }
            }
        }
        .appBackground()
        .navigationTitle("Sessions")
        .navigationBarTitleDisplayMode(.inline)
        .task { await model.load() }
        .alert(
            "Couldn't revoke session",
            isPresented: Binding(
                get: { model.actionError != nil },
                set: { if !$0 { model.actionError = nil } }
            )
        ) {
            Button("OK", role: .cancel) {}
        } message: {
            Text(model.actionError ?? "")
        }
    }

    private func sessionList(_ sessions: [SessionEntry]) -> some View {
        List {
            ForEach(sessions) { session in
                SessionRow(session: session, isRevoking: model.revokingIds.contains(session.id))
                    .listRowBackground(Color.clear)
                    .swipeActions(edge: .trailing, allowsFullSwipe: !(session.isCurrent ?? false)) {
                        if session.isCurrent != true {
                            Button(role: .destructive) {
                                Task { await model.revoke(session.id) }
                            } label: {
                                Label("Revoke", systemImage: "trash")
                            }
                        }
                    }
            }
        }
        .listStyle(.plain)
        .scrollContentBackground(.hidden)
        .refreshable { await model.load() }
    }
}

// MARK: - Row

private struct SessionRow: View {
    let session: SessionEntry
    let isRevoking: Bool

    var body: some View {
        HStack(spacing: 12) {
            Image(systemName: isCurrent ? "checkmark.circle.fill" : "globe")
                .font(.title3)
                .foregroundStyle(isCurrent ? Palette.running : Palette.accent)
                .frame(width: 28)
            VStack(alignment: .leading, spacing: 4) {
                HStack(spacing: 8) {
                    Text(session.ip ?? "Unknown IP")
                        .font(.subheadline.weight(.semibold))
                        .lineLimit(1)
                    if isCurrent {
                        Text("This device")
                            .font(.caption2.weight(.semibold))
                            .padding(.horizontal, 8)
                            .padding(.vertical, 2)
                            .foregroundStyle(Palette.running)
                            .background(Palette.running.opacity(0.18), in: Capsule())
                    }
                }
                if let agent = session.userAgent, !agent.isEmpty {
                    Text(agent)
                        .font(.caption)
                        .foregroundStyle(.secondary)
                        .lineLimit(2)
                }
                Text(Format.relative(session.createdAt))
                    .font(.caption2)
                    .foregroundStyle(.secondary)
            }
            Spacer(minLength: 0)
            if isRevoking {
                ProgressView().controlSize(.small)
            }
        }
        .padding(.vertical, 4)
    }

    private var isCurrent: Bool { session.isCurrent ?? false }
}
