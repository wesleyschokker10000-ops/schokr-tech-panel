import SwiftUI
import Observation

// MARK: - View model

@MainActor
@Observable
final class WalletModel {
    var wallet: Wallet?
    var transactions: [WalletTransaction] = []
    var pockets: [WalletPocket] = []

    var isLoading = false
    var loaded = false
    var error: APIError?

    func load(_ tenantId: String) async {
        guard !tenantId.isEmpty else { return }
        isLoading = true
        error = nil
        defer { isLoading = false; loaded = true }
        do {
            async let w = APIClient.shared.wallet(tenantId)
            async let tx = APIClient.shared.transactions(tenantId)
            async let pk = APIClient.shared.pockets(tenantId)
            let (walletValue, txValue, pocketsValue) = try await (w, tx, pk)
            wallet = walletValue
            transactions = txValue
            pockets = pocketsValue
        } catch let apiError as APIError {
            error = apiError
        } catch {
            self.error = APIError(status: -1, message: error.localizedDescription)
        }
    }

    func reset() {
        wallet = nil
        transactions = []
        pockets = []
        loaded = false
        error = nil
    }
}

// MARK: - Screen

struct WalletScreen: View {
    @Environment(AppModel.self) private var app
    @State private var model = WalletModel()
    @State private var showTransfer = false

    private var tenantId: String { app.activeTenantId ?? "" }

    var body: some View {
        Group {
            if let error = model.error {
                if error.status == 403 {
                    ErrorStateView(
                        title: "Economy Locked",
                        message: error.message,
                        systemImage: "lock.fill"
                    )
                } else {
                    ErrorStateView(
                        title: "Couldn't load wallet",
                        message: error.message,
                        systemImage: "exclamationmark.triangle",
                        retry: { Task { await model.load(tenantId) } }
                    )
                }
            } else if !model.loaded && model.isLoading {
                LoadingView()
            } else {
                content
            }
        }
        .appBackground()
        .navigationBarTitleDisplayMode(.inline)
        .toolbar { ToolbarItem(placement: .principal) { TenantSwitcherMenu() } }
        .task(id: tenantId) {
            if !model.loaded { await model.load(tenantId) }
        }
        .refreshable { await model.load(tenantId) }
        .onChange(of: app.activeTenantId) { _, _ in
            model.reset()
            Task { await model.load(tenantId) }
        }
        .sheet(isPresented: $showTransfer) {
            TransferSheet(tenantId: tenantId) {
                await model.load(tenantId)
            }
        }
    }

    private var content: some View {
        ScrollView {
            VStack(spacing: 16) {
                balanceHero
                if !model.pockets.isEmpty { pocketsSection }
                transactionsSection
            }
            .padding(16)
        }
    }

    // MARK: Balance hero

    private var balanceHero: some View {
        GlassCard {
            VStack(alignment: .leading, spacing: 14) {
                VStack(alignment: .leading, spacing: 4) {
                    Text("Balance")
                        .font(.caption)
                        .foregroundStyle(.secondary)
                    HStack(alignment: .firstTextBaseline, spacing: 8) {
                        Text(Format.credits(model.wallet?.balanceCents ?? 0))
                            .font(.system(size: 40, weight: .bold, design: .rounded))
                            .lineLimit(1)
                            .minimumScaleFactor(0.5)
                        Text("credits")
                            .font(.title3.weight(.medium))
                            .foregroundStyle(.secondary)
                    }
                    if let handle = model.wallet?.handle, !handle.isEmpty {
                        Label(handle, systemImage: "at")
                            .font(.subheadline)
                            .foregroundStyle(Palette.accent)
                    }
                }
                PrimaryButton(title: "Transfer", systemImage: "arrow.left.arrow.right") {
                    showTransfer = true
                }
            }
        }
    }

    // MARK: Pockets

    private var pocketsSection: some View {
        SectionCard(title: "Pockets", systemImage: "tray.full") {
            VStack(spacing: 0) {
                ForEach(model.pockets) { pocket in
                    PocketRow(pocket: pocket)
                    if pocket.id != model.pockets.last?.id {
                        Divider().opacity(0.4)
                    }
                }
            }
        }
    }

    // MARK: Transactions

    private var transactionsSection: some View {
        SectionCard(title: "Transactions", systemImage: "list.bullet.rectangle") {
            if model.transactions.isEmpty {
                ContentUnavailableView(
                    "No transactions yet",
                    systemImage: "tray",
                    description: Text("Activity in this wallet will appear here.")
                )
                .frame(maxWidth: .infinity)
            } else {
                VStack(spacing: 0) {
                    ForEach(model.transactions) { tx in
                        TransactionRow(tx: tx)
                        if tx.id != model.transactions.last?.id {
                            Divider().opacity(0.4)
                        }
                    }
                }
            }
        }
    }
}

// MARK: - Pocket row

private struct PocketRow: View {
    let pocket: WalletPocket

    private var tint: Color {
        guard let hex = pocket.color, let c = Color(hexString: hex) else { return Palette.accent }
        return c
    }

    private var symbol: String {
        if let icon = pocket.icon, !icon.isEmpty { return icon }
        return "tray"
    }

