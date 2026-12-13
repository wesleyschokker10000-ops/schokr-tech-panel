import SwiftUI
import Observation

// MARK: - View model

@MainActor
@Observable
final class BillingModel {
    var wallet: Wallet?
    var purchases: [Purchase] = []

    var isLoading = false
    var loaded = false
    var error: APIError?

    /// Whole-dollar top-up amount the user is entering.
    var dollars = 25

    /// State for the checkout → confirm flow.
    var isStartingCheckout = false
    var isConfirming = false
    var pendingSessionId: String?
    var actionError: String?
    var confirmMessage: String?

    static let minDollars = 5
    static let maxDollars = 2000

    var amountUsdCents: Int { dollars * 100 }

    var clampedDollars: Int {
        min(max(dollars, Self.minDollars), Self.maxDollars)
    }

    var isAmountValid: Bool {
        dollars >= Self.minDollars && dollars <= Self.maxDollars
    }

    func load(_ tenantId: String) async {
        guard !tenantId.isEmpty else { return }
        isLoading = true
        error = nil
        defer { isLoading = false; loaded = true }
        do {
            async let w = APIClient.shared.wallet(tenantId)
            async let p = APIClient.shared.purchases(tenantId)
            let (walletValue, purchasesValue) = try await (w, p)
            wallet = walletValue
            purchases = purchasesValue
        } catch let apiError as APIError {
            error = apiError
        } catch {
            self.error = APIError(status: -1, message: error.localizedDescription)
        }
    }

    /// Starts a Stripe checkout session and returns the URL to open in the browser.
    func startCheckout(_ tenantId: String) async -> URL? {
        guard !tenantId.isEmpty, isAmountValid, !isStartingCheckout else { return nil }
        isStartingCheckout = true
        actionError = nil
        confirmMessage = nil
        defer { isStartingCheckout = false }
        do {
            let result = try await APIClient.shared.checkout(tenantId, amountUsdCents: amountUsdCents)
            pendingSessionId = result.sessionId
            guard let url = URL(string: result.url) else {
                actionError = "The payment provider returned an invalid checkout link."
                return nil
            }
            return url
        } catch let apiError as APIError {
            actionError = apiError.message
            return nil
        } catch {
            actionError = error.localizedDescription
            return nil
        }
    }

    func confirm(_ tenantId: String) async {
        guard !tenantId.isEmpty, let sessionId = pendingSessionId, !isConfirming else { return }
        isConfirming = true
        actionError = nil
        confirmMessage = nil
        defer { isConfirming = false }
        do {
            let result = try await APIClient.shared.confirmBilling(tenantId, sessionId: sessionId)
            if result.ok {
                confirmMessage = "Payment confirmed. New balance: \(Format.credits(result.balanceCents)) credits."
                pendingSessionId = nil
                await load(tenantId)
            } else {
                actionError = "Payment hasn't completed yet. Finish checkout in your browser, then try again."
            }
        } catch let apiError as APIError {
            actionError = apiError.message
        } catch {
            actionError = error.localizedDescription
        }
    }

    func reset() {
        wallet = nil
        purchases = []
        loaded = false
        error = nil
        pendingSessionId = nil
        actionError = nil
        confirmMessage = nil
        isStartingCheckout = false
        isConfirming = false
    }
}

// MARK: - Screen

