import SwiftUI

@main
struct NexusSchokrConsoleApp: App {
    @State private var app = AppModel()

    var body: some Scene {
        WindowGroup {
            RootView()
                .environment(app)
                .preferredColorScheme(app.colorScheme.colorScheme)
                .task { await app.bootstrap() }
        }
    }
}

struct RootView: View {
    @Environment(AppModel.self) private var app

    var body: some View {
        ZStack {
            switch app.phase {
            case .booting:
                SplashView()
            case .loggedOut:
                AuthView()
            case .needsDiscord:
                DiscordGateView()
            case .ready:
                RootTabView()
            }
        }
        .animation(.smooth, value: phaseKey)
    }

    private var phaseKey: Int {
        switch app.phase {
        case .booting: return 0
        case .loggedOut: return 1
        case .needsDiscord: return 2
        case .ready: return 3
        }
    }
}

struct SplashView: View {
    var body: some View {
        ZStack {
            AppBackground()
            VStack(spacing: 20) {
                BrandMark(size: 56)
                ProgressView().controlSize(.large)
            }
        }
    }
}

/// The Nexus-Schokr mark — the brand logo, tinted to the foreground so it adapts to light/dark.
struct BrandMark: View {
    var size: CGFloat = 44
    var body: some View {
        Image("NexusSchokrLogo")
            .renderingMode(.template)
            .resizable()
            .scaledToFit()
            .frame(width: size, height: size)
            .foregroundStyle(.primary)
            .accessibilityLabel("Nexus-Schokr")
    }
}
