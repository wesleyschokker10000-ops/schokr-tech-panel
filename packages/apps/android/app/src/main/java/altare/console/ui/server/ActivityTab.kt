package altare.console.ui.server

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.History
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import altare.console.data.model.ActivityEntry
import altare.console.data.remote.ApiResult
import altare.console.data.repository.ServerRepository
import altare.console.ui.appViewModel
import altare.console.ui.components.FullScreenMessage
import altare.console.ui.components.LoadingScreen
import altare.console.ui.components.SectionCard
import altare.console.ui.util.relativeTime

data class ActivityUiState(
    val loading: Boolean = true,
    val entries: List<ActivityEntry> = emptyList(),
    val error: String? = null,
)

class ActivityViewModel(
    private val servers: ServerRepository,
    private val tenantId: String,
    private val serverId: String,
) : ViewModel() {

    private val _ui = MutableStateFlow(ActivityUiState())
    val ui: StateFlow<ActivityUiState> = _ui.asStateFlow()

    init {
        load()
    }

    fun load() {
        _ui.update { it.copy(loading = true, error = null) }
        viewModelScope.launch {
            when (val r = servers.activity(tenantId, serverId)) {
                is ApiResult.Success -> _ui.update {
                    it.copy(entries = r.data, loading = false, error = null)
                }
                is ApiResult.Failure -> _ui.update {
                    it.copy(loading = false, error = r.message)
                }
            }
        }
    }
}

@Composable
fun ActivityTab(
    tenantId: String,
    serverId: String,
    modifier: Modifier = Modifier,
) {
    val vm: ActivityViewModel = appViewModel(key = "activity-$serverId") { c ->
        ActivityViewModel(c.serverRepository, tenantId, serverId)
    }
    val ui by vm.ui.collectAsStateWithLifecycle()

    when {
        ui.loading -> LoadingScreen(modifier = modifier.fillMaxSize())
        ui.error != null -> FullScreenMessage(
            title = "Couldn't load activity",
            modifier = modifier.fillMaxSize(),
            subtitle = ui.error,
            icon = Icons.Outlined.History,
            actionText = "Retry",
            onAction = vm::load,
        )
        ui.entries.isEmpty() -> FullScreenMessage(
            title = "No activity yet",
            modifier = modifier.fillMaxSize(),
            subtitle = "Actions on this server will appear here.",
            icon = Icons.Outlined.History,
            actionText = "Refresh",
            onAction = vm::load,
        )
        else -> LazyColumn(
            modifier = modifier.fillMaxSize(),
            contentPadding = PaddingValues(16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            items(ui.entries, key = { it.uuid }) { entry ->
                ActivityRow(entry)
            }
        }
    }
}

@Composable
private fun ActivityRow(entry: ActivityEntry) {
    SectionCard(modifier = Modifier.fillMaxWidth()) {
        Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Text(
                text = entry.action,
                style = MaterialTheme.typography.titleSmall,
                fontWeight = FontWeight.Bold,
            )
            if (entry.description.isNotBlank()) {
                Text(
                    text = entry.description,
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
            val meta = buildList {
                entry.ip?.takeIf { it.isNotBlank() }?.let { add(it) }
                add(relativeTime(entry.occurredAt))
            }.joinToString(" · ")
            Text(
                text = meta,
                style = MaterialTheme.typography.labelSmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
    }
}
