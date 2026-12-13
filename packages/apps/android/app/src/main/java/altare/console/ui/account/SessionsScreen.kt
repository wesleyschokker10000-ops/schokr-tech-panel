package altare.console.ui.account

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.automirrored.filled.Logout
import androidx.compose.material.icons.filled.Devices
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.AssistChip
import androidx.compose.material3.AssistChipDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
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
import altare.console.data.model.SessionEntry
import altare.console.data.remote.ApiResult
import altare.console.data.repository.AuthRepository
import altare.console.ui.appViewModel
import altare.console.ui.components.FullScreenMessage
import altare.console.ui.components.LoadingScreen
import altare.console.ui.components.PrimaryButton
import altare.console.ui.components.SecondaryButton
import altare.console.ui.util.relativeTime

data class SessionsUiState(
    val loading: Boolean = true,
    val sessions: List<SessionEntry> = emptyList(),
    val error: String? = null,
    val revokingId: String? = null,
    val message: String? = null,
)

class SessionsViewModel(
    private val repo: AuthRepository,
) : ViewModel() {

    private val _ui = MutableStateFlow(SessionsUiState())
    val ui: StateFlow<SessionsUiState> = _ui.asStateFlow()

    init {
        load()
    }

    fun load() {
        _ui.update { it.copy(loading = it.sessions.isEmpty(), error = null) }
        viewModelScope.launch {
            when (val r = repo.sessions()) {
                is ApiResult.Success ->
                    _ui.update { it.copy(loading = false, sessions = r.data.items, error = null) }
                is ApiResult.Failure ->
                    _ui.update { it.copy(loading = false, error = r.message) }
            }
        }
    }

    fun revoke(id: String) {
        _ui.update { it.copy(revokingId = id) }
        viewModelScope.launch {
            when (val r = repo.revokeSession(id)) {
                is ApiResult.Success -> {
                    _ui.update { it.copy(revokingId = null, message = "Session revoked") }
                    load()
                }
                is ApiResult.Failure ->
                    _ui.update { it.copy(revokingId = null, message = r.message) }
            }
        }
    }

    fun clearMessage() = _ui.update { it.copy(message = null) }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun SessionsScreen(
    onBack: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val vm: SessionsViewModel = appViewModel(key = "sessions") { c ->
        SessionsViewModel(c.authRepository)
    }
    val ui by vm.ui.collectAsStateWithLifecycle()
    var confirmRevoke by remember { mutableStateOf<SessionEntry?>(null) }

    LaunchedEffect(ui.message) {
        if (ui.message != null) {
            kotlinx.coroutines.delay(3000)
            vm.clearMessage()
        }
    }

    Scaffold(
        modifier = modifier,
        topBar = {
            TopAppBar(
                title = { Text("Active sessions") },
                navigationIcon = {
                    IconButton(onClick = onBack) {
                        Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back")
                    }
                },
            )
        },
    ) { padding ->
        Box(
            Modifier
                .fillMaxSize()
                .padding(padding),
        ) {
            when {
                ui.loading -> LoadingScreen()
                ui.error != null && ui.sessions.isEmpty() -> FullScreenMessage(
                    title = "Couldn't load sessions",
                    subtitle = ui.error,
                    icon = Icons.Filled.Devices,
                    actionText = "Retry",
                    onAction = { vm.load() },
                )
                ui.sessions.isEmpty() -> FullScreenMessage(
                    title = "No active sessions",
                    subtitle = "Sessions you sign in with will appear here.",
                    icon = Icons.Filled.Devices,
                    actionText = "Refresh",
                    onAction = { vm.load() },
                )
                else -> LazyColumn(
                    modifier = Modifier.fillMaxSize(),
                    contentPadding = PaddingValues(16.dp),
                    verticalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    items(ui.sessions, key = { it.id }) { session ->
                        SessionCard(
                            session = session,
                            revoking = ui.revokingId == session.id,
                            onRevoke = { confirmRevoke = session },
                        )
                    }
                }
            }

            ui.message?.let { msg ->
                androidx.compose.material3.Snackbar(
                    modifier = Modifier
                        .align(Alignment.BottomCenter)
                        .padding(16.dp),
                    action = {
                        TextButton(onClick = { vm.clearMessage() }) { Text("Dismiss") }
                    },
                ) { Text(msg) }
            }
        }
    }

    confirmRevoke?.let { target ->
        AlertDialog(
            onDismissRequest = { confirmRevoke = null },
            title = { Text("Revoke session?") },
            text = {
                Text("This will sign out the device using this session: ${target.userAgent ?: "Unknown device"}.")
            },
            confirmButton = {
                TextButton(onClick = {
                    vm.revoke(target.id)
                    confirmRevoke = null
                }) { Text("Revoke") }
            },
            dismissButton = {
                TextButton(onClick = { confirmRevoke = null }) { Text("Cancel") }
            },
        )
    }
}

@Composable
private fun SessionCard(
    session: SessionEntry,
    revoking: Boolean,
    onRevoke: () -> Unit,
) {
    Surface(
        shape = RoundedCornerShape(20.dp),
        color = MaterialTheme.colorScheme.surfaceContainer,
        modifier = Modifier.fillMaxWidth(),
    ) {
        Row(
            Modifier
                .fillMaxWidth()
                .padding(16.dp),
            horizontalArrangement = Arrangement.spacedBy(12.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Column(
                Modifier.weight(1f),
                verticalArrangement = Arrangement.spacedBy(4.dp),
            ) {
                Text(
                    session.userAgent ?: "Unknown device",
                    style = MaterialTheme.typography.titleMedium,
                    fontWeight = FontWeight.SemiBold,
                )
                session.ip?.let {
                    Text(
                        it,
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
                Text(
                    relativeTime(session.createdAt),
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                if (session.isCurrent) {
                    AssistChip(
                        onClick = {},
                        enabled = false,
                        label = { Text("This device") },
                        colors = AssistChipDefaults.assistChipColors(
                            disabledLabelColor = MaterialTheme.colorScheme.primary,
                        ),
                    )
                }
            }
            if (!session.isCurrent) {
                IconButton(onClick = onRevoke, enabled = !revoking) {
                    Icon(
                        Icons.AutoMirrored.Filled.Logout,
                        contentDescription = "Revoke session",
                        tint = MaterialTheme.colorScheme.error,
                    )
                }
            }
        }
    }
}
