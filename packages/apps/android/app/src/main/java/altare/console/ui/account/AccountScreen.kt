package altare.console.ui.account

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowRight
import androidx.compose.material.icons.automirrored.filled.Logout
import androidx.compose.material.icons.filled.Bolt
import androidx.compose.material.icons.filled.Dns
import androidx.compose.material.icons.filled.Group
import androidx.compose.material.icons.filled.History
import androidx.compose.material.icons.filled.Memory
import androidx.compose.material.icons.filled.Storage
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Icon
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import altare.console.data.model.TenantResources
import altare.console.data.model.UserProfile
import altare.console.data.remote.ApiResult
import altare.console.data.repository.AuthRepository
import altare.console.data.repository.TenantRepository
import altare.console.ui.appViewModel
import altare.console.ui.components.Avatar
import altare.console.ui.components.PrimaryButton
import altare.console.ui.components.SecondaryButton
import altare.console.ui.components.SectionCard
import altare.console.ui.util.formatMegabytes

data class AccountUiState(
    val savingAccount: Boolean = false,
    val accountMessage: String? = null,
    val savingPassword: Boolean = false,
    val passwordMessage: String? = null,
    val resources: TenantResources? = null,
)

class AccountViewModel(
    private val authRepo: AuthRepository,
    private val tenantRepo: TenantRepository,
    private val tenantId: String?,
) : ViewModel() {

    private val _ui = MutableStateFlow(AccountUiState())
    val ui: StateFlow<AccountUiState> = _ui.asStateFlow()

    init {
        loadResources()
    }

    private fun loadResources() {
        val tid = tenantId ?: return
        viewModelScope.launch {
            when (val r = tenantRepo.resources(tid)) {
                is ApiResult.Success -> _ui.update { it.copy(resources = r.data) }
                is ApiResult.Failure -> Unit
            }
        }
    }

    fun updateAccount(email: String?, username: String?) {
        _ui.update { it.copy(savingAccount = true, accountMessage = null) }
        viewModelScope.launch {
            when (val r = authRepo.updateAccount(email, username)) {
                is ApiResult.Success -> _ui.update {
                    it.copy(savingAccount = false, accountMessage = "Account updated.")
                }
                is ApiResult.Failure -> _ui.update {
                    it.copy(savingAccount = false, accountMessage = r.message)
                }
            }
        }
    }

    fun changePassword(current: String, new: String) {
        _ui.update { it.copy(savingPassword = true, passwordMessage = null) }
        viewModelScope.launch {
            when (val r = authRepo.changePassword(current, new)) {
                is ApiResult.Success -> _ui.update {
                    it.copy(savingPassword = false, passwordMessage = "Password changed.")
                }
                is ApiResult.Failure -> _ui.update {
                    it.copy(savingPassword = false, passwordMessage = r.message)
                }
            }
        }
    }
}

