package altare.console.ui.servers

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import altare.console.data.model.ServerSummary
import altare.console.data.remote.ApiResult
import altare.console.data.repository.ServerRepository

data class ServersUiState(
    val loading: Boolean = true,
    val refreshing: Boolean = false,
    val servers: List<ServerSummary> = emptyList(),
    val error: String? = null,
)

class ServersViewModel(
    private val repo: ServerRepository,
    private val tenantId: String,
) : ViewModel() {

    private val _ui = MutableStateFlow(ServersUiState())
    val ui: StateFlow<ServersUiState> = _ui.asStateFlow()

    init {
        load()
    }

    fun load(isRefresh: Boolean = false) {
        _ui.update { it.copy(loading = !isRefresh && it.servers.isEmpty(), refreshing = isRefresh, error = null) }
        viewModelScope.launch {
            when (val result = repo.list(tenantId)) {
                is ApiResult.Success ->
                    _ui.update { it.copy(loading = false, refreshing = false, servers = result.data, error = null) }
                is ApiResult.Failure ->
                    _ui.update { it.copy(loading = false, refreshing = false, error = result.message) }
            }
        }
    }
}
