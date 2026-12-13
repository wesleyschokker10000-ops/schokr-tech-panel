package altare.console.ui.util

import java.util.Locale

/** Human-readable byte size (binary units). */
fun formatBytes(bytes: Long): String {
    if (bytes <= 0) return "0 B"
    val units = arrayOf("B", "KB", "MB", "GB", "TB", "PB")
    var value = bytes.toDouble()
    var unit = 0
    while (value >= 1024 && unit < units.lastIndex) {
        value /= 1024
        unit++
    }
    return if (unit == 0) "${bytes} B" else String.format(Locale.US, "%.1f %s", value, units[unit])
}

/** Megabytes as a friendly size (e.g. 2048 -> "2.0 GB", 512 -> "512 MB"). */
fun formatMegabytes(mb: Int): String =
    if (mb >= 1024) String.format(Locale.US, "%.1f GB", mb / 1024.0) else "$mb MB"

fun formatPercent(value: Double, decimals: Int = 0): String =
    String.format(Locale.US, "%.${decimals}f%%", value)

/** Credits are stored in hundredths; show with thousands separators. */
fun formatCredits(cents: Long): String {
    val whole = cents / 100
    val frac = (kotlin.math.abs(cents) % 100).toInt()
    val grouped = String.format(Locale.US, "%,d", whole)
    return if (frac == 0) grouped else String.format(Locale.US, "%s.%02d", grouped, frac)
}

fun formatUsd(cents: Long): String = String.format(Locale.US, "$%,.2f", cents / 100.0)

/** Uptime from milliseconds -> "1d 4h 12m" / "12m 5s". */
fun formatUptime(ms: Long): String {
    if (ms <= 0) return "—"
    val totalSeconds = ms / 1000
    val days = totalSeconds / 86_400
    val hours = (totalSeconds % 86_400) / 3600
    val minutes = (totalSeconds % 3600) / 60
    val seconds = totalSeconds % 60
    return buildString {
        if (days > 0) append("${days}d ")
        if (days > 0 || hours > 0) append("${hours}h ")
        if (days == 0L) append("${minutes}m")
        if (days == 0L && hours == 0L) append(" ${seconds}s")
    }.trim()
}

/**
 * Best-effort relative time for an ISO-8601 timestamp ("3m ago"). Falls back to
 * the raw string if it can't be parsed (avoids any dependency on java.time
 * parsing quirks across locales).
 */
fun relativeTime(iso: String?, nowMs: Long = System.currentTimeMillis()): String {
    if (iso.isNullOrBlank()) return "—"
    val then = parseIsoMillis(iso) ?: return iso
    val diff = nowMs - then
    if (diff < 0) return "just now"
    val seconds = diff / 1000
    return when {
        seconds < 60 -> "just now"
        seconds < 3600 -> "${seconds / 60}m ago"
        seconds < 86_400 -> "${seconds / 3600}h ago"
        seconds < 2_592_000 -> "${seconds / 86_400}d ago"
        else -> "${seconds / 2_592_000}mo ago"
    }
}

fun parseIsoMillis(iso: String): Long? = runCatching {
    java.time.Instant.parse(if (iso.endsWith("Z") || iso.contains("+")) iso else "${iso}Z").toEpochMilli()
}.getOrNull() ?: runCatching {
    java.time.OffsetDateTime.parse(iso).toInstant().toEpochMilli()
}.getOrNull()
