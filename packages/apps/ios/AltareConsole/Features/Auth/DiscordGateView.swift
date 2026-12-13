import SwiftUI

/// Shown when signed in but the account has no linked Discord (mirrors the web's
/// required-link modal). The app can't run the OAuth link flow, so it points the
/// user to the website and offers a refresh to re-check.
struct DiscordGateView: View {
    @Environment(AppModel.self) private var app
    @Environment(\.openURL) private var openURL

    var body: some View {
        ZStack {
            AppBackground()
            VStack(spacing: 16) {
                BrandMark(size: 44)
                Text("Link your Discord account")
                    .font(.title2.weight(.semibold))
                    .multilineTextAlignment(.center)
                Text("Please sign in to your account on the altare.gg website and link your Discord there, then come back here.")
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
                    .multilineTextAlignment(.center)
                    .padding(.horizontal, 8)

                VStack(spacing: 12) {
                    PrimaryButton(
                        title: "I've linked it — Refresh",
                        systemImage: "arrow.clockwise",
                        isLoading: app.recheckingDiscord
                    ) {
                        Task { await app.recheckDiscord() }
                    }
                    SecondaryButton(title: "Open altare.gg", systemImage: "safari") {
                        if let url = URL(string: "https://altare.gg") { openURL(url) }
                    }
                    Button("Sign out") { Task { await app.logout() } }
                        .font(.subheadline)
                        .foregroundStyle(.secondary)
                        .padding(.top, 4)
                }
                .padding(.top, 8)
            }
            .padding(.horizontal, 28)
            .frame(maxWidth: 420)
        }
    }
}
