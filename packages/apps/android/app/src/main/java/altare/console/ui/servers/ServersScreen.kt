package altare.console.ui.servers

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Dns
import androidx.compose.material.icons.filled.Memory
import androidx.compose.material.icons.filled.Storage
import androidx.compose.material.icons.outlined.Bolt
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import altare.console.data.model.ServerRunState
import altare.console.data.model.ServerSummary
import altare.console.ui.appViewModel
import altare.console.ui.components.FullScreenMessage
import altare.console.ui.components.LoadingScreen
import altare.console.ui.components.StatusChip
import altare.console.ui.util.formatMegabytes

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ServersScreen(
    tenantId: String,
    statuses: Map<String, ServerRunState>,
    onOpenServer: (ServerSummary) -> Unit,
    modifier: Modifier = Modifier,
) {
    val vm: ServersViewModel = appViewModel(key = "servers-$tenantId") { c ->
        ServersViewModel(c.serverRepository, tenantId)
    }
    val ui by vm.ui.collectAsStateWithLifecycle()

    Box(modifier.fillMaxSize()) {
        when {
            ui.loading -> LoadingScreen()
            ui.error != null && ui.servers.isEmpty() -> FullScreenMessage(
                title = "Couldn't load servers",
                subtitle = ui.error,
                icon = Icons.Filled.Dns,
                actionText = "Retry",
                onAction = { vm.load() },
            )
            ui.servers.isEmpty() -> FullScreenMessage(
                title = "No servers yet",
                subtitle = "Servers in this team will appear here.",
                icon = Icons.Filled.Dns,
                actionText = "Refresh",
                onAction = { vm.load() },
            )
            else -> PullToRefreshBox(
                isRefreshing = ui.refreshing,
                onRefresh = { vm.load(isRefresh = true) },
                modifier = Modifier.fillMaxSize(),
            ) {
                LazyColumn(
                    modifier = Modifier.fillMaxSize(),
                    contentPadding = androidx.compose.foundation.layout.PaddingValues(16.dp),
                    verticalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    items(ui.servers, key = { it.id }) { server ->
                        ServerCard(
                            server = server,
                            state = statuses[server.id] ?: ServerRunState.UNKNOWN,
                            onClick = { onOpenServer(server) },
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun ServerCard(server: ServerSummary, state: ServerRunState, onClick: () -> Unit) {
    Surface(
        shape = RoundedCornerShape(20.dp),
        color = MaterialTheme.colorScheme.surfaceContainer,
        modifier = Modifier.fillMaxWidth().clickable(onClick = onClick),
    ) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Row(
                Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(
                    server.name,
                    style = MaterialTheme.typography.titleMedium,
                    fontWeight = FontWeight.SemiBold,
                )
                StatusChip(state)
            }
            Row(horizontalArrangement = Arrangement.spacedBy(16.dp)) {
                Spec(Icons.Filled.Memory, formatMegabytes(server.memoryMb))
                Spec(Icons.Filled.Storage, formatMegabytes(server.diskMb))
                Spec(Icons.Outlined.Bolt, "${server.cpuPercent}%")
            }
        }
    }
}

@Composable
private fun Spec(icon: androidx.compose.ui.graphics.vector.ImageVector, text: String) {
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(5.dp)) {
        Icon(icon, null, modifier = Modifier.size(16.dp), tint = MaterialTheme.colorScheme.onSurfaceVariant)
        Text(text, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
}