@Composable
fun AccountScreen(
    user: UserProfile?,
    tenantId: String?,
    dynamicColor: Boolean,
    onToggleDynamicColor: (Boolean) -> Unit,
    onOpenSessions: () -> Unit,
    onOpenTeam: () -> Unit,
    onLogout: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val vm: AccountViewModel = appViewModel(key = "account-${user?.id ?: "anon"}-${tenantId ?: "none"}") { c ->
        AccountViewModel(c.authRepository, c.tenantRepository, tenantId)
    }
    val ui by vm.ui.collectAsStateWithLifecycle()

    var email by remember(user?.id) { mutableStateOf(user?.email.orEmpty()) }
    var username by remember(user?.id) { mutableStateOf(user?.username.orEmpty()) }
    var currentPassword by remember(user?.id) { mutableStateOf("") }
    var newPassword by remember(user?.id) { mutableStateOf("") }
    var showLogoutDialog by remember { mutableStateOf(false) }

    val canChangePassword = user?.hasPassword != false

    Column(
        modifier = modifier
            .fillMaxWidth()
            .verticalScroll(rememberScrollState())
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        // Profile header
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(16.dp),
        ) {
            Avatar(user?.avatarUrl, user?.displayName ?: "?", sizeDp = 64)
            Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(
                    user?.displayName ?: "Unknown",
                    style = MaterialTheme.typography.titleLarge,
                )
                if (!user?.email.isNullOrBlank()) {
                    Text(
                        user.email!!,
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
                if (user?.isAdmin == true) {
                    Spacer(Modifier.height(2.dp))
                    Surface(
                        shape = RoundedCornerShape(50),
                        color = MaterialTheme.colorScheme.primaryContainer,
                    ) {
                        Text(
                            "Admin",
                            modifier = Modifier.padding(horizontal = 10.dp, vertical = 4.dp),
                            style = MaterialTheme.typography.labelMedium,
                            color = MaterialTheme.colorScheme.onPrimaryContainer,
                        )
                    }
                }
            }
        }

        // Resources (used / total for the active team — mirrors the dashboard cards)
        ui.resources?.let { res ->
            SectionCard(title = "Resources") {
                ResourceRow(
                    icon = Icons.Filled.Memory,
                    label = "Memory",
                    used = res.used.memoryMb,
                    total = res.pkg.memoryMb + res.extra.memoryMb,
                    render = { formatMegabytes(it) },
                )
                ResourceRow(
                    icon = Icons.Filled.Storage,
                    label = "Disk",
                    used = res.used.diskMb,
                    total = res.pkg.diskMb + res.extra.diskMb,
                    render = { formatMegabytes(it) },
                )
                ResourceRow(
                    icon = Icons.Filled.Bolt,
                    label = "CPU",
                    used = res.used.cpuPercent,
                    total = res.pkg.cpuPercent + res.extra.cpuPercent,
                    render = { "$it%" },
                )
                ResourceRow(
                    icon = Icons.Filled.Dns,
                    label = "Servers",
                    used = res.used.servers,
                    total = res.pkg.serverSlots + res.extra.serverSlots,
                    render = { it.toString() },
                )
            }
        }

        // Account details
        SectionCard(title = "Account details") {
            OutlinedTextField(
                value = email,
                onValueChange = { email = it },
                label = { Text("Email") },
                singleLine = true,
                modifier = Modifier.fillMaxWidth(),
            )
            OutlinedTextField(
                value = username,
                onValueChange = { username = it },
                label = { Text("Username") },
                singleLine = true,
                modifier = Modifier.fillMaxWidth(),
            )
            ui.accountMessage?.let {
                Text(it, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            PrimaryButton(
                text = "Save",
                onClick = {
                    vm.updateAccount(
                        email = email.trim().takeIf { it.isNotBlank() },
                        username = username.trim().takeIf { it.isNotBlank() },
                    )
                },
                modifier = Modifier.fillMaxWidth(),
                loading = ui.savingAccount,
            )
        }

        // Change password
        SectionCard(title = "Change password") {
            if (!canChangePassword) {
                Text(
                    "Your account uses a linked login and has no password set.",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
            OutlinedTextField(
                value = currentPassword,
                onValueChange = { currentPassword = it },
                label = { Text("Current password") },
                singleLine = true,
                enabled = canChangePassword,
                visualTransformation = PasswordVisualTransformation(),
                modifier = Modifier.fillMaxWidth(),
            )
            OutlinedTextField(
                value = newPassword,
                onValueChange = { newPassword = it },
                label = { Text("New password") },
                singleLine = true,
                enabled = canChangePassword,
                visualTransformation = PasswordVisualTransformation(),
                modifier = Modifier.fillMaxWidth(),
            )
            ui.passwordMessage?.let {
                Text(it, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            PrimaryButton(
                text = "Save",
                onClick = {
                    vm.changePassword(currentPassword, newPassword)
                    currentPassword = ""
                    newPassword = ""
                },
                modifier = Modifier.fillMaxWidth(),
                enabled = canChangePassword &&
                    currentPassword.isNotBlank() &&
                    newPassword.isNotBlank(),
                loading = ui.savingPassword,
            )
        }

        // Appearance
        SectionCard(title = "Appearance") {
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                Column(Modifier.weight(1f)) {
                    Text("Material You dynamic color", style = MaterialTheme.typography.bodyLarge)
                    Text(
                        "Use colors from your wallpaper",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
                Switch(checked = dynamicColor, onCheckedChange = onToggleDynamicColor)
            }
        }

        // Navigation rows
        SectionCard {
            NavigationRow(
                icon = Icons.Filled.History,
                title = "Active sessions",
                onClick = onOpenSessions,
            )
            NavigationRow(
                icon = Icons.Filled.Group,
                title = "Team & roles",
                onClick = onOpenTeam,
            )
        }

        // Sign out
        SecondaryButton(
            text = "Sign out",
            onClick = { showLogoutDialog = true },
            modifier = Modifier.fillMaxWidth(),
            leadingIcon = Icons.AutoMirrored.Filled.Logout,
            tint = MaterialTheme.colorScheme.error,
        )
    }

    if (showLogoutDialog) {
        AlertDialog(
            onDismissRequest = { showLogoutDialog = false },
            title = { Text("Sign out") },
            text = { Text("Are you sure you want to sign out of your account?") },
            confirmButton = {
                TextButton(onClick = {
                    showLogoutDialog = false
                    onLogout()
                }) { Text("Sign out") }
            },
            dismissButton = {
                TextButton(onClick = { showLogoutDialog = false }) { Text("Cancel") }
            },
        )
    }
}

@Composable
private fun ResourceRow(
    icon: ImageVector,
    label: String,
    used: Int,
    total: Int,
    render: (Int) -> String,
) {
    val fraction = if (total > 0) (used.toFloat() / total.toFloat()).coerceIn(0f, 1f) else 0f
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Icon(
                icon,
                contentDescription = null,
                tint = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.size(18.dp),
            )
            Text(label, style = MaterialTheme.typography.bodyMedium, modifier = Modifier.weight(1f))
            Text(
                "${render(used)} / ${render(total)}",
                style = MaterialTheme.typography.labelLarge,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
        LinearProgressIndicator(
            progress = { fraction },
            modifier = Modifier.fillMaxWidth(),
        )
    }
}

@Composable
private fun NavigationRow(
    icon: ImageVector,
    title: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    Surface(
        onClick = onClick,
        modifier = modifier.fillMaxWidth(),
        color = MaterialTheme.colorScheme.surfaceContainerHigh,
        shape = RoundedCornerShape(14.dp),
    ) {
        Row(
            modifier = Modifier.padding(horizontal = 14.dp, vertical = 14.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Icon(icon, contentDescription = null, tint = MaterialTheme.colorScheme.onSurfaceVariant)
            Text(title, style = MaterialTheme.typography.bodyLarge, modifier = Modifier.weight(1f))
            Icon(
                Icons.AutoMirrored.Filled.KeyboardArrowRight,
                contentDescription = null,
                modifier = Modifier.size(20.dp),
                tint = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
    }
}
