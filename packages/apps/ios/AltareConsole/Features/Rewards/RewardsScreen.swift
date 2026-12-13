import SwiftUI
import Observation
#if canImport(UIKit)
import UIKit
#endif

// MARK: - View model

@MainActor
@Observable
final class RewardsViewModel {
    var rewards: RewardsStatus?
    var referral: ReferralInfo?
    var leaderboard: [LeaderboardEntry] = []

    var isLoading = false
    var loadError: String?

    var claiming = false
    var afkBusy = false
    /// Whether *this* device started an AFK session (drives the heartbeat loop).
    var afkRunning = false

    var banner: String?

    private var tenantId = ""
    private var heartbeat: Task<Void, Never>?

    /// Heartbeat cadence in nanoseconds (30s).
    private static let heartbeatIntervalNs: UInt64 = 30 * 1_000_000_000

    // MARK: load

    func load(_ tid: String) async {
        tenantId = tid
        guard !tid.isEmpty else {
            loadError = "No team selected."
            return
        }
        isLoading = rewards == nil
        loadError = nil
        do {
            async let rewardsCall = APIClient.shared.rewards(tid)
            async let referralCall = APIClient.shared.referral(tid)
            async let leaderboardCall = APIClient.shared.leaderboard()
            let (r, ref, lb) = try await (rewardsCall, referralCall, leaderboardCall)
            rewards = r
            referral = ref
            leaderboard = lb
        } catch let error as APIError {
            loadError = error.message
        } catch {
            loadError = "Couldn't load rewards. Pull to refresh."
        }
        isLoading = false
    }

    /// Refresh only the rewards block (used by the heartbeat loop + after claim).
    private func refreshRewards() async {
        guard !tenantId.isEmpty else { return }
        if let r = try? await APIClient.shared.rewards(tenantId) {
            rewards = r
        }
    }

    // MARK: daily

    func claimDaily() async {
        guard !tenantId.isEmpty, !claiming else { return }
        claiming = true
        defer { claiming = false }
        do {
            let result = try await APIClient.shared.claimDaily(tenantId)
            banner = "Claimed \(Format.credits(result.totalRewardCents)) credits! Streak: \(result.newStreak)"
            await refreshRewards()
        } catch let error as APIError {
            banner = error.message
        } catch {
            banner = "Couldn't claim today's reward."
        }
    }

    // MARK: AFK

    func toggleAfk() async {
        if afkRunning {
            await stopAfk()
        } else {
            await startAfk()
        }
    }

    private func startAfk() async {
        guard !tenantId.isEmpty, !afkBusy else { return }
        afkBusy = true
        defer { afkBusy = false }
        do {
            try await APIClient.shared.afkStart(tenantId)
            afkRunning = true
            await refreshRewards()
            startHeartbeat()
        } catch let error as APIError {
            banner = error.message
        } catch {
            banner = "Couldn't start AFK rewards."
        }
    }

    func stopAfk() async {
        guard !afkBusy else { return }
        afkBusy = true
        defer { afkBusy = false }
        heartbeat?.cancel()
        heartbeat = nil
        afkRunning = false
        if !tenantId.isEmpty {
            do {
                try await APIClient.shared.afkStop(tenantId)
            } catch let error as APIError {
                banner = error.message
            } catch {
                // best-effort stop; ignore transient network errors
            }
        }
        await refreshRewards()
    }

    private func startHeartbeat() {
        heartbeat?.cancel()
        let tid = tenantId
        heartbeat = Task { [weak self] in
            while !Task.isCancelled {
                try? await Task.sleep(nanoseconds: RewardsViewModel.heartbeatIntervalNs)
                if Task.isCancelled || self == nil { break }   // view model gone → stop the loop
                try? await APIClient.shared.afkHeartbeat(tid)
                if Task.isCancelled { break }
                await self?.refreshRewards()
            }
        }
    }

    /// Stop the loop without firing network calls.
    func stop() {
        heartbeat?.cancel()
        heartbeat = nil
    }
}

// MARK: - Screen

struct RewardsScreen: View {
    @Environment(AppModel.self) private var app
    @Environment(\.openURL) private var openURL
    @State private var model = RewardsViewModel()

    private var tenantId: String { app.activeTenantId ?? "" }

    var body: some View {
        content
            .appBackground()
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .principal) { TenantSwitcherMenu() } }
            .task(id: tenantId) { await model.load(tenantId) }
            .refreshable { await model.load(tenantId) }
            .alert(
                "Rewards",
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
        if model.isLoading && model.rewards == nil {
            LoadingView()
        } else if let error = model.loadError, model.rewards == nil {
            ErrorStateView(
                title: "Can't load rewards",
                message: error,
                systemImage: "gift",
                retry: { Task { await model.load(tenantId) } }
            )
        } else {
            ScrollView {
                VStack(spacing: 16) {
                    if let rewards = model.rewards {
                        DailyCard(
                            daily: rewards.daily,
                            claiming: model.claiming,
                            claim: { Task { await model.claimDaily() } }
                        )
                        AfkCard(
                            afk: rewards.afk,
                            running: model.afkRunning,
                            busy: model.afkBusy,
                            toggle: { Task { await model.toggleAfk() } }
                        )
                    }
                    if let referral = model.referral {
                        ReferralCard(referral: referral) { url in
                            openURL(url)
                        }
                    }
                    LeaderboardCard(entries: model.leaderboard)
                }
                .padding()
            }
        }
    }
}

// MARK: - Daily

private struct DailyCard: View {
    let daily: DailyRewards
    let claiming: Bool
    let claim: () -> Void

