package altare.console.ui.server

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import altare.console.data.model.ServerSettings
import altare.console.data.remote.ApiResult
import altare.console.data.repository.ServerRepository
import altare.console.ui.appViewModel
import altare.console.ui.components.FullScreenMessage
import altare.console.ui.components.LoadingScreen
import altare.console.ui.components.PrimaryButton
import altare.console.ui.components.SecondaryButton
import altare.console.ui.components.SectionCard
import altare.console.ui.theme.StatusError

data class SettingsTabUiState(
    val loading: Boolean = true,
    val error: String? = null,
    val settings: ServerSettings? = null,
    val name: String = "",
    val description: String = "",
    val saving: Boolean = false,
    val reinstalling: Boolean = false,
    val deleting: Boolean = false,
    val deleted: Boolean = false,
    val message: String? = null,
)

class SettingsTabViewModel(
    private val serverRepo: ServerRepository,
    private val tenantId: String,
    private val serverId: String,
) : ViewModel() {
    private val _ui = MutableStateFlow(SettingsTabUiState())
    val ui: StateFlow<SettingsTabUiState> = _ui.asStateFlow()

    init {
        load()
    }

    fun load() {
        _ui.update { it.copy(loading = true, error = null) }
        viewModelScope.launch {
            when (val r = serverRepo.settings(tenantId, serverId)) {
                is ApiResult.Success -> _ui.update {
                    it.copy(
                        loading = false,
                        error = null,
                        settings = r.data,
                        name = r.data.name,
                        description = r.data.description,
                    )
                }
                is ApiResult.Failure -> _ui.update { it.copy(loading = false, error = r.message) }
            }
        }
    }

    fun onNameChange(value: String) = _ui.update { it.copy(name = value) }

    fun onDescriptionChange(value: String) = _ui.update { it.copy(description = value) }

    fun save() {
        val state = _ui.value
        if (state.saving) return
        _ui.update { it.copy(saving = true, message = null) }
        viewModelScope.launch {
            when (val r = serverRepo.updateSettings(tenantId, serverId, state.name, state.description)) {
                is ApiResult.Success -> _ui.update {
                    it.copy(
                        saving = false,
                        settings = r.data,
                        name = r.data.name,
                        description = r.data.description,
                        message = "Settings saved",
                    )
                }
                is ApiResult.Failure -> _ui.update { it.copy(saving = false, message = r.message) }
            }
        }
    }

    fun reinstall() {
        if (_ui.value.reinstalling) return
        _ui.update { it.copy(reinstalling = true, message = null) }
        viewModelScope.launch {
            when (val r = serverRepo.reinstall(tenantId, serverId)) {
                is ApiResult.Success -> _ui.update { it.copy(reinstalling = false, message = "Reinstall started") }
                is ApiResult.Failure -> _ui.update { it.copy(reinstalling = false, message = r.message) }
            }
        }
    }

    fun delete() {
        if (_ui.value.deleting) return
        _ui.update { it.copy(deleting = true, message = null) }
        viewModelScope.launch {
            when (val r = serverRepo.delete(tenantId, serverId)) {
                is ApiResult.Success -> _ui.update { it.copy(deleting = false, deleted = true) }
                is ApiResult.Failure -> _ui.update { it.copy(deleting = false, message = r.message) }
            }
        }
    }

    fun messageShown() = _ui.update { it.copy(message = null) }
}

