package altare.console

import com.google.common.truth.Truth.assertThat
import kotlinx.serialization.json.Json
import org.junit.Test
import altare.console.data.model.LiveUpdate
import altare.console.data.model.ServerRunState
import altare.console.data.model.parseLiveUpdate

class ConsoleParsingTest {

    private val json = Json { ignoreUnknownKeys = true; isLenient = true }

    @Test
    fun parsesRelayConnectionState() {
        val update = parseLiveUpdate(json, """{"type":"console_connection","tenantId":"t1","data":{"serverId":"s1","state":"connected"}}""")
        assertThat(update).isEqualTo(LiveUpdate.ConsoleConnection("s1", "connected", "t1"))
    }

    @Test
    fun parsesConsoleOutput() {
        val raw = """{"type":"console_output","tenantId":"t1","data":{"serverId":"s1","line":"Hello world"}}"""
        val update = parseLiveUpdate(json, raw)
        assertThat(update).isInstanceOf(LiveUpdate.ConsoleOutput::class.java)
        update as LiveUpdate.ConsoleOutput
        assertThat(update.serverId).isEqualTo("s1")
        assertThat(update.line).isEqualTo("Hello world")
        assertThat(update.tenantId).isEqualTo("t1")
    }

    @Test
    fun parsesWingsStats() {
        val raw = """
            {"type":"server_stats","tenantId":"t1","data":{"serverId":"s1","stats":{
              "memory_bytes":1048576,"memory_limit_bytes":2097152,"cpu_absolute":12.5,
              "disk_bytes":4096,"network":{"rx_bytes":10,"tx_bytes":20},"uptime":1000,"state":"running"}}}
        """.trimIndent()
        val update = parseLiveUpdate(json, raw)
        assertThat(update).isInstanceOf(LiveUpdate.Stats::class.java)
        update as LiveUpdate.Stats
        assertThat(update.serverId).isEqualTo("s1")
        assertThat(update.stats.memoryBytes).isEqualTo(1_048_576L)
        assertThat(update.stats.memoryLimitBytes).isEqualTo(2_097_152L)
        assertThat(update.stats.cpuAbsolute).isWithin(0.001).of(12.5)
        assertThat(update.stats.networkRxBytes).isEqualTo(10L)
        assertThat(update.stats.networkTxBytes).isEqualTo(20L)
        assertThat(update.stats.uptimeMs).isEqualTo(1000L)
        assertThat(update.stats.state).isEqualTo("running")
    }

    @Test
    fun parsesStatusAndMapsRunState() {
        val raw = """{"type":"server_status","tenantId":"t1","data":{"serverId":"s1","status":"running"}}"""
        val update = parseLiveUpdate(json, raw) as LiveUpdate.Status
        assertThat(update.status).isEqualTo("running")
        assertThat(ServerRunState.from(update.status)).isEqualTo(ServerRunState.RUNNING)
        assertThat(ServerRunState.from("offline")).isEqualTo(ServerRunState.OFFLINE)
        assertThat(ServerRunState.from("stopped")).isEqualTo(ServerRunState.OFFLINE)
        assertThat(ServerRunState.from(null)).isEqualTo(ServerRunState.UNKNOWN)
    }

    @Test
    fun parsesConnectedHandshake() {
        val raw = """{"type":"connected","tenantIds":["a","b"]}"""
        val update = parseLiveUpdate(json, raw) as LiveUpdate.Connected
        assertThat(update.tenantIds).containsExactly("a", "b").inOrder()
    }

    @Test
    fun ignoresBlankAndMalformed() {
        assertThat(parseLiveUpdate(json, "")).isNull()
        assertThat(parseLiveUpdate(json, "   ")).isNull()
        assertThat(parseLiveUpdate(json, "not json")).isNull()
        assertThat(parseLiveUpdate(json, """{"noType":true}""")).isNull()
    }

    @Test
    fun unknownTypeBecomesUnknown() {
        val update = parseLiveUpdate(json, """{"type":"some_future_event","tenantId":"t","data":{}}""")
        assertThat(update).isInstanceOf(LiveUpdate.Unknown::class.java)
        assertThat((update as LiveUpdate.Unknown).type).isEqualTo("some_future_event")
    }
}
