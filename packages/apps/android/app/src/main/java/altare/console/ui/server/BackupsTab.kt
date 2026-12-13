package altare.console.ui.server

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Backup
import androidx.compose.material.icons.outlined.Delete
import androidx.compose.material.icons.outlined.Download
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Snackbar
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalUriHandler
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
import altare.console.data.model.Backup
import altare.console.data.remote.ApiResult
import altare.console.data.repository.ServerRepository
import altare.console.ui.appViewModel
import altare.console.ui.components.FullScreenMessage
import altare.console.ui.components.LoadingScreen
import altare.console.ui.components.PrimaryButton
import altare.console.ui.util.formatBytes
import altare.console.ui.util.relativeTime

data class BackupsUiState(
    val loading: Boolean = true,
    val backups: List<Backup> = emptyList(),
    val error: String? = null,
    val creating: Boolean = false,
    val message: String? = null,
    val pendingDelete: Backup? = null,
    val showCreateDialog: Boolean = false,
)

class BackupsViewModel(
    private val servers: ServerRepository,
    private val tenantId: String,
    private val serverId: String,
) : ViewModel() {

    private val _ui = MutableStateFlow(BackupsUiState())
    val ui: StateFlow<BackupsUiState> = _ui.asStateFlow()

    init {
        load()
    }

    fun load() {
        _ui.update { it.copy(loading = true, error = null) }
        viewModelScope.launch {
            when (val r = servers.backups(tenantId, serverId)) {
                is ApiResult.Success -> _ui.update {
                    it.copy(backups = r.data, loading = false, error = null)
                }
                is ApiResult.Failure -> _ui.update {
                    it.copy(loading = false, error = r.message)
                }
            }
        }
    }

    fun showCreateDialog() = _ui.update { it.copy(showCreateDialog = true) }

    fun dismissCreateDialog() = _ui.update { it.copy(showCreateDialog = false) }

    fun createBackup(name: String?) {
        if (_ui.value.creating) return
        _ui.update { it.copy(creating = true, showCreateDialog = false) }
        viewModelScope.launch {
            when (val r = servers.createBackup(tenantId, serverId, name?.takeIf { n -> n.isNotBlank() })) {
                is ApiResult.Success -> {
                    _ui.update { it.copy(creating = false, message = "Backup started") }
                    load()
                }
                is ApiResult.Failure -> _ui.update {
                    it.copy(creating = false, message = r.message)
                }
            }
        }
    }

    fun requestDelete(backup: Backup) = _ui.update { it.copy(pendingDelete = backup) }

    fun dismissDelete() = _ui.update { it.copy(pendingDelete = null) }

    fun confirmDelete() {
        val target = _ui.value.pendingDelete ?: return
        _ui.update { it.copy(pendingDelete = null) }
        viewModelScope.launch {
            when (val r = servers.deleteBackup(tenantId, serverId, target.id)) {
                is ApiResult.Success -> {
                    _ui.update { it.copy(message = "Backup deleted") }
                    load()
                }
                is ApiResult.Failure -> _ui.update { it.copy(message = r.message) }
            }
        }
    }

    /** Resolves a signed download URL and hands it back via [onUrl] for the caller to open. */
    fun download(backup: Backup, onUrl: (String) -> Unit) {
        viewModelScope.launch {
            when (val r = servers.backupDownloadUrl(tenantId, serverId, backup.id)) {
                is ApiResult.Success -> onUrl(r.data.url)
                is ApiResult.Failure -> _ui.update { it.copy(message = r.message) }
            }
        }
    }

    fun messageShown() = _ui.update { it.copy(message = null) }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun BackupsTab(tenantId: String, serverId: String, modifier: Modifier = Modifier) {
    val vm: BackupsViewModel = appViewModel(key = "backups-$serverId") { c ->
        BackupsViewModel(c.serverRepository, tenantId, serverId)
    }
    val ui by vm.ui.collectAsStateWithLifecycle()
    val uriHandler = LocalUriHandler.current

    Box(modifier.fillMaxSize()) {
        when {
            ui.loading && ui.backups.isEmpty() -> LoadingScreen()
            ui.error != null && ui.backups.isEmpty() -> FullScreenMessage(
                title = "Couldn't load backups",
                subtitle = ui.error,
                icon = Icons.Filled.Backup,
                actionText = "Retry",
                onAction = vm::load,
            )
            else -> Column(Modifier.fillMaxSize()) {
                Row(
                    Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 12.dp),
                    horizontalArrangement = Arrangement.End,
                ) {
                    PrimaryButton(
                        text = "Create backup",
                        onClick = vm::showCreateDialog,
                        loading = ui.creating,
                        leadingIcon = Icons.Filled.Add,
                    )
                }

                if (ui.backups.isEmpty()) {
                    FullScreenMessage(
                        title = "No backups yet",
                        subtitle = "Create a backup to capture this server's files.",
                        icon = Icons.Filled.Backup,
                    )
                } else {
                    LazyColumn(
                        modifier = Modifier.fillMaxSize(),
                        contentPadding = PaddingValues(16.dp),
                        verticalArrangement = Arrangement.spacedBy(12.dp),
                    ) {
                        items(ui.backups, key = { it.id }) { backup ->
                            BackupRow(
                                backup = backup,
                                onDownload = { vm.download(backup) { url -> uriHandler.openUri(url) } },
                                onDelete = { vm.requestDelete(backup) },
                            )
                        }
                    }
                }
            }
        }

        ui.message?.let { msg ->
            LaunchedEffect(msg) {
                kotlinx.coroutines.delay(2800)
                vm.messageShown()
            }
            Snackbar(Modifier.align(Alignment.BottomCenter).padding(16.dp)) { Text(msg) }
        }
    }

    if (ui.showCreateDialog) {
        CreateBackupDialog(
            creating = ui.creating,
            onConfirm = vm::createBackup,
            onDismiss = vm::dismissCreateDialog,
        )
    }

    ui.pendingDelete?.let { backup ->
        AlertDialog(
            onDismissRequest = vm::dismissDelete,
            title = { Text("Delete backup?") },
            text = {
                Text(
                    "This permanently removes \"${backup.name.ifBlank { backup.id }}\". " +
                        "This action cannot be undone.",
                )
            },
            confirmButton = {
                TextButton(onClick = vm::confirmDelete) {
                    Text("Delete", color = MaterialTheme.colorScheme.error)
                }
            },
            dismissButton = {
                TextButton(onClick = vm::dismissDelete) { Text("Cancel") }
            },
        )
    }
}

