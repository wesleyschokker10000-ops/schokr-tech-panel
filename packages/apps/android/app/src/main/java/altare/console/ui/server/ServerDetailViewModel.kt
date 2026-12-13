package altare.console.ui.server

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import altare.console.data.model.LiveUpdate
import altare.console.data.model.PowerSignal
import altare.console.data.model.ServerDetails
import altare.console.data.model.ServerRunState
import altare.console.data.model.WingsStats
import altare.console.data.model.AccessInfo
import altare.console.data.remote.ApiResult
import altare.console.data.repository.ConsoleRepository
import altare.console.data.repository.StreamState
import altare.console.data.repository.ServerRepository
import altare.console.data.repository.TenantRepository

data class ConsoleUiState(
    val details: ServerDetails? = null,
    val runState: ServerRunState = ServerRunState.UNKNOWN,
    val stats: WingsStats? = null,
    val lines: List<String> = emptyList(),
    val attaching: Boolean = true,
    val connected: Boolean = false,
    val message: String? = null,
    val busySignal: PowerSignal? = null,
    /** Access for THIS server's tenant, loaded per-screen (not the active tenant's). */
    val access: AccessInfo? = null,
)

private val ANSI = Regex("\\[[0-9;?]*[ -/]*[@-~]")

class ServerDetailViewModel(
    private val console: ConsoleRepository,
    private val servers: ServerRepository,
    private val tenants: TenantRepository,
    private val tenantId: String,
    private val serverId: String,
) : ViewModel() {

    private val _ui = MutableStateFlow(ConsoleUiState())
    val ui: StateFlow<ConsoleUiState> = _ui.asStateFlow()

    private val buffer = ArrayDeque<String>()
    private val maxLines = 1500

    @Volatile private var linesDirty = false

    init {
        // Collection owns this screen's relay reference; cancellation releases it on the API.
        viewModelScope.launch {
            console.liveUpdates(listOf(tenantId), listOf(serverId)).collect { state ->
                when (state) {
                    is StreamState.Event -> handle(state.update)
                    is StreamState.Reconnecting -> _ui.update { it.copy(attaching = true, connected = false) }
                }
            }
        }
        loadDetails()
        loadAccess()
        // Coalesce console snapshots: copy the buffer to the UI list at most
        // ~8x/sec regardless of log rate, so install/startup bursts don't jank.
        viewModelScope.launch {
            while (true) {
                kotlinx.coroutines.delay(120)
                if (linesDirty) {
                    linesDirty = false
                    _ui.update { it.copy(lines = buffer.toList()) }
                }
            }
        }
    }

    private fun loadAccess() {
        viewModelScope.launch {
            (tenants.access(tenantId) as? ApiResult.Success)?.data?.let { acc ->
                _ui.update { it.copy(access = acc) }
            }
        }
    }

    private fun loadDetails() {
        viewModelScope.launch {
            when (val r = servers.details(tenantId, serverId)) {
                is ApiResult.Success -> _ui.update { it.copy(details = r.data) }
                is ApiResult.Failure -> _ui.update { it.copy(message = r.message) }
            }
        }
    }

    private fun handle(update: LiveUpdate) {
        when (update) {
            is LiveUpdate.ConsoleConnection -> if (update.serverId == serverId) {
                _ui.update { it.copy(
                    attaching = update.state == "connecting",
                    connected = update.state == "connected",
                    message = if (update.state == "failed") "Console connection failed. Retrying…" else it.message,
                ) }
            }
            is LiveUpdate.ConsoleOutput -> if (update.serverId == serverId) appendLines(update.line)
            is LiveUpdate.InstallOutput -> if (update.serverId == serverId) appendLines(update.output)
            is LiveUpdate.InstallStarted -> if (update.serverId == serverId) appendLines("[installing…]")
            is LiveUpdate.InstallCompleted -> if (update.serverId == serverId) appendLines("[install complete]")
            is LiveUpdate.Status -> if (update.serverId == serverId) {
                _ui.update { it.copy(runState = ServerRunState.from(update.status)) }
            }
            is LiveUpdate.Stats -> if (update.serverId == serverId) {
                _ui.update {
                    it.copy(
                        stats = update.stats,
                        runState = update.stats.state?.let(ServerRunState::from) ?: it.runState,
                    )
                }
            }
            else -> {}
        }
    }

    private fun appendLines(raw: String) {
        // Wings sends one logical line per event, but be defensive about embedded newlines.
        val clean = ANSI.replace(raw, "").replace("\r", "")
        for (line in clean.split('\n')) {
            buffer.addLast(line)
        }
        while (buffer.size > maxLines) buffer.removeFirst()
        linesDirty = true
    }

    fun sendCommand(command: String) {
        val cmd = command.trim()
        if (cmd.isEmpty()) return
        appendLines("> $cmd")
        viewModelScope.launch {
            val r = console.sendCommand(tenantId, serverId, cmd)
            if (r is ApiResult.Failure) _ui.update { it.copy(message = r.message) }
        }
    }

    fun power(signal: PowerSignal) {
        if (_ui.value.busySignal != null) return
        _ui.update { it.copy(busySignal = signal) }
        viewModelScope.launch {
            val r = console.power(tenantId, serverId, signal)
            _ui.update {
                it.copy(
                    busySignal = null,
                    message = if (r is ApiResult.Failure) r.message else "Sent ${signal.wire}",
                )
            }
        }
    }

    fun clearConsole() {
        buffer.clear()
        linesDirty = false
        _ui.update { it.copy(lines = emptyList()) }
    }

    fun messageShown() = _ui.update { it.copy(message = null) }

}
