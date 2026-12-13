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
import androidx.compose.material.icons.filled.Save
import androidx.compose.material.icons.outlined.Tune
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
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
import altare.console.data.model.StartupConfig
import altare.console.data.model.StartupVarUpdate
import altare.console.data.model.UpdateStartupRequest
import altare.console.data.remote.ApiResult
import altare.console.data.repository.ServerRepository
import altare.console.ui.appViewModel
import altare.console.ui.components.FullScreenMessage
import altare.console.ui.components.LoadingScreen
import altare.console.ui.components.PrimaryButton
import altare.console.ui.components.SectionCard

data class StartupUiState(
    val loading: Boolean = true,
    val config: StartupConfig? = null,
    /** Live edit buffer keyed by variable.key (prefilled from config values). */
    val edits: Map<String, String> = emptyMap(),
    val saving: Boolean = false,
    val error: String? = null,
    val message: String? = null,
)

class StartupViewModel(
    private val servers: ServerRepository,
    private val tenantId: String,
    private val serverId: String,
) : ViewModel() {

    private val _ui = MutableStateFlow(StartupUiState())
    val ui: StateFlow<StartupUiState> = _ui.asStateFlow()

    init {
        load()
    }

    fun load() {
        _ui.update { it.copy(loading = true, error = null) }
        viewModelScope.launch {
            when (val r = servers.startup(tenantId, serverId)) {
                is ApiResult.Success ->
                    _ui.update {
                        it.copy(
                            loading = false,
                            config = r.data,
                            edits = r.data.variables.associate { v -> v.key to v.value },
                            error = null,
                        )
                    }
                is ApiResult.Failure ->
                    _ui.update { it.copy(loading = false, error = r.message) }
            }
        }
    }

    fun onVariableChanged(key: String, value: String) {
        _ui.update { it.copy(edits = it.edits + (key to value)) }
    }

    fun save() {
        val state = _ui.value
        val config = state.config ?: return
        if (state.saving) return
        // Only submit editable variables, mapping to their current edit buffer value.
        val updates = config.variables
            .filter { it.isEditable }
            .map { StartupVarUpdate(key = it.key, value = state.edits[it.key] ?: it.value) }
        _ui.update { it.copy(saving = true, error = null, message = null) }
        viewModelScope.launch {
            when (val r = servers.updateStartup(tenantId, serverId, UpdateStartupRequest(variables = updates))) {
                is ApiResult.Success ->
                    _ui.update {
                        it.copy(
                            saving = false,
                            config = r.data,
                            edits = r.data.variables.associate { v -> v.key to v.value },
                            message = "Startup variables saved",
                        )
                    }
                is ApiResult.Failure ->
                    _ui.update { it.copy(saving = false, error = r.message) }
            }
        }
    }

    fun messageShown() = _ui.update { it.copy(message = null) }
}

@Composable
fun StartupTab(
    tenantId: String,
    serverId: String,
    canEdit: Boolean,
    modifier: Modifier = Modifier,
) {
    val vm: StartupViewModel = appViewModel(key = "startup-$serverId") { c ->
        StartupViewModel(c.serverRepository, tenantId, serverId)
    }
    val ui by vm.ui.collectAsStateWithLifecycle()
    val snackbar = remember { SnackbarHostState() }

    LaunchedEffect(ui.message) {
        ui.message?.let {
            snackbar.showSnackbar(it)
            vm.messageShown()
        }
    }

    when {
        ui.loading -> LoadingScreen(modifier)
        ui.config == null -> FullScreenMessage(
            title = "Couldn't load startup",
            modifier = modifier,
            subtitle = ui.error,
            icon = Icons.Outlined.Tune,
            actionText = "Retry",
            onAction = vm::load,
        )
        else -> {
            val config = ui.config!!
            androidx.compose.material3.Scaffold(
                modifier = modifier.fillMaxSize(),
                snackbarHost = { SnackbarHost(snackbar) },
                containerColor = MaterialTheme.colorScheme.background,
            ) { inner ->
                LazyColumn(
                    modifier = Modifier.fillMaxSize().padding(inner),
                    contentPadding = PaddingValues(16.dp),
                    verticalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    item {
                        SectionCard(title = "Startup command") {
                            OutlinedTextField(
                                value = config.startup,
                                onValueChange = {},
                                readOnly = true,
                                modifier = Modifier.fillMaxWidth(),
                                minLines = 2,
                                textStyle = MaterialTheme.typography.bodyMedium,
                            )
                        }
                    }

                    item {
                        SectionCard(title = "Docker image") {
                            OutlinedTextField(
                                value = config.dockerImage,
                                onValueChange = {},
                                readOnly = true,
                                singleLine = true,
                                modifier = Modifier.fillMaxWidth(),
                                textStyle = MaterialTheme.typography.bodyMedium,
                            )
                        }
                    }

                    if (config.variables.isEmpty()) {
                        item {
                            SectionCard(title = "Variables") {
                                Text(
                                    text = "This egg has no configurable variables.",
                                    style = MaterialTheme.typography.bodyMedium,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                )
                            }
                        }
                    } else {
                        item {
                            Text(
                                text = "Variables",
                                style = MaterialTheme.typography.titleMedium,
                                fontWeight = FontWeight.SemiBold,
                            )
                        }
                        items(config.variables, key = { it.key }) { variable ->
                            val editable = variable.isEditable && canEdit
                            SectionCard {
                                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                    OutlinedTextField(
                                        value = ui.edits[variable.key] ?: variable.value,
                                        onValueChange = { vm.onVariableChanged(variable.key, it) },
                                        label = { Text(variable.name) },
                                        enabled = editable,
                                        singleLine = true,
                                        modifier = Modifier.fillMaxWidth(),
                                        supportingText = if (variable.description.isNotBlank()) {
                                            { Text(variable.description) }
                                        } else {
                                            null
                                        },
                                    )
                                    if (!editable && canEdit) {
                                        Text(
                                            text = "Read-only",
                                            style = MaterialTheme.typography.labelSmall,
                                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                                        )
                                    }
                                }
                            }
                        }
                    }

                    ui.error?.let { err ->
                        item {
                            Text(
                                text = err,
                                style = MaterialTheme.typography.bodyMedium,
                                color = MaterialTheme.colorScheme.error,
                            )
                        }
                    }

                    if (canEdit && config.variables.any { it.isEditable }) {
                        item {
                            PrimaryButton(
                                text = "Save",
                                onClick = vm::save,
                                modifier = Modifier.fillMaxWidth(),
                                enabled = !ui.saving,
                                loading = ui.saving,
                                leadingIcon = Icons.Filled.Save,
                            )
                        }
                    }
                }
            }
        }
    }
}
