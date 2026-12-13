package altare.console.data.repository

import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.flow
import altare.console.data.model.Ack
import altare.console.data.model.CommandRequest
import altare.console.data.model.LiveUpdate
import altare.console.data.model.PowerControlRequest
import altare.console.data.model.PowerSignal
import altare.console.data.remote.ApiProvider
import altare.console.data.remote.ApiResult
import altare.console.data.remote.ConsoleStream
import altare.console.data.remote.safeCall
import kotlin.random.Random

/** A live-stream event plus the synthetic [Reconnecting] state between connections. */
sealed interface StreamState {
    data class Event(val update: LiveUpdate) : StreamState
    data object Reconnecting : StreamState
}

/**
 * Live console + power control via the server-side relay:
 * [liveUpdates] requests server scopes over SSE and reconnects after a drop.
 * Cancelling collection releases the server-side relay references.
 * [sendCommand] / [power] use the authenticated REST control path.
 */
class ConsoleRepository(
    private val provider: ApiProvider,
    private val consoleStream: ConsoleStream,
) {
    suspend fun sendCommand(tenantId: String, serverId: String, command: String): ApiResult<Ack> =
        safeCall(provider.json) { provider.api().sendCommand(serverId, CommandRequest(tenantId, command)) }

    suspend fun power(tenantId: String, serverId: String, signal: PowerSignal): ApiResult<Ack> =
        safeCall(provider.json) { provider.api().sendPower(serverId, PowerControlRequest(tenantId, signal.wire)) }

    /**
     * Auto-reconnecting SSE stream for the given tenants. Emits [StreamState.Event]
     * for each update and [StreamState.Reconnecting] while backing off after a drop.
     * Backoff is exponential (capped at 30s) with jitter; it resets on each event.
     */
    fun liveUpdates(tenantIds: List<String>, serverIds: List<String> = emptyList()): Flow<StreamState> = flow {
        var attempt = 0
        while (true) {
            try {
                consoleStream.connect(tenantIds, serverIds).collect { update ->
                    attempt = 0
                    emit(StreamState.Event(update))
                }
            } catch (e: CancellationException) {
                throw e
            } catch (_: Exception) {
                // fall through to reconnect
            }
            emit(StreamState.Reconnecting)
            val capped = minOf(5, attempt)
            val backoff = minOf(30_000L, 1000L * (1L shl capped))
            attempt++
            delay(backoff + Random.nextLong(0, 600))
        }
    }
}
