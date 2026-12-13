import SwiftUI

// MARK: - Palette

enum Palette {
    // Monochrome console palette: the accent is the adaptive primary (black in light,
    // white in dark). Only server-status colors carry hue.
    static let accent = Color.primary
    static let running = Color(red: 0.37, green: 0.82, blue: 0.54)
    static let starting = Color(red: 0.91, green: 0.76, blue: 0.41)
    static let stopping = Color(red: 0.91, green: 0.64, blue: 0.23)
    static let offline = Color.secondary
    static let danger = Color(red: 0.86, green: 0.15, blue: 0.15)

    static func statusColor(_ status: String) -> Color {
        switch status.lowercased() {
        case "online", "running": return running
        case "starting": return starting
        case "stopping": return stopping
        case "error": return danger
        default: return offline
        }
    }
}

// MARK: - Background

/// Flat monochrome backdrop — white in light mode, near-black in dark, matching the web console.
struct AppBackground: View {
    var body: some View {
        Color(.systemBackground).ignoresSafeArea()
    }
}

extension View {
    func appBackground() -> some View {
        background(AppBackground())
    }
}

// MARK: - Cards

struct GlassCard<Content: View>: View {
    var cornerRadius: CGFloat = 22
    @ViewBuilder var content: Content
    var body: some View {
        content
            .padding(16)
            .frame(maxWidth: .infinity, alignment: .leading)
            .glassEffect(.regular, in: .rect(cornerRadius: cornerRadius))
    }
}

struct SectionCard<Content: View>: View {
    var title: String? = nil
    var systemImage: String? = nil
    @ViewBuilder var content: Content
    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            if let title {
                Label {
                    Text(title).font(.headline)
                } icon: {
                    if let systemImage { Image(systemName: systemImage).foregroundStyle(Palette.accent) }
                }
                .labelStyle(.titleAndIcon)
            }
            content
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(16)
        .glassEffect(.regular, in: .rect(cornerRadius: 22))
    }
}

// MARK: - Stats / resources

struct StatTile: View {
    let label: String
    let value: String
    var accent: Color? = nil
    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(value)
                .font(.title3.weight(.semibold))
                .foregroundStyle(accent ?? .primary)
                .lineLimit(1)
                .minimumScaleFactor(0.6)
            Text(label)
                .font(.caption)
                .foregroundStyle(.secondary)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.vertical, 10)
        .padding(.horizontal, 12)
        .glassEffect(.regular, in: .rect(cornerRadius: 16))
    }
}

struct ResourceBar: View {
    let systemImage: String
    let label: String
    let used: Int
    let total: Int
    var render: (Int) -> String = { "\($0)" }

    private var fraction: Double {
        total > 0 ? min(1, max(0, Double(used) / Double(total))) : 0
    }

    var body: some View {
        VStack(spacing: 6) {
            HStack(spacing: 8) {
                Image(systemName: systemImage).foregroundStyle(.secondary).frame(width: 18)
                Text(label).font(.subheadline)
                Spacer()
                Text("\(render(used)) / \(render(total))")
                    .font(.caption.monospacedDigit())
                    .foregroundStyle(.secondary)
            }
            ProgressView(value: fraction).tint(Palette.accent)
        }
    }
}

// MARK: - Buttons

struct PrimaryButton: View {
    let title: String
    var systemImage: String? = nil
    var isLoading: Bool = false
    var enabled: Bool = true
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            HStack(spacing: 8) {
                if isLoading {
                    ProgressView().controlSize(.small).tint(Color(.systemBackground))
                } else if let systemImage {
                    Image(systemName: systemImage)
                }
                Text(title).fontWeight(.semibold)
            }
            .frame(maxWidth: .infinity)
            .padding(.vertical, 6)
            .foregroundStyle(Color(.systemBackground))
        }
        // Monochrome primary action (black in light, white in dark) — matches the console.
        .buttonStyle(.glassProminent)
        .tint(.primary)
        .disabled(isLoading || !enabled)
    }
}

struct SecondaryButton: View {
    let title: String
    var systemImage: String? = nil
    var tint: Color? = nil
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            HStack(spacing: 8) {
                if let systemImage { Image(systemName: systemImage) }
                Text(title).fontWeight(.medium)
            }
            .frame(maxWidth: .infinity)
            .padding(.vertical, 6)
            .foregroundStyle(tint ?? .primary)
        }
        .buttonStyle(.glass)
    }
}

// MARK: - Inputs

/// Pill-shaped neutral text field, matching the web console's rounded inputs.
struct NexusSchokrFieldStyle: ViewModifier {
    func body(content: Content) -> some View {
        content
            .padding(.vertical, 13)
            .padding(.horizontal, 18)
            .background(Color(.secondarySystemBackground), in: Capsule())
            .overlay(Capsule().strokeBorder(Color.primary.opacity(0.12), lineWidth: 1))
    }
}

extension View {
    /// Apply to a single-line TextField/SecureField for the console pill input look.
    func altareField() -> some View { modifier(NexusSchokrFieldStyle()) }
}

// MARK: - Misc

struct StatusDot: View {
    let status: String
    var body: some View {
        Circle()
            .fill(Palette.statusColor(status))
            .frame(width: 10, height: 10)
    }
}

struct Avatar: View {
    let url: String?
    let name: String
    var size: CGFloat = 40

    private var initial: String { String(name.first ?? "?").uppercased() }

    var body: some View {
        Group {
            if let url, let u = URL(string: url) {
                AsyncImage(url: u) { image in
                    image.resizable().scaledToFill()
                } placeholder: {
                    fallback
                }
            } else {
                fallback
            }
        }
        .frame(width: size, height: size)
        .clipShape(Circle())
    }

    private var fallback: some View {
        ZStack {
            Palette.accent.opacity(0.25)
            Text(initial).font(.system(size: size * 0.42, weight: .semibold)).foregroundStyle(Palette.accent)
        }
    }
}

struct LoadingView: View {
    var body: some View {
        ProgressView().controlSize(.large).frame(maxWidth: .infinity, maxHeight: .infinity)
    }
}

struct ErrorStateView: View {
    let title: String
    var message: String? = nil
    var systemImage: String = "exclamationmark.triangle"
    var retry: (() -> Void)? = nil

    var body: some View {
        ContentUnavailableView {
            Label(title, systemImage: systemImage)
        } description: {
            if let message { Text(message) }
        } actions: {
            if let retry { Button("Retry", action: retry).buttonStyle(.glass) }
        }
    }
}

// MARK: - Tenant switcher (toolbar)

struct TenantSwitcherMenu: View {
    @Environment(AppModel.self) private var app
    var body: some View {
        Menu {
            ForEach(app.tenants) { tenant in
                Button {
                    app.selectTenant(tenant.id)
                } label: {
                    if tenant.id == app.activeTenantId {
                        Label(tenant.name, systemImage: "checkmark")
                    } else {
                        Text(tenant.name)
                    }
                }
            }
        } label: {
            HStack(spacing: 4) {
                Text(app.activeTenant?.name ?? "Team")
                    .font(.headline)
                    .lineLimit(1)
                Image(systemName: "chevron.down").font(.caption2).foregroundStyle(.secondary)
            }
        }
    }
}