struct BillingView: View {
    @Environment(AppModel.self) private var app
    @Environment(\.openURL) private var openURL
    @State private var model = BillingModel()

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
                        title: "Couldn't load billing",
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
        .navigationTitle("Billing")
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
    }

    private var content: some View {
        ScrollView {
            VStack(spacing: 16) {
                balanceHero
                topUpSection
                purchasesSection
            }
            .padding(16)
        }
    }

    // MARK: Balance hero

    private var balanceHero: some View {
        GlassCard {
            VStack(alignment: .leading, spacing: 4) {
                Text("Current balance")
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
            }
        }
    }

    // MARK: Top-up

    private var topUpSection: some View {
        SectionCard(title: "Add credits", systemImage: "creditcard") {
            VStack(alignment: .leading, spacing: 14) {
                Text("Top up your wallet with a card. Payment opens securely in your browser via Stripe; return here and confirm once you're done.")
                    .font(.subheadline)
                    .foregroundStyle(.secondary)

                amountEntry

                if let actionError = model.actionError {
                    Label(actionError, systemImage: "exclamationmark.triangle")
                        .font(.subheadline)
                        .foregroundStyle(Palette.danger)
                }

                if let confirmMessage = model.confirmMessage {
                    Label(confirmMessage, systemImage: "checkmark.seal.fill")
                        .font(.subheadline)
                        .foregroundStyle(Palette.running)
                }

                PrimaryButton(
                    title: "Continue to payment",
                    systemImage: "arrow.up.forward.app",
                    isLoading: model.isStartingCheckout,
                    enabled: model.isAmountValid && !model.isConfirming
                ) {
                    Task {
                        if let url = await model.startCheckout(tenantId) {
                            openURL(url)
                        }
                    }
                }

                if model.pendingSessionId != nil {
                    SecondaryButton(
                        title: model.isConfirming ? "Confirming…" : "I've completed payment — Confirm",
                        systemImage: "checkmark.circle"
                    ) {
                        Task { await model.confirm(tenantId) }
                    }
                }
            }
        }
    }

    private var amountEntry: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(spacing: 12) {
                HStack(spacing: 4) {
                    Text("$")
                        .font(.title3.weight(.semibold))
                        .foregroundStyle(.secondary)
                    TextField("Amount", value: dollarsBinding, format: .number)
                        .keyboardType(.numberPad)
                        .multilineTextAlignment(.leading)
                }
                .altareField()

                Stepper(
                    "Amount in dollars",
                    value: dollarsBinding,
                    in: BillingModel.minDollars...BillingModel.maxDollars,
                    step: 5
                )
                .labelsHidden()
            }

            Text("Whole dollars only. Minimum $\(BillingModel.minDollars), maximum $\(BillingModel.maxDollars).")
                .font(.caption)
                .foregroundStyle(.secondary)
        }
    }

    private var dollarsBinding: Binding<Int> {
        Binding(
            get: { model.dollars },
            set: { model.dollars = $0 }
        )
    }

    // MARK: Purchases

    private var purchasesSection: some View {
        SectionCard(title: "Purchase history", systemImage: "list.bullet.rectangle") {
            if model.purchases.isEmpty {
                ContentUnavailableView(
                    "No purchases yet",
                    systemImage: "tray",
                    description: Text("Credit top-ups will appear here once completed.")
                )
                .frame(maxWidth: .infinity)
            } else {
                VStack(spacing: 0) {
                    ForEach(model.purchases) { purchase in
                        PurchaseRow(purchase: purchase)
                        if purchase.id != model.purchases.last?.id {
                            Divider().opacity(0.4)
                        }
                    }
                }
            }
        }
    }
}

// MARK: - Purchase row

private struct PurchaseRow: View {
    let purchase: Purchase

    private var statusTint: Color {
        switch (purchase.status ?? "").lowercased() {
        case "completed", "complete", "succeeded", "paid": return Palette.running
        case "pending", "processing", "open": return Palette.starting
        case "failed", "canceled", "cancelled", "expired": return Palette.danger
        default: return .secondary
        }
    }

    private var statusLabel: String {
        let raw = purchase.status ?? "unknown"
        return raw.replacingOccurrences(of: "_", with: " ").capitalized
    }

    var body: some View {
        HStack(spacing: 12) {
            VStack(alignment: .leading, spacing: 2) {
                Text("$\(purchase.amountUsdCents / 100)")
                    .font(.subheadline.weight(.semibold))
                    .lineLimit(1)
                Text("+\(Format.credits(purchase.creditsCents)) credits")
                    .font(.caption)
                    .foregroundStyle(.secondary)
                Text(Format.relative(purchase.createdAt))
                    .font(.caption)
                    .foregroundStyle(.secondary)
            }
            Spacer(minLength: 8)
            HStack(spacing: 6) {
                Circle()
                    .fill(statusTint)
                    .frame(width: 10, height: 10)
                Text(statusLabel)
                    .font(.caption.weight(.medium))
                    .foregroundStyle(statusTint)
                    .lineLimit(1)
            }
        }
        .padding(.vertical, 10)
    }
}