    var body: some View {
        HStack(spacing: 12) {
            Image(systemName: symbol)
                .font(.body)
                .foregroundStyle(tint)
                .frame(width: 32, height: 32)
                .background(tint.opacity(0.18), in: .rect(cornerRadius: 9))
            VStack(alignment: .leading, spacing: 2) {
                Text(pocket.name)
                    .font(.subheadline.weight(.medium))
                    .lineLimit(1)
                if let type = pocket.type, !type.isEmpty {
                    Text(type.capitalized)
                        .font(.caption)
                        .foregroundStyle(.secondary)
                }
            }
            Spacer(minLength: 8)
            Text(Format.credits(pocket.balanceCents))
                .font(.callout.weight(.semibold).monospacedDigit())
                .lineLimit(1)
        }
        .padding(.vertical, 10)
    }
}

// MARK: - Transaction row

private struct TransactionRow: View {
    let tx: WalletTransaction

    private var primaryText: String {
        if let desc = tx.description, !desc.isEmpty { return desc }
        if let type = tx.type, !type.isEmpty {
            return type.replacingOccurrences(of: "_", with: " ").capitalized
        }
        return "Transaction"
    }

    private var isCredit: Bool { tx.amountCents >= 0 }

    private var amountString: String {
        let sign = isCredit ? "+" : "-"
        return "\(sign)\(Format.credits(abs(tx.amountCents)))"
    }

    var body: some View {
        HStack(spacing: 12) {
            VStack(alignment: .leading, spacing: 2) {
                Text(primaryText)
                    .font(.subheadline.weight(.medium))
                    .lineLimit(2)
                Text(Format.relative(tx.createdAt))
                    .font(.caption)
                    .foregroundStyle(.secondary)
            }
            Spacer(minLength: 8)
            Text(amountString)
                .font(.callout.weight(.semibold).monospacedDigit())
                .foregroundStyle(isCredit ? Palette.running : Palette.danger)
                .lineLimit(1)
        }
        .padding(.vertical, 10)
    }
}

// MARK: - Transfer sheet

private struct TransferSheet: View {
    let tenantId: String
    let onSuccess: () async -> Void

    @Environment(\.dismiss) private var dismiss
    @State private var recipient = ""
    @State private var amountText = ""
    @State private var isSubmitting = false
    @State private var errorMessage: String?

    private var amountCents: Int? {
        let normalized = amountText.replacingOccurrences(of: ",", with: ".")
        guard let credits = Double(normalized), credits > 0 else { return nil }
        return Int((credits * 100).rounded())
    }

    private var canSubmit: Bool {
        !recipient.trimmingCharacters(in: .whitespaces).isEmpty && amountCents != nil
    }

    var body: some View {
        NavigationStack {
            Form {
                Section("Recipient") {
                    TextField("Handle (e.g. @someone)", text: $recipient)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                }
                Section("Amount") {
                    HStack {
                        TextField("0.00", text: $amountText)
                            .keyboardType(.decimalPad)
                        Text("credits").foregroundStyle(.secondary)
                    }
                }
                if let errorMessage {
                    Section {
                        Label(errorMessage, systemImage: "exclamationmark.triangle")
                            .font(.subheadline)
                            .foregroundStyle(Palette.danger)
                    }
                }
                Section {
                    PrimaryButton(
                        title: "Send Transfer",
                        systemImage: "paperplane.fill",
                        isLoading: isSubmitting,
                        enabled: canSubmit
                    ) {
                        submit()
                    }
                    .listRowBackground(Color.clear)
                }
            }
            .scrollContentBackground(.hidden)
            .appBackground()
            .navigationTitle("Transfer Credits")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel") { dismiss() }
                }
            }
        }
    }

    private func submit() {
        guard let amountCents else {
            errorMessage = "Enter a valid amount greater than zero."
            return
        }
        let to = recipient.trimmingCharacters(in: .whitespaces)
        guard !to.isEmpty else {
            errorMessage = "Enter a recipient handle."
            return
        }
        isSubmitting = true
        errorMessage = nil
        Task {
            defer { isSubmitting = false }
            do {
                try await APIClient.shared.transfer(tenantId, to: to, amountCents: amountCents)
                await onSuccess()
                dismiss()
            } catch let apiError as APIError {
                errorMessage = apiError.message
            } catch {
                errorMessage = error.localizedDescription
            }
        }
    }
}

// MARK: - Local helper: hex color parsing for pocket tints

private extension Color {
    init?(hexString: String) {
        var s = hexString.trimmingCharacters(in: .whitespacesAndNewlines)
        if s.hasPrefix("#") { s.removeFirst() }
        guard s.count == 6 || s.count == 8, let value = UInt64(s, radix: 16) else { return nil }
        let r, g, b, a: Double
        if s.count == 8 {
            r = Double((value >> 24) & 0xFF) / 255
            g = Double((value >> 16) & 0xFF) / 255
            b = Double((value >> 8) & 0xFF) / 255
            a = Double(value & 0xFF) / 255
        } else {
            r = Double((value >> 16) & 0xFF) / 255
            g = Double((value >> 8) & 0xFF) / 255
            b = Double(value & 0xFF) / 255
            a = 1
        }
        self.init(.sRGB, red: r, green: g, blue: b, opacity: a)
    }
}