@Composable
fun SettingsTab(
    tenantId: String,
    serverId: String,
    canEdit: Boolean,
    canDelete: Boolean,
    onServerDeleted: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val vm: SettingsTabViewModel = appViewModel(key = "settings-$serverId") { c ->
        SettingsTabViewModel(c.serverRepository, tenantId, serverId)
    }
    val ui by vm.ui.collectAsStateWithLifecycle()
    val snackbar = remember { SnackbarHostState() }

    LaunchedEffect(ui.message) {
        ui.message?.let {
            snackbar.showSnackbar(it)
            vm.messageShown()
        }
    }

    LaunchedEffect(ui.deleted) {
        if (ui.deleted) onServerDeleted()
    }

    var confirmReinstall by remember { mutableStateOf(false) }
    var confirmDelete by remember { mutableStateOf(false) }

    Scaffold(
        modifier = modifier,
        snackbarHost = { SnackbarHost(snackbar) },
    ) { padding ->
        when {
            ui.loading -> LoadingScreen(Modifier.padding(padding))
            ui.settings == null -> FullScreenMessage(
                title = "Couldn't load settings",
                modifier = Modifier.padding(padding),
                subtitle = ui.error,
                actionText = "Retry",
                onAction = vm::load,
            )
            else -> {
                val settings = ui.settings!!
                LazyColumn(
                    modifier = Modifier.fillMaxSize().padding(padding),
                    contentPadding = androidx.compose.foundation.layout.PaddingValues(16.dp),
                    verticalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    item {
                        SectionCard(title = "Server") {
                            OutlinedTextField(
                                value = ui.name,
                                onValueChange = vm::onNameChange,
                                label = { Text("Name") },
                                singleLine = true,
                                enabled = canEdit && !ui.saving,
                                modifier = Modifier.fillMaxWidth(),
                            )
                            OutlinedTextField(
                                value = ui.description,
                                onValueChange = vm::onDescriptionChange,
                                label = { Text("Description") },
                                enabled = canEdit && !ui.saving,
                                minLines = 2,
                                modifier = Modifier.fillMaxWidth(),
                            )
                            if (canEdit) {
                                val dirty = ui.name != settings.name || ui.description != settings.description
                                PrimaryButton(
                                    text = "Save",
                                    onClick = vm::save,
                                    enabled = dirty && ui.name.isNotBlank(),
                                    loading = ui.saving,
                                )
                            }
                        }
                    }

                    item {
                        SectionCard(title = "SFTP") {
                            val sftp = settings.sftp
                            val hostPort = when {
                                sftp.host != null && sftp.port != null -> "${sftp.host}:${sftp.port}"
                                sftp.host != null -> sftp.host
                                else -> "—"
                            }
                            ReadOnlyRow("Host", hostPort ?: "—")
                            ReadOnlyRow("Username", sftp.username ?: "—")
                            ReadOnlyRow("URL", sftp.url ?: "—")
                        }
                    }

                    item {
                        SectionCard(title = "Node") {
                            ReadOnlyRow("Name", settings.node.name ?: "—")
                            ReadOnlyRow("FQDN", settings.node.fqdn ?: "—")
                        }
                    }

                    item {
                        SectionCard(title = "Danger zone") {
                            Text(
                                "Reinstalling wipes and reinstalls the server software. " +
                                    "Deleting removes the server permanently.",
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                            SecondaryButton(
                                text = "Reinstall",
                                onClick = { confirmReinstall = true },
                                enabled = !ui.reinstalling && !ui.deleting,
                                leadingIcon = Icons.Filled.Refresh,
                                modifier = Modifier.fillMaxWidth(),
                            )
                            if (canDelete) {
                                SecondaryButton(
                                    text = "Delete server",
                                    onClick = { confirmDelete = true },
                                    enabled = !ui.deleting && !ui.reinstalling,
                                    leadingIcon = Icons.Filled.Delete,
                                    tint = StatusError,
                                    modifier = Modifier.fillMaxWidth(),
                                )
                            }
                        }
                    }
                }
            }
        }
    }

    if (confirmReinstall) {
        AlertDialog(
            onDismissRequest = { confirmReinstall = false },
            title = { Text("Reinstall server?") },
            text = {
                Text(
                    "This will reinstall the server software. Existing files may be overwritten. " +
                        "This action cannot be undone.",
                )
            },
            confirmButton = {
                TextButton(onClick = {
                    confirmReinstall = false
                    vm.reinstall()
                }) { Text("Reinstall") }
            },
            dismissButton = {
                TextButton(onClick = { confirmReinstall = false }) { Text("Cancel") }
            },
        )
    }

    if (confirmDelete) {
        AlertDialog(
            onDismissRequest = { confirmDelete = false },
            title = { Text("Delete server?") },
            text = {
                Text("This permanently deletes the server and all of its data. This action cannot be undone.")
            },
            confirmButton = {
                TextButton(onClick = {
                    confirmDelete = false
                    vm.delete()
                }) { Text("Delete", color = StatusError) }
            },
            dismissButton = {
                TextButton(onClick = { confirmDelete = false }) { Text("Cancel") }
            },
        )
    }
}

@Composable
private fun ReadOnlyRow(label: String, value: String) {
    Row(
        Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Text(
            label,
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.padding(end = 4.dp),
        )
        Text(
            value,
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurface,
            modifier = Modifier.weight(1f),
        )
    }
}
