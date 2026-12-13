import SwiftUI
import Observation

// MARK: - View model

@MainActor
@Observable
final class StoreViewModel {
    var prices: StorePrices?
    var resources: TenantResources?

    var isLoading = false
    var loadError: String?

    /// Pending purchase amounts (raw units: MB, MB, %, slots).
    var memoryMb = 0
    var diskMb = 0
    var cpuPercent = 0
    var serverSlots = 0

    var purchasing = false
    var banner: String?

    private var tenantId = ""

    /// Step sizes for each control.
    static let memoryStep = 1024     // 1 GB
    static let diskStep = 1024       // 1 GB
    static let cpuStep = 50          // 50%
    static let slotStep = 1          // 1 slot

    // MARK: load

    func load(_ tid: String) async {
        tenantId = tid
        guard !tid.isEmpty else {
            loadError = "No team selected."
            return
        }
        isLoading = prices == nil
        loadError = nil
        do {
            async let pricesCall = APIClient.shared.storePrices(tid)
            async let resourcesCall = APIClient.shared.resources(tid)
            let (p, r) = try await (pricesCall, resourcesCall)
            prices = p
            resources = r
        } catch let error as APIError {
            loadError = error.message
        } catch {
            loadError = "Couldn't load the store. Pull to refresh."
        }
        isLoading = false
    }

    // MARK: pricing

    /// Total cost in integer cents for the current pending amounts.
    var totalCents: Int {
        guard let prices else { return 0 }
        let m = Double(memoryMb) * prices.memoryMb
        let d = Double(diskMb) * prices.diskMb
        let c = Double(cpuPercent) * prices.cpuPercent
        let s = Double(serverSlots) * prices.serverSlot
        return Int((m + d + c + s).rounded())
    }

    var hasSelection: Bool {
        memoryMb > 0 || diskMb > 0 || cpuPercent > 0 || serverSlots > 0
    }

    private func resetAmounts() {
        memoryMb = 0
        diskMb = 0
        cpuPercent = 0
        serverSlots = 0
    }

    // MARK: purchase

    func buy() async {
        guard !tenantId.isEmpty, !purchasing, hasSelection else { return }
        purchasing = true
        defer { purchasing = false }
        let body = APIClient.StorePurchaseBody(
            memoryMb: memoryMb > 0 ? memoryMb : nil,
            diskMb: diskMb > 0 ? diskMb : nil,
            cpuPercent: cpuPercent > 0 ? cpuPercent : nil,
            serverSlots: serverSlots > 0 ? serverSlots : nil
        )
        do {
            let result = try await APIClient.shared.storePurchase(tenantId, body)
            banner = "Purchase complete. New balance: \(Format.credits(result.balanceCents)) credits."
            resetAmounts()
            await load(tenantId)
        } catch let error as APIError {
            // 403 = Discord/economy gate — surface the server's message.
            banner = error.message
        } catch {
            banner = "Couldn't complete the purchase. Please try again."
        }
    }
}

// MARK: - Screen

struct StoreScreen: View {
    @Environment(AppModel.self) private var app
    @State private var model = StoreViewModel()

    private var tenantId: String { app.activeTenantId ?? "" }

