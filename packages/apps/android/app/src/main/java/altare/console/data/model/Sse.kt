package altare.console.data.model

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.longOrNull

/** Live resource stats relayed from Wings/Cryogenic (best-effort field parse). */
data class WingsStats(
    val state: String? = null,
    val memoryBytes: Long = 0,
    val memoryLimitBytes: Long = 0,
    val cpuAbsolute: Double = 0.0,
    val diskBytes: Long = 0,
    val networkRxBytes: Long = 0,
    val networkTxBytes: Long = 0,
    val uptimeMs: Long = 0,
)

/**
 * A parsed real-time event off the SSE stream
 * (`GET /api/core/updates/subscribe`). Mirrors the server's broadcast call
 * sites; unknown / malformed events decode to [Unknown] or null.
 */
sealed interface LiveUpdate {
    data class Connected(val tenantIds: List<String>) : LiveUpdate
    data class ConsoleOutput(val serverId: String, val line: String, val tenantId: String?) : LiveUpdate
    data class ConsoleConnection(val serverId: String, val state: String, val tenantId: String?) : LiveUpdate
    data class Stats(val serverId: String, val stats: WingsStats, val tenantId: String?) : LiveUpdate
    data class Status(val serverId: String, val status: String, val tenantId: String?) : LiveUpdate
    data class InstallStarted(val serverId: String, val tenantId: String?) : LiveUpdate
    data class InstallOutput(val serverId: String, val output: String, val tenantId: String?) : LiveUpdate
    data class InstallCompleted(val serverId: String, val tenantId: String?) : LiveUpdate
    data class ServerCreated(val serverId: String, val name: String, val tenantId: String?) : LiveUpdate
    data class ServerDeleted(val serverId: String, val tenantId: String?) : LiveUpdate
    data class CreditsUpdated(val tenantId: String?, val balanceCents: Long) : LiveUpdate
    data class AfkStats(
        val activeCount: Int,
        val ratePerMinuteCents: Double,
        val partyMultiplier: Double,
        val estimatedPerMinuteCents: Double,
        val tenantId: String?,
    ) : LiveUpdate
    data class Unknown(val type: String) : LiveUpdate
}

private fun JsonObject.str(key: String): String? = (this[key] as? JsonPrimitive)?.contentOrNull
private fun JsonObject.long(key: String): Long = (this[key] as? JsonPrimitive)?.longOrNull ?: 0L
private fun JsonObject.dbl(key: String): Double = (this[key] as? JsonPrimitive)?.doubleOrNull ?: 0.0
private fun JsonObject.int(key: String): Int = (this[key] as? JsonPrimitive)?.longOrNull?.toInt() ?: 0

private fun parseStats(el: JsonElement?): WingsStats {
    val obj = (el as? JsonObject) ?: return WingsStats()
    val net = obj["network"] as? JsonObject
    return WingsStats(
        state = obj.str("state"),
        memoryBytes = obj.long("memory_bytes"),
        memoryLimitBytes = obj.long("memory_limit_bytes"),
        cpuAbsolute = obj.dbl("cpu_absolute"),
        diskBytes = obj.long("disk_bytes"),
        networkRxBytes = net?.long("rx_bytes") ?: 0L,
        networkTxBytes = net?.long("tx_bytes") ?: 0L,
        uptimeMs = obj.long("uptime"),
    )
}

/**
 * Parse one SSE `data:` payload into a [LiveUpdate]. Returns null for ping
 * frames or anything unparseable. Never throws.
 */
fun parseLiveUpdate(json: Json, raw: String): LiveUpdate? {
    val trimmed = raw.trim()
    if (trimmed.isEmpty()) return null
    val root = runCatching { json.parseToJsonElement(trimmed) }.getOrNull() as? JsonObject ?: return null
    val type = root.str("type") ?: return null
    if (type == "connected") {
        val ids = (root["tenantIds"])?.let { arr ->
            runCatching { arr.jsonArray.mapNotNull { it.jsonPrimitive.contentOrNull } }.getOrNull()
        } ?: emptyList()
        return LiveUpdate.Connected(ids)
    }
    val tenantId = root.str("tenantId")
    val data = root["data"] as? JsonObject ?: JsonObject(emptyMap())
    return when (type) {
        "console_output" -> LiveUpdate.ConsoleOutput(data.str("serverId") ?: "", data.str("line") ?: "", tenantId)
        "console_connection" -> LiveUpdate.ConsoleConnection(data.str("serverId") ?: "", data.str("state") ?: "connecting", tenantId)
        "server_stats" -> LiveUpdate.Stats(data.str("serverId") ?: "", parseStats(data["stats"]), tenantId)
        "server_status" -> LiveUpdate.Status(data.str("serverId") ?: "", data.str("status") ?: "", tenantId)
        "install_started" -> LiveUpdate.InstallStarted(data.str("serverId") ?: "", tenantId)
        "install_output" -> LiveUpdate.InstallOutput(data.str("serverId") ?: "", data.str("output") ?: "", tenantId)
        "install_completed" -> LiveUpdate.InstallCompleted(data.str("serverId") ?: "", tenantId)
        "server_created" -> LiveUpdate.ServerCreated(data.str("id") ?: "", data.str("name") ?: "", tenantId)
        "server_deleted" -> LiveUpdate.ServerDeleted(data.str("id") ?: "", tenantId)
        "credits_updated" -> LiveUpdate.CreditsUpdated(tenantId, data.long("balanceCents"))
        "afk_stats" -> LiveUpdate.AfkStats(
            activeCount = data.int("activeCount"),
            ratePerMinuteCents = data.dbl("ratePerMinuteCents"),
            partyMultiplier = data.dbl("partyMultiplier"),
            estimatedPerMinuteCents = data.dbl("estimatedPerMinuteCents"),
            tenantId = tenantId,
        )
        else -> LiveUpdate.Unknown(type)
    }
}

/** A simplified, UI-facing power/run state derived from status + stats. */
enum class ServerRunState { RUNNING, STARTING, STOPPING, OFFLINE, UNKNOWN;
    companion object {
        fun from(raw: String?): ServerRunState = when (raw?.lowercase()) {
            "running" -> RUNNING
            "starting" -> STARTING
            "stopping" -> STOPPING
            "offline", "stopped" -> OFFLINE
            null, "" -> UNKNOWN
            else -> UNKNOWN
        }
    }
}