    var body: some View {
        SectionCard(title: "Daily reward", systemImage: "calendar") {
            HStack(spacing: 12) {
                StatTile(label: "Reward", value: Format.credits(daily.totalRewardCents), accent: Palette.running)
                StatTile(label: "Streak", value: "\(daily.currentStreak)")
                StatTile(label: "Next", value: "\(daily.nextStreak)")
            }
            if daily.canClaim {
                PrimaryButton(
                    title: "Claim",
                    systemImage: "gift.fill",
                    isLoading: claiming,
                    action: claim
                )
            } else {
                Label("Come back tomorrow", systemImage: "clock")
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
                    .frame(maxWidth: .infinity, alignment: .center)
                    .padding(.vertical, 6)
            }
        }
    }
}

// MARK: - AFK

private struct AfkCard: View {
    let afk: AfkRewards
    let running: Bool
    let busy: Bool
    let toggle: () -> Void

    var body: some View {
        SectionCard(title: "AFK rewards", systemImage: "bolt.fill") {
            HStack(spacing: 8) {
                StatusDot(status: running ? "running" : "offline")
                Text(running ? "Active" : "Inactive")
                    .font(.subheadline.weight(.medium))
                    .foregroundStyle(running ? Palette.running : .secondary)
                Spacer()
            }
            HStack(spacing: 12) {
                StatTile(label: "AFK now", value: "\(afk.activeCount)")
                StatTile(label: "Per minute", value: Format.credits(Int(afk.estimatedPerMinuteCents)), accent: Palette.running)
                StatTile(label: "Party", value: partyText)
            }
            if running {
                SecondaryButton(title: "Stop", systemImage: "stop.fill", tint: Palette.danger, action: toggle)
                    .disabled(busy)
            } else {
                PrimaryButton(title: "Start earning", systemImage: "play.fill", isLoading: busy, action: toggle)
            }
        }
    }

    private var partyText: String {
        let m = afk.partyMultiplier
        let n = m.truncatingRemainder(dividingBy: 1) == 0
            ? String(format: "%.0f", m)
            : String(format: "%.1f", m)
        return "\(n)x"
    }
}

// MARK: - Referral

private struct ReferralCard: View {
    let referral: ReferralInfo
    let share: (URL) -> Void
    @State private var copied = false

    var body: some View {
        SectionCard(title: "Refer a friend", systemImage: "person.2.fill") {
            HStack(spacing: 10) {
                Text(referral.referralCode.isEmpty ? "—" : referral.referralCode)
                    .font(.body.monospaced().weight(.semibold))
                    .lineLimit(1)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(.vertical, 10)
                    .padding(.horizontal, 12)
                    .glassEffect(.regular, in: .rect(cornerRadius: 14))
                Button {
                    copyCode()
                } label: {
                    Image(systemName: copied ? "checkmark" : "doc.on.doc")
                        .frame(width: 22, height: 22)
                }
                .buttonStyle(.glass)
                .disabled(referral.referralCode.isEmpty)
            }
            HStack(spacing: 12) {
                StatTile(label: "Referred", value: "\(referral.totalReferred)")
                StatTile(label: "Earned", value: Format.credits(referral.totalEarnedCents), accent: Palette.running)
            }
            if let url = URL(string: referral.referralLink), !referral.referralLink.isEmpty {
                SecondaryButton(title: "Share link", systemImage: "square.and.arrow.up") {
                    share(url)
                }
            }
        }
    }

    private func copyCode() {
        guard !referral.referralCode.isEmpty else { return }
        #if canImport(UIKit)
        UIPasteboard.general.string = referral.referralCode
        #endif
        copied = true
        Task {
            try? await Task.sleep(nanoseconds: 1_500_000_000)
            copied = false
        }
    }
}

// MARK: - Leaderboard

private struct LeaderboardCard: View {
    let entries: [LeaderboardEntry]

    var body: some View {
        SectionCard(title: "Leaderboard", systemImage: "trophy.fill") {
            if entries.isEmpty {
                Text("No rankings yet.")
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
                    .frame(maxWidth: .infinity, alignment: .center)
                    .padding(.vertical, 6)
            } else {
                VStack(spacing: 8) {
                    ForEach(Array(entries.enumerated()), id: \.element.id) { index, entry in
                        LeaderboardRow(rank: index + 1, entry: entry)
                        if index < entries.count - 1 {
                            Divider().opacity(0.4)
                        }
                    }
                }
            }
        }
    }
}

private struct LeaderboardRow: View {
    let rank: Int
    let entry: LeaderboardEntry

    var body: some View {
        HStack(spacing: 12) {
            RankCircle(rank: rank)
            VStack(alignment: .leading, spacing: 2) {
                Text(entry.tenantName ?? "Team")
                    .font(.subheadline.weight(.medium))
                    .lineLimit(1)
                if let owner = entry.owner, !owner.isEmpty {
                    Text(owner)
                        .font(.caption)
                        .foregroundStyle(.secondary)
                        .lineLimit(1)
                }
            }
            Spacer()
            Text(Format.credits(entry.creditsCents))
                .font(.subheadline.monospacedDigit().weight(.semibold))
                .foregroundStyle(Palette.running)
        }
        .padding(.vertical, 2)
    }
}

private struct RankCircle: View {
    let rank: Int

    private var color: Color {
        switch rank {
        case 1: return Palette.starting          // gold-ish
        case 2: return Color.secondary
        case 3: return Palette.stopping          // bronze-ish
        default: return Palette.accent
        }
    }

    var body: some View {
        Text("\(rank)")
            .font(.subheadline.weight(.bold).monospacedDigit())
            .foregroundStyle(rank <= 3 ? .white : color)
            .frame(width: 32, height: 32)
            .background(
                Circle().fill(rank <= 3 ? color : color.opacity(0.15))
            )
    }
}
