import Foundation

enum Format {
    /// Integer cents → "1,234.56 credits" style (credits = cents / 100).
    static func credits(_ cents: Int) -> String {
        let credits = Double(cents) / 100.0
        let nf = NumberFormatter()
        nf.numberStyle = .decimal
        nf.maximumFractionDigits = credits.truncatingRemainder(dividingBy: 1) == 0 ? 0 : 2
        nf.minimumFractionDigits = 0
        return nf.string(from: NSNumber(value: credits)) ?? "\(credits)"
    }

    static func megabytes(_ mb: Int) -> String {
        if mb <= 0 { return "0 MB" }
        if mb >= 1024 {
            let gb = Double(mb) / 1024.0
            return String(format: gb.truncatingRemainder(dividingBy: 1) == 0 ? "%.0f GB" : "%.1f GB", gb)
        }
        return "\(mb) MB"
    }

    static func bytes(_ bytes: Int) -> String {
        let units = ["B", "KB", "MB", "GB", "TB"]
        var value = Double(bytes)
        var idx = 0
        while value >= 1024 && idx < units.count - 1 {
            value /= 1024
            idx += 1
        }
        return String(format: idx == 0 ? "%.0f %@" : "%.1f %@", value, units[idx])
    }

    private static let iso: ISO8601DateFormatter = {
        let f = ISO8601DateFormatter()
        f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return f
    }()

    private static let isoPlain: ISO8601DateFormatter = {
        let f = ISO8601DateFormatter()
        f.formatOptions = [.withInternetDateTime]
        return f
    }()

    static func date(_ string: String?) -> Date? {
        guard let string, !string.isEmpty else { return nil }
        return iso.date(from: string) ?? isoPlain.date(from: string)
    }

    /// "3 minutes ago" style relative time.
    static func relative(_ string: String?) -> String {
        guard let date = date(string) else { return "—" }
        let formatter = RelativeDateTimeFormatter()
        formatter.unitsStyle = .full
        return formatter.localizedString(for: date, relativeTo: Date())
    }

    /// Strip ANSI escape sequences from a console line.
    static func stripAnsi(_ line: String) -> String {
        guard line.contains("\u{1B}") else { return line }
        // ESC [ ... <letter>
        let pattern = "\u{1B}\\[[0-9;?]*[ -/]*[@-~]"
        guard let regex = try? NSRegularExpression(pattern: pattern) else { return line }
        let range = NSRange(line.startIndex..., in: line)
        return regex.stringByReplacingMatches(in: line, range: range, withTemplate: "")
    }
}
