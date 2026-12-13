package altare.console.ui.server

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.automirrored.filled.Send
import androidx.compose.material.icons.filled.Clear
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material.icons.filled.Replay
import androidx.compose.material.icons.filled.Stop
import androidx.compose.material.icons.filled.Warning
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.ScrollableTabRow
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Surface
import androidx.compose.material3.Tab
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.OutlinedTextField
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import altare.console.data.model.AccessInfo
import altare.console.data.model.PowerSignal
import altare.console.data.model.WingsStats
import altare.console.ui.appViewModel
import altare.console.ui.components.MetricStat
import altare.console.ui.components.StatusChip
import altare.console.ui.components.color
import altare.console.ui.theme.ConsoleTextStyle
import altare.console.ui.theme.StatusError
import altare.console.ui.theme.StatusRunning
import altare.console.ui.util.formatBytes
import altare.console.ui.util.formatPercent
import altare.console.ui.util.formatUptime

private enum class ServerTab(val label: String, val permission: String) {
    CONSOLE("Console", "servers:console"),
    FILES("Files", "servers:files"),
    BACKUPS("Backups", "servers:backups"),
    STARTUP("Startup", "servers:startup"),
    ACTIVITY("Activity", "servers:activity"),
    SETTINGS("Settings", "servers:settings"),
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ServerDetailScreen(
    tenantId: String,
    serverId: String,
    access: AccessInfo?,
    onBack: () -> Unit,
) {
    val vm: ServerDetailViewModel = appViewModel(key = "console-$serverId") { c ->
        ServerDetailViewModel(c.consoleRepository, c.serverRepository, c.tenantRepository, tenantId, serverId)
    }
    val ui by vm.ui.collectAsStateWithLifecycle()
    // Prefer access loaded for THIS server's tenant; fall back to the seed passed
    // in at navigation time until it loads.
    val effAccess = ui.access ?: access
    val snackbar = remember { SnackbarHostState() }

    LaunchedEffect(ui.message) {
        ui.message?.let {
            snackbar.showSnackbar(it)
            vm.messageShown()
        }
    }

    val canConsole = effAccess == null || effAccess.has("servers:console")
    val canPower = effAccess == null || effAccess.has("servers:power")
    val tabs = remember(effAccess) {
        ServerTab.entries.filter { effAccess == null || effAccess.has(it.permission) || it == ServerTab.CONSOLE }
    }
    var selectedTab by rememberSaveable { mutableStateOf(0) }
    val tab = tabs.getOrElse(selectedTab) { tabs.first() }

    Scaffold(
        snackbarHost = { SnackbarHost(snackbar) },
        topBar = {
            TopAppBar(
                title = {
                    Column {
                        Text(ui.details?.name ?: "Server", maxLines = 1, fontWeight = FontWeight.SemiBold)
                        ui.details?.ip?.let {
                            Text(it, style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                    }
                },
                navigationIcon = {
                    IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Filled.ArrowBack, "Back") }
                },
                actions = {
                    StatusChip(ui.runState, modifier = Modifier.padding(end = 12.dp))
                },
            )
        },
    ) { padding ->
        Column(Modifier.padding(padding).fillMaxSize()) {
            if (canPower) {
                PowerBar(busy = ui.busySignal, onSignal = vm::power)
            }
            LiveStatsRow(ui.stats)

            ScrollableTabRow(selectedTabIndex = selectedTab.coerceIn(0, tabs.lastIndex), edgePadding = 12.dp) {
                tabs.forEachIndexed { index, t ->
                    Tab(
                        selected = index == selectedTab,
                        onClick = { selectedTab = index },
                        text = { Text(t.label) },
                    )
                }
            }

            Box(Modifier.fillMaxSize()) {
                when (tab) {
                    ServerTab.CONSOLE -> ConsoleTab(ui, ui.connected, canConsole, vm)
                    ServerTab.FILES -> FilesTab(tenantId, serverId, canEdit = effAccess == null || effAccess.has("servers:files"))
                    ServerTab.BACKUPS -> BackupsTab(tenantId, serverId)
                    ServerTab.STARTUP -> StartupTab(tenantId, serverId, canEdit = effAccess == null || effAccess.has("servers:startup"))
                    ServerTab.ACTIVITY -> ActivityTab(tenantId, serverId)
                    ServerTab.SETTINGS -> SettingsTab(
                        tenantId,
                        serverId,
                        canEdit = effAccess == null || effAccess.has("servers:settings"),
                        canDelete = effAccess == null || effAccess.has("servers:delete"),
                        onServerDeleted = onBack,
                    )
                }
            }
        }
    }
}

@Composable
private fun PowerBar(busy: PowerSignal?, onSignal: (PowerSignal) -> Unit) {
    Row(
        Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 8.dp),
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        PowerButton("Start", Icons.Filled.PlayArrow, StatusRunning, busy == PowerSignal.START, { onSignal(PowerSignal.START) }, Modifier.weight(1f))
        PowerButton("Restart", Icons.Filled.Replay, MaterialTheme.colorScheme.primary, busy == PowerSignal.RESTART, { onSignal(PowerSignal.RESTART) }, Modifier.weight(1f))
        PowerButton("Stop", Icons.Filled.Stop, MaterialTheme.colorScheme.secondary, busy == PowerSignal.STOP, { onSignal(PowerSignal.STOP) }, Modifier.weight(1f))
        PowerButton("Kill", Icons.Filled.Warning, StatusError, busy == PowerSignal.KILL, { onSignal(PowerSignal.KILL) }, Modifier.weight(1f))
    }
}