@Composable
private fun BackupRow(
    backup: Backup,
    onDownload: () -> Unit,
    onDelete: () -> Unit,
) {
    Surface(
        modifier = Modifier.fillMaxWidth(),
        shape = RoundedCornerShape(16.dp),
        color = MaterialTheme.colorScheme.surfaceContainer,
    ) {
        Row(
            Modifier.fillMaxWidth().padding(start = 16.dp, top = 12.dp, bottom = 12.dp, end = 4.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Column(
                Modifier.weight(1f),
                verticalArrangement = Arrangement.spacedBy(4.dp),
            ) {
                Text(
                    backup.name.ifBlank { backup.id },
                    style = MaterialTheme.typography.bodyLarge,
                    fontWeight = FontWeight.SemiBold,
                    maxLines = 1,
                )
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    StatusLabel(backup)
                    Text(
                        "·  ${formatBytes(backup.sizeBytes ?: 0)}",
                        style = MaterialTheme.typography.labelMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
                Text(
                    relativeTime(backup.createdAt),
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }

            IconButton(onClick = onDownload, enabled = backup.isComplete) {
                Icon(
                    Icons.Outlined.Download,
                    contentDescription = "Download backup",
                    tint = if (backup.isComplete) {
                        MaterialTheme.colorScheme.primary
                    } else {
                        MaterialTheme.colorScheme.onSurfaceVariant
                    },
                )
            }
            IconButton(onClick = onDelete) {
                Icon(
                    Icons.Outlined.Delete,
                    contentDescription = "Delete backup",
                    tint = MaterialTheme.colorScheme.error,
                )
            }
        }
    }
}

@Composable
private fun StatusLabel(backup: Backup) {
    val color = if (backup.isComplete) {
        MaterialTheme.colorScheme.primary
    } else {
        MaterialTheme.colorScheme.tertiary
    }
    Surface(
        shape = RoundedCornerShape(50),
        color = color.copy(alpha = 0.16f),
    ) {
        Text(
            backup.status.replaceFirstChar { it.uppercase() },
            modifier = Modifier.padding(horizontal = 8.dp, vertical = 2.dp),
            style = MaterialTheme.typography.labelMedium,
            color = color,
        )
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun CreateBackupDialog(
    creating: Boolean,
    onConfirm: (String?) -> Unit,
    onDismiss: () -> Unit,
) {
    var name by remember { mutableStateOf("") }
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("Create backup") },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(
                    "Optionally name this backup. Leave blank to auto-generate.",
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                OutlinedTextField(
                    value = name,
                    onValueChange = { name = it },
                    modifier = Modifier.fillMaxWidth(),
                    label = { Text("Name (optional)") },
                    singleLine = true,
                )
            }
        },
        confirmButton = {
            TextButton(onClick = { onConfirm(name) }, enabled = !creating) {
                Text("Create")
            }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) { Text("Cancel") }
        },
    )
}