    var body: some View {
        content
            .appBackground()
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .principal) { TenantSwitcherMenu() } }
            .task(id: tenantId) { await model.load(tenantId) }
            .refreshable { await model.load(tenantId) }
            .alert(
                "Store",
                isPresented: Binding(
                    get: { model.banner != nil },
                    set: { if !$0 { model.banner = nil } }
                ),
                presenting: model.banner
            ) { _ in
                Button("OK", role: .cancel) { model.banner = nil }
            } message: { Text($0) }
    }

    @ViewBuilder
    private var content: some View {
        if model.isLoading && model.prices == nil {
            LoadingView()
        } else if let error = model.loadError, model.prices == nil {
            ErrorStateView(
                title: "Can't load store",
                message: error,
                systemImage: "cart",
                retry: { Task { await model.load(tenantId) } }
            )
        } else if let prices = model.prices {
            ScrollView {
                VStack(spacing: 16) {
                    IntroCard()

                    if let resources = model.resources {
                        CurrentResourcesCard(resources: resources)
                    }

                    SectionCard(title: "Buy resources", systemImage: "cart.fill") {
                        BuyStepper(
                            systemImage: "memorychip",
                            label: "Memory",
                            unitNote: "\(Format.credits(Int((prices.memoryMb * 1024).rounded()))) per GB",
                            amountText: Format.megabytes(model.memoryMb),
                            step: StoreViewModel.memoryStep,
                            amount: Binding(get: { model.memoryMb }, set: { model.memoryMb = $0 })
                        )
                        Divider().opacity(0.4)
                        BuyStepper(
                            systemImage: "internaldrive",
                            label: "Disk",
                            unitNote: "\(Format.credits(Int((prices.diskMb * 1024).rounded()))) per GB",
                            amountText: Format.megabytes(model.diskMb),
                            step: StoreViewModel.diskStep,
                            amount: Binding(get: { model.diskMb }, set: { model.diskMb = $0 })
                        )
                        Divider().opacity(0.4)
                        BuyStepper(
                            systemImage: "cpu",
                            label: "CPU",
                            unitNote: "\(Format.credits(Int(prices.cpuPercent.rounded()))) per %",
                            amountText: "\(model.cpuPercent)%",
                            step: StoreViewModel.cpuStep,
                            amount: Binding(get: { model.cpuPercent }, set: { model.cpuPercent = $0 })
                        )
                        Divider().opacity(0.4)
                        BuyStepper(
                            systemImage: "server.rack",
                            label: "Server slots",
                            unitNote: "\(Format.credits(Int(prices.serverSlot.rounded()))) per slot",
                            amountText: "\(model.serverSlots)",
                            step: StoreViewModel.slotStep,
                            amount: Binding(get: { model.serverSlots }, set: { model.serverSlots = $0 })
                        )
                    }

                    CheckoutCard(
                        totalCents: model.totalCents,
                        enabled: model.hasSelection,
                        purchasing: model.purchasing,
                        buy: { Task { await model.buy() } }
                    )
                }
                .padding()
            }
        } else {
            ErrorStateView(
                title: "Can't load store",
                message: "No pricing available.",
                systemImage: "cart",
                retry: { Task { await model.load(tenantId) } }
            )
        }
    }
}

// MARK: - Intro

private struct IntroCard: View {
    var body: some View {
        SectionCard(title: "Resource store", systemImage: "sparkles") {
            Text("Spend credits to permanently add extra resources to your team. Purchased resources stack on top of your plan and never expire.")
                .font(.subheadline)
                .foregroundStyle(.secondary)
                .frame(maxWidth: .infinity, alignment: .leading)
        }
    }
}

// MARK: - Current resources

private struct CurrentResourcesCard: View {
    let resources: TenantResources

    var body: some View {
        SectionCard(title: "Current resources", systemImage: "chart.bar.fill") {
            ResourceBar(
                systemImage: "memorychip",
                label: "Memory",
                used: resources.used.memoryMb,
                total: resources.totalMemoryMb,
                render: { Format.megabytes($0) }
            )
            ResourceBar(
                systemImage: "internaldrive",
                label: "Disk",
                used: resources.used.diskMb,
                total: resources.totalDiskMb,
                render: { Format.megabytes($0) }
            )
            ResourceBar(
                systemImage: "cpu",
                label: "CPU",
                used: resources.used.cpuPercent,
                total: resources.totalCpuPercent,
                render: { "\($0)%" }
            )
            ResourceBar(
                systemImage: "server.rack",
                label: "Server slots",
                used: resources.used.servers,
                total: resources.totalSlots,
                render: { "\($0)" }
            )
        }
    }
}

// MARK: - Buy stepper row

private struct BuyStepper: View {
    let systemImage: String
    let label: String
    let unitNote: String
    let amountText: String
    let step: Int
    @Binding var amount: Int

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 10) {
                Image(systemName: systemImage)
                    .foregroundStyle(Palette.accent)
                    .frame(width: 22)
                VStack(alignment: .leading, spacing: 2) {
                    Text(label).font(.subheadline.weight(.medium))
                    Text(unitNote).font(.caption).foregroundStyle(.secondary)
                }
                Spacer()
            }
            HStack(spacing: 12) {
                Text(amountText)
                    .font(.body.monospacedDigit().weight(.semibold))
                    .lineLimit(1)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(.vertical, 8)
                    .padding(.horizontal, 14)
                    .glassEffect(.regular, in: .rect(cornerRadius: 14))
                Stepper(
                    label,
                    onIncrement: { amount += step },
                    onDecrement: { amount = max(0, amount - step) }
                )
                .labelsHidden()
            }
        }
        .padding(.vertical, 4)
    }
}

// MARK: - Checkout

private struct CheckoutCard: View {
    let totalCents: Int
    let enabled: Bool
    let purchasing: Bool
    let buy: () -> Void

    var body: some View {
        SectionCard(title: "Checkout", systemImage: "creditcard.fill") {
            HStack {
                Text("Total")
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
                Spacer()
                Text("\(Format.credits(totalCents)) credits")
                    .font(.title3.monospacedDigit().weight(.semibold))
                    .foregroundStyle(.primary)
            }
            PrimaryButton(
                title: "Buy",
                systemImage: "cart.badge.plus",
                isLoading: purchasing,
                enabled: enabled,
                action: buy
            )
        }
    }
}
