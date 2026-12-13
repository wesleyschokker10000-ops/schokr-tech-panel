import SwiftUI

struct ServerConsoleView: View {
    let tenantId: String
    let serverId: String

    @State private var stream: ConsoleStream
    @State private var command = ""
    @State private var sending = false
    @State private var sendError: String?
    @FocusState private var commandFocused: Bool

    init(tenantId: String, serverId: String) {
        self.tenantId = tenantId
        self.serverId = serverId
        _stream = State(initialValue: ConsoleStream(tenantId: tenantId, serverId: serverId))
    }

    var body: some View {
        VStack(spacing: 12) {
            statsHeader
            logView
            commandBar
        }
        .padding()
        .task { stream.start() }
        .onDisappear { stream.stop() }
        .alert("Command Failed", isPresented: Binding(get: { sendError != nil }, set: { if !$0 { sendError = nil } })) {
            Button("OK", role: .cancel) { sendError = nil }
        } message: {
            Text(sendError ?? "")
        }
    }

    // MARK: - Header

    private var statsHeader: some View {
        VStack(spacing: 10) {
            HStack(spacing: 8) {
                StatusDot(status: stream.status)
                Text(stream.status.capitalized)
                    .font(.subheadline.weight(.semibold))
                Spacer()
                HStack(spacing: 4) {
                    Circle()
                        .fill(stream.connected ? Palette.running : Palette.offline)
                        .frame(width: 7, height: 7)
                    Text(stream.connected ? "Live" : "Reconnecting…")
                        .font(.caption)
                        .foregroundStyle(.secondary)
                }
            }
            HStack(spacing: 10) {
                StatTile(label: "CPU", value: String(format: "%.0f%%", stream.cpuPercent), accent: Palette.accent)
                StatTile(
                    label: "Memory",
                    value: memoryText,
                    accent: nil
                )
            }
        }
        .padding(14)
        .glassEffect(.regular, in: .rect(cornerRadius: 20))
    }

    private var memoryText: String {
        if stream.memoryTotalBytes > 0 {
            return "\(Format.bytes(stream.memoryUsedBytes)) / \(Format.bytes(stream.memoryTotalBytes))"
        }
        return Format.bytes(stream.memoryUsedBytes)
    }

    // MARK: - Log

    private var logView: some View {
        ScrollViewReader { proxy in
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 1) {
                    if stream.lines.isEmpty {
                        Text("Waiting for console output…")
                            .font(.system(.footnote, design: .monospaced))
                            .foregroundStyle(.secondary)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .padding(.vertical, 4)
                    } else {
                        ForEach(Array(stream.lines.enumerated()), id: \.offset) { idx, line in
                            Text(line.isEmpty ? " " : line)
                                .font(.system(.footnote, design: .monospaced))
                                .foregroundStyle(.primary)
                                .textSelection(.enabled)
                                .frame(maxWidth: .infinity, alignment: .leading)
                                .id(idx)
                        }
                    }
                }
                .padding(12)
                .frame(maxWidth: .infinity, alignment: .leading)
            }
            .glassEffect(.regular, in: .rect(cornerRadius: 18))
            .onChange(of: stream.lines.count) { _, count in
                guard count > 0 else { return }
                withAnimation(.easeOut(duration: 0.15)) {
                    proxy.scrollTo(count - 1, anchor: .bottom)
                }
            }
        }
    }

    // MARK: - Command bar

    private var commandBar: some View {
        HStack(spacing: 10) {
            HStack(spacing: 6) {
                Image(systemName: "chevron.right")
                    .font(.caption.weight(.bold))
                    .foregroundStyle(.secondary)
                TextField("Send command…", text: $command)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                    .submitLabel(.send)
                    .focused($commandFocused)
                    .onSubmit(send)
            }
            .padding(.horizontal, 12)
            .padding(.vertical, 10)
            .glassEffect(.regular, in: .capsule)

            Button(action: send) {
                if sending {
                    ProgressView().controlSize(.small)
                } else {
                    Image(systemName: "paperplane.fill")
                }
            }
            .buttonStyle(.glassProminent)
            .tint(Palette.accent)
            .disabled(sending || command.trimmingCharacters(in: .whitespaces).isEmpty)
        }
    }

    private func send() {
        let cmd = command.trimmingCharacters(in: .whitespaces)
        guard !cmd.isEmpty, !sending else { return }
        sending = true
        command = ""
        Task {
            defer { sending = false }
            do {
                try await APIClient.shared.sendCommand(tenantId, serverId, command: cmd)
            } catch let error as APIError {
                sendError = error.message
                command = cmd
            } catch {
                sendError = error.localizedDescription
                command = cmd
            }
        }
    }
}
