import SwiftUI

struct ServerDetailScreen: View {
    let server: ServerSummary
    let tenantId: String

    private enum Tab: String, CaseIterable, Identifiable {
        case console = "Console"
        case files = "Files"
        case backups = "Backups"
        case info = "Info"
        var id: String { rawValue }
        var systemImage: String {
            switch self {
            case .console: return "terminal"
            case .files: return "folder"
            case .backups: return "externaldrive"
            case .info: return "info.circle"
            }
        }
    }

    @State private var tab: Tab = .console
    @State private var powerInFlight = false
    @State private var powerError: String?

    var body: some View {
        VStack(spacing: 0) {
            Picker("Section", selection: $tab) {
                ForEach(Tab.allCases) { t in
                    Label(t.rawValue, systemImage: t.systemImage).tag(t)
                }
            }
            .pickerStyle(.segmented)
            .padding(.horizontal)
            .padding(.top, 8)
            .padding(.bottom, 4)

            Group {
                switch tab {
                case .console:
                    ServerConsoleView(tenantId: tenantId, serverId: server.id)
                case .files:
                    ServerFilesView(tenantId: tenantId, serverId: server.id)
                case .backups:
                    ServerBackupsView(tenantId: tenantId, serverId: server.id)
                case .info:
                    ServerInfoView(tenantId: tenantId, serverId: server.id, server: server)
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
        }
        .appBackground()
        .navigationTitle(server.name)
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                Menu {
                    Button {
                        sendPower("start")
                    } label: { Label("Start", systemImage: "play.fill") }
                    Button {
                        sendPower("restart")
                    } label: { Label("Restart", systemImage: "arrow.clockwise") }
                    Button {
                        sendPower("stop")
                    } label: { Label("Stop", systemImage: "stop.fill") }
                    Divider()
                    Button(role: .destructive) {
                        sendPower("kill")
                    } label: { Label("Kill", systemImage: "bolt.fill") }
                } label: {
                    if powerInFlight {
                        ProgressView().controlSize(.small)
                    } else {
                        Image(systemName: "power")
                    }
                }
                .disabled(powerInFlight)
            }
        }
        .alert("Power Action Failed", isPresented: Binding(get: { powerError != nil }, set: { if !$0 { powerError = nil } })) {
            Button("OK", role: .cancel) { powerError = nil }
        } message: {
            Text(powerError ?? "")
        }
    }

    private func sendPower(_ signal: String) {
        guard !powerInFlight else { return }
        powerInFlight = true
        Task {
            defer { powerInFlight = false }
            do {
                try await APIClient.shared.power(tenantId, server.id, signal: signal)
            } catch let error as APIError {
                powerError = error.message
            } catch {
                powerError = error.localizedDescription
            }
        }
    }
}