@Composable
private fun PowerButton(
    label: String,
    icon: androidx.compose.ui.graphics.vector.ImageVector,
    tint: androidx.compose.ui.graphics.Color,
    busy: Boolean,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    Surface(
        onClick = onClick,
        enabled = !busy,
        shape = RoundedCornerShape(14.dp),
        color = tint.copy(alpha = 0.14f),
        modifier = modifier,
    ) {
        Column(
            Modifier.padding(vertical = 10.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(3.dp),
        ) {
            Icon(icon, label, tint = tint, modifier = Modifier.size(20.dp))
            Text(label, style = MaterialTheme.typography.labelSmall, color = tint)
        }
    }
}

@Composable
private fun LiveStatsRow(stats: WingsStats?) {
    Row(
        Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 4.dp),
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        MetricStat("CPU", formatPercent(stats?.cpuAbsolute ?: 0.0, 1), Modifier.weight(1f))
        MetricStat(
            "Memory",
            if (stats != null) formatBytes(stats.memoryBytes) else "—",
            Modifier.weight(1f),
        )
        MetricStat(
            "Uptime",
            if (stats != null && stats.uptimeMs > 0) formatUptime(stats.uptimeMs) else "—",
            Modifier.weight(1f),
        )
    }
}

@Composable
private fun ConsoleTab(
    ui: ConsoleUiState,
    liveConnected: Boolean,
    canConsole: Boolean,
    vm: ServerDetailViewModel,
) {
    Column(Modifier.fillMaxSize().padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Box(
                Modifier.size(8.dp).background(
                    if (liveConnected) StatusRunning else MaterialTheme.colorScheme.outline,
                    CircleShape,
                ),
            )
            Text(
                if (liveConnected) "Live" else "Connecting…",
                style = MaterialTheme.typography.labelMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            Box(Modifier.weight(1f))
            TextButton(onClick = vm::clearConsole) {
                Icon(Icons.Filled.Clear, null, Modifier.size(16.dp))
                Text("  Clear")
            }
        }

        ConsoleOutput(ui.lines, Modifier.weight(1f).fillMaxWidth())

        if (canConsole) {
            CommandInput(onSend = vm::sendCommand)
        }
    }
}

@Composable
private fun ConsoleOutput(lines: List<String>, modifier: Modifier = Modifier) {
    val listState = rememberLazyListState()
    LaunchedEffect(lines.size) {
        if (lines.isNotEmpty()) listState.scrollToItem(lines.lastIndex)
    }
    Surface(
        modifier = modifier,
        shape = RoundedCornerShape(14.dp),
        color = MaterialTheme.colorScheme.surfaceContainerHigh,
    ) {
        if (lines.isEmpty()) {
            Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                Text("Waiting for output…", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        } else {
            LazyColumn(
                state = listState,
                modifier = Modifier.fillMaxSize().padding(10.dp),
            ) {
                itemsIndexed(lines) { _, line ->
                    Text(line, style = ConsoleTextStyle, color = MaterialTheme.colorScheme.onSurface)
                }
            }
        }
    }
}

@Composable
private fun CommandInput(onSend: (String) -> Unit) {
    var text by rememberSaveable { mutableStateOf("") }
    val send = {
        if (text.isNotBlank()) {
            onSend(text)
            text = ""
        }
    }
    OutlinedTextField(
        value = text,
        onValueChange = { text = it },
        modifier = Modifier.fillMaxWidth(),
        placeholder = { Text("Enter a command") },
        singleLine = true,
        textStyle = ConsoleTextStyle,
        keyboardOptions = KeyboardOptions(imeAction = androidx.compose.ui.text.input.ImeAction.Send),
        keyboardActions = KeyboardActions(onSend = { send() }),
        trailingIcon = {
            IconButton(onClick = send) {
                Icon(Icons.AutoMirrored.Filled.Send, "Send", tint = MaterialTheme.colorScheme.primary)
            }
        },
    )
}
