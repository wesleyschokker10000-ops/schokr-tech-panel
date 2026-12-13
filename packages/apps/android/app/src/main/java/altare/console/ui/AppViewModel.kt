package altare.console.ui

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.filter
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import altare.console.data.model.AccessInfo
import altare.console.data.model.LiveUpdate
import altare.console.data.model.ServerRunState
import altare.console.data.model.Tenant
import altare.console.data.model.UserProfile
import altare.console.data.remote.ApiResult
import altare.console.data.repository.AuthRepository
import altare.console.data.repository.ConsoleRepository
import altare.console.data.repository.StreamState
import altare.console.data.repository.TenantRepository
import altare.console.data.session.SessionManager

data class AppState(
    val booting: Boolean = true,
    val loggedIn: Boolean = false,
    val user: UserProfile? = null,
    val tenants: List<Tenant> = emptyList(),
    val activeTenantId: String? = null,
    val access: AccessInfo? = null,
    val dynamicColor: Boolean = false,
    val liveConnected: Boolean = false,
    val recheckingUser: Boolean = false,
) {
    val activeTenant: Tenant? get() = tenants.firstOrNull { it.id == activeTenantId }

    /** True once signed in but the account still has no linked Discord (gated, like the web modal). */
    val needsDiscordLink: Boolean get() = loggedIn && user != null && user.discordId.isNullOrBlank()
}

/**
 * Activity-scoped view model: owns auth/session state, the user's tenants and
 * the active selection, and a SINGLE shared SSE connection (mirroring the web
 * client's one EventSource) whose events feed both the live server-status map
 * and the console screen via [liveBus].
 */
class AppViewModel(
    private val session: SessionManager,
    private val auth: AuthRepository,
    private val tenantRepo: TenantRepository,
    private val console: ConsoleRepository,
) : ViewModel() {

    private val _state = MutableStateFlow(AppState())
    val state: StateFlow<AppState> = _state.asStateFlow()

    /** Live run-state per serverId, derived from status + stats events. */
    private val _statuses = MutableStateFlow<Map<String, ServerRunState>>(emptyMap())
    val statuses: StateFlow<Map<String, ServerRunState>> = _statuses.asStateFlow()

    /** Shared bus of raw live updates; the console screen filters by serverId. */
    private val _liveBus = MutableSharedFlow<LiveUpdate>(replay = 0, extraBufferCapacity = 256)
    val liveBus: SharedFlow<LiveUpdate> = _liveBus

    private var liveJob: Job? = null

    init {
        viewModelScope.launch {
            // Wait until persisted session is hydrated, then react to token changes.
            session.loaded.filter { it }.first()
            _state.update { it.copy(dynamicColor = session.dynamicColor.value) }
            session.token.collect { token ->
                if (token.isNullOrEmpty()) onLoggedOut() else onLoggedIn()
            }
        }
    }

    private suspend fun onLoggedIn() {
        val me = auth.me()
        val user = (me as? ApiResult.Success)?.data
        if (me is ApiResult.Failure && me.code == 401) {
            // Stale token — drop it.
            session.clearSession()
            return
        }
        val tenants = (tenantRepo.tenants() as? ApiResult.Success)?.data ?: emptyList()
        val active = session.activeTenantId.value?.takeIf { id -> tenants.any { it.id == id } }
            ?: tenants.firstOrNull()?.id
        if (active != session.activeTenantId.value) session.setActiveTenant(active)
        _state.update {
            it.copy(
                booting = false,
                loggedIn = true,
                user = user,
                tenants = tenants,
                activeTenantId = active,
            )
        }
        loadAccess(active)
        startLive(tenants.map { it.id })
    }

    private fun onLoggedOut() {
        liveJob?.cancel()
        liveJob = null
        _statuses.value = emptyMap()
        _state.update {
            AppState(booting = false, loggedIn = false, dynamicColor = it.dynamicColor)
        }
    }

    private fun loadAccess(tenantId: String?) {
        if (tenantId == null) {
            _state.update { it.copy(access = null) }
            return
        }
        viewModelScope.launch {
            val access = (tenantRepo.access(tenantId) as? ApiResult.Success)?.data
            _state.update { if (it.activeTenantId == tenantId) it.copy(access = access) else it }
        }
    }

    fun selectTenant(tenantId: String) {
        if (tenantId == _state.value.activeTenantId) return
        viewModelScope.launch { session.setActiveTenant(tenantId) }
        _state.update { it.copy(activeTenantId = tenantId, access = null) }
        loadAccess(tenantId)
    }

    fun refreshTenants() {
        viewModelScope.launch {
            val tenants = (tenantRepo.tenants() as? ApiResult.Success)?.data ?: return@launch
            _state.update { it.copy(tenants = tenants) }
        }
    }

    fun refreshUser() {
        viewModelScope.launch {
            val user = (auth.me() as? ApiResult.Success)?.data
            _state.update { it.copy(user = user) }
        }
    }

    /**
     * Re-fetch the current user to see whether they've linked Discord on the website
     * yet (drives the Discord-link gate's refresh button). On failure we keep the
     * existing user so a transient error can't slip the user past the gate.
     */
    fun recheckDiscordLink() {
        if (_state.value.recheckingUser) return
        _state.update { it.copy(recheckingUser = true) }
        viewModelScope.launch {
            val res = auth.me()
            _state.update {
                if (res is ApiResult.Success && res.data != null) {
                    it.copy(user = res.data, recheckingUser = false)
                } else {
                    it.copy(recheckingUser = false)
                }
            }
        }
    }

    fun setDynamicColor(enabled: Boolean) {
        _state.update { it.copy(dynamicColor = enabled) }
        viewModelScope.launch { session.setDynamicColor(enabled) }
    }

    fun logout() {
        viewModelScope.launch { auth.logout() }
    }

    private fun startLive(tenantIds: List<String>) {
        liveJob?.cancel()
        if (tenantIds.isEmpty()) return
        liveJob = viewModelScope.launch {
            console.liveUpdates(tenantIds).collect { state ->
                when (state) {
                    is StreamState.Reconnecting -> _state.update { it.copy(liveConnected = false) }
                    is StreamState.Event -> handleEvent(state.update)
                }
            }
        }
    }

    private suspend fun handleEvent(update: LiveUpdate) {
        when (update) {
            is LiveUpdate.Connected -> _state.update { it.copy(liveConnected = true) }
            is LiveUpdate.Status ->
                _statuses.update { it + (update.serverId to ServerRunState.from(update.status)) }
            is LiveUpdate.Stats ->
                update.stats.state?.let { s ->
                    _statuses.update { it + (update.serverId to ServerRunState.from(s)) }
                }
            else -> {}
        }
        _liveBus.emit(update)
    }
}
