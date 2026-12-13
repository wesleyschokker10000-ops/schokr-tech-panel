package altare.console.ui.team

import androidx.compose.foundation.clickable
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
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material.icons.filled.Group
import androidx.compose.material.icons.filled.MoreVert
import androidx.compose.material.icons.filled.Shield
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ExposedDropdownMenuBox
import androidx.compose.material3.ExposedDropdownMenuDefaults
import androidx.compose.material3.FloatingActionButton
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Surface
import androidx.compose.material3.Tab
import androidx.compose.material3.TabRow
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TextField
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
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
import altare.console.data.model.TenantMember
import altare.console.data.model.TenantRole
import altare.console.data.remote.ApiResult
import altare.console.data.repository.TenantRepository
import altare.console.ui.appViewModel
import altare.console.ui.components.Avatar
import altare.console.ui.components.FullScreenMessage
import altare.console.ui.components.LoadingScreen

data class TeamUiState(
    val loading: Boolean = true,
    val error: String? = null,
    val members: List<TenantMember> = emptyList(),
    val roles: List<TenantRole> = emptyList(),
    val busy: Boolean = false,
    val message: String? = null,
)

class TeamViewModel(
    private val repo: TenantRepository,
    private val tenantId: String,
) : ViewModel() {
    private val _ui = MutableStateFlow(TeamUiState())
    val ui: StateFlow<TeamUiState> = _ui.asStateFlow()

    init {
        load()
    }

    fun load() {
        _ui.update { it.copy(loading = true, error = null) }
        viewModelScope.launch {
            when (val members = repo.members(tenantId)) {
                is ApiResult.Success -> when (val roles = repo.roles(tenantId)) {
                    is ApiResult.Success -> _ui.update {
                        it.copy(
                            loading = false,
                            error = null,
                            members = members.data,
                            roles = roles.data,
                        )
                    }
                    is ApiResult.Failure -> _ui.update {
                        it.copy(loading = false, error = roles.message)
                    }
                }
                is ApiResult.Failure -> _ui.update {
                    it.copy(loading = false, error = members.message)
                }
            }
        }
    }

    fun addMember(email: String, role: String?) {
        if (email.isBlank()) return
        _ui.update { it.copy(busy = true) }
        viewModelScope.launch {
            when (val r = repo.addMember(tenantId, email.trim(), role)) {
                is ApiResult.Success -> {
                    _ui.update { it.copy(busy = false, message = "Member added") }
                    load()
                }
                is ApiResult.Failure -> _ui.update { it.copy(busy = false, message = r.message) }
            }
        }
    }

    fun removeMember(userId: String) {
        _ui.update { it.copy(busy = true) }
        viewModelScope.launch {
            when (val r = repo.removeMember(tenantId, userId)) {
                is ApiResult.Success -> {
                    _ui.update { it.copy(busy = false, message = "Member removed") }
                    load()
                }
                is ApiResult.Failure -> _ui.update { it.copy(busy = false, message = r.message) }
            }
        }
    }

    fun assignRole(userId: String, role: String) {
        _ui.update { it.copy(busy = true) }
        viewModelScope.launch {
            when (val r = repo.assignRole(tenantId, userId, role)) {
                is ApiResult.Success -> {
                    _ui.update { it.copy(busy = false, message = "Role updated") }
                    load()
                }
                is ApiResult.Failure -> _ui.update { it.copy(busy = false, message = r.message) }
            }
        }
    }

    fun deleteRole(roleId: String) {
        _ui.update { it.copy(busy = true) }
        viewModelScope.launch {
            when (val r = repo.deleteRole(tenantId, roleId)) {
                is ApiResult.Success -> {
                    _ui.update { it.copy(busy = false, message = "Role deleted") }
                    load()
                }
                is ApiResult.Failure -> _ui.update { it.copy(busy = false, message = r.message) }
            }
        }
    }

    fun consumeMessage() {
        _ui.update { it.copy(message = null) }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun TeamScreen(
    tenantId: String,
    onBack: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val vm: TeamViewModel = appViewModel(key = "team-$tenantId") { c ->
        TeamViewModel(c.tenantRepository, tenantId)
    }
    val ui by vm.ui.collectAsStateWithLifecycle()
    val snackbar = remember { SnackbarHostState() }

    var selectedTab by rememberSaveable { mutableStateOf(0) }
    var showAddDialog by remember { mutableStateOf(false) }
    var memberToRemove by remember { mutableStateOf<TenantMember?>(null) }
    var memberToReassign by remember { mutableStateOf<TenantMember?>(null) }
    var roleToDelete by remember { mutableStateOf<TenantRole?>(null) }

    androidx.compose.runtime.LaunchedEffect(ui.message) {
        ui.message?.let {
            snackbar.showSnackbar(it)
            vm.consumeMessage()
        }
    }

    Scaffold(
        modifier = modifier,
        snackbarHost = { SnackbarHost(snackbar) },
        topBar = {
            TopAppBar(
                title = { Text("Team", fontWeight = FontWeight.SemiBold) },
                navigationIcon = {
                    IconButton(onClick = onBack) {
                        Icon(Icons.AutoMirrored.Filled.ArrowBack, "Back")
                    }
                },
            )
        },
        floatingActionButton = {
            if (selectedTab == 0 && !ui.loading && ui.error == null) {
                FloatingActionButton(onClick = { showAddDialog = true }) {
                    Icon(Icons.Filled.Add, "Add member")
                }
            }
        },
    ) { padding ->
        Column(Modifier.padding(padding).fillMaxSize()) {
            TabRow(selectedTabIndex = selectedTab) {
                Tab(
                    selected = selectedTab == 0,
                    onClick = { selectedTab = 0 },
                    text = { Text("Members") },
                )
                Tab(
                    selected = selectedTab == 1,
                    onClick = { selectedTab = 1 },
                    text = { Text("Roles") },
                )
            }

            Box(Modifier.fillMaxSize()) {
                when {
                    ui.loading -> LoadingScreen()
                    ui.error != null -> FullScreenMessage(
                        title = "Couldn't load team",
                        subtitle = ui.error,
                        icon = Icons.Filled.Group,
                        actionText = "Retry",
                        onAction = { vm.load() },
                    )
                    selectedTab == 0 -> MembersTab(
                        members = ui.members,
                        onChangeRole = { memberToReassign = it },
                        onRemove = { memberToRemove = it },
                    )
                    else -> RolesTab(
                        roles = ui.roles,
                        onDelete = { roleToDelete = it },
                    )
                }
            }
        }
    }

    if (showAddDialog) {
        AddMemberDialog(
            roles = ui.roles,
            busy = ui.busy,
            onDismiss = { showAddDialog = false },
            onConfirm = { email, role ->
                showAddDialog = false
                vm.addMember(email, role)
            },
        )
    }

    memberToReassign?.let { member ->
        ChangeRoleDialog(
            member = member,
            roles = ui.roles,
            onDismiss = { memberToReassign = null },
            onConfirm = { role ->
                memberToReassign = null
                vm.assignRole(member.userId, role)
            },
        )
    }

    memberToRemove?.let { member ->
        ConfirmDialog(
            title = "Remove member",
            text = "Remove ${member.displayName} from this team?",
            confirmText = "Remove",
            onDismiss = { memberToRemove = null },
            onConfirm = {
                memberToRemove = null
                vm.removeMember(member.userId)
            },
        )
    }

    roleToDelete?.let { role ->
        ConfirmDialog(
            title = "Delete role",
            text = "Delete the role \"${role.name}\"? Members with this role will fall back to defaults.",
            confirmText = "Delete",
            onDismiss = { roleToDelete = null },
            onConfirm = {
                roleToDelete = null
                vm.deleteRole(role.id)
            },
        )
    }
}

@Composable
private fun MembersTab(
    members: List<TenantMember>,
    onChangeRole: (TenantMember) -> Unit,
    onRemove: (TenantMember) -> Unit,
) {
    if (members.isEmpty()) {
        FullScreenMessage(
            title = "No members",
            subtitle = "Invite teammates to collaborate on this team.",
            icon = Icons.Filled.Group,
        )
        return
    }
    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        items(members, key = { it.userId }) { member ->
            MemberCard(
                member = member,
                onChangeRole = { onChangeRole(member) },
                onRemove = { onRemove(member) },
            )
        }
    }
}

@Composable
private fun MemberCard(
    member: TenantMember,
    onChangeRole: () -> Unit,
    onRemove: () -> Unit,
) {
    val isOwner = member.role.equals("owner", ignoreCase = true)
    var menuOpen by remember { mutableStateOf(false) }
    Surface(
        shape = RoundedCornerShape(20.dp),
        color = MaterialTheme.colorScheme.surfaceContainer,
        modifier = Modifier.fillMaxWidth(),
    ) {
        Row(
            Modifier.fillMaxWidth().padding(16.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Avatar(url = member.avatarUrl, name = member.displayName)
            Column(Modifier.weight(1f)) {
                Text(
                    member.displayName,
                    style = MaterialTheme.typography.titleMedium,
                    fontWeight = FontWeight.SemiBold,
                    maxLines = 1,
                )
                Text(
                    member.roleName.ifBlank { member.role },
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
            if (!isOwner) {
                Box {
                    IconButton(onClick = { menuOpen = true }) {
                        Icon(Icons.Filled.MoreVert, "Member actions")
                    }
                    DropdownMenu(expanded = menuOpen, onDismissRequest = { menuOpen = false }) {
                        DropdownMenuItem(
                            text = { Text("Change role") },
                            onClick = {
                                menuOpen = false
                                onChangeRole()
                            },
                        )
                        DropdownMenuItem(
                            text = { Text("Remove member") },
                            onClick = {
                                menuOpen = false
                                onRemove()
                            },
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun RolesTab(
    roles: List<TenantRole>,
    onDelete: (TenantRole) -> Unit,
) {
    if (roles.isEmpty()) {
        FullScreenMessage(
            title = "No custom roles",
            subtitle = "Create roles to scope what teammates can access.",
            icon = Icons.Filled.Shield,
        )
        return
    }
    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        items(roles, key = { it.id }) { role ->
            RoleCard(role = role, onDelete = { onDelete(role) })
        }
    }
}

@Composable
private fun RoleCard(role: TenantRole, onDelete: () -> Unit) {
    Surface(
        shape = RoundedCornerShape(20.dp),
        color = MaterialTheme.colorScheme.surfaceContainer,
        modifier = Modifier.fillMaxWidth(),
    ) {
        Row(
            Modifier.fillMaxWidth().padding(16.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Text(
                    role.name,
                    style = MaterialTheme.typography.titleMedium,
                    fontWeight = FontWeight.SemiBold,
                )
                role.description?.takeIf { it.isNotBlank() }?.let {
                    Text(
                        it,
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
                val count = role.permissions.size
                Text(
                    if (count == 1) "1 permission" else "$count permissions",
                    style = MaterialTheme.typography.labelMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
            IconButton(onClick = onDelete) {
                Icon(
                    Icons.Filled.Delete,
                    "Delete role",
                    tint = MaterialTheme.colorScheme.error,
                )
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun AddMemberDialog(
    roles: List<TenantRole>,
    busy: Boolean,
    onDismiss: () -> Unit,
    onConfirm: (email: String, role: String?) -> Unit,
) {
    var email by remember { mutableStateOf("") }
    val options = roleOptions(roles)
    var selected by remember { mutableStateOf(options.first()) }

    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("Add member") },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                TextField(
                    value = email,
                    onValueChange = { email = it },
                    label = { Text("Email") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth(),
                )
                RoleDropdown(
                    label = "Role",
                    options = options,
                    selected = selected,
                    onSelect = { selected = it },
                )
            }
        },
        confirmButton = {
            TextButton(
                onClick = { onConfirm(email, selected.value) },
                enabled = email.isNotBlank() && !busy,
            ) { Text("Add") }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) { Text("Cancel") }
        },
    )
}

@Composable
private fun ChangeRoleDialog(
    member: TenantMember,
    roles: List<TenantRole>,
    onDismiss: () -> Unit,
    onConfirm: (role: String) -> Unit,
) {
    val options = roleOptions(roles)
    val current = options.firstOrNull { opt ->
        when {
            member.customRoleId != null -> opt.value == "role:${member.customRoleId}"
            else -> opt.value == member.role
        }
    } ?: options.first()
    var selected by remember(member.userId) { mutableStateOf(current) }

    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("Change role") },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                Text(
                    member.displayName,
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                RoleDropdown(
                    label = "Role",
                    options = options,
                    selected = selected,
                    onSelect = { selected = it },
                )
            }
        },
        confirmButton = {
            TextButton(onClick = { selected.value?.let(onConfirm) }) { Text("Save") }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) { Text("Cancel") }
        },
    )
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun RoleDropdown(
    label: String,
    options: List<RoleOption>,
    selected: RoleOption,
    onSelect: (RoleOption) -> Unit,
) {
    var expanded by remember { mutableStateOf(false) }
    ExposedDropdownMenuBox(
        expanded = expanded,
        onExpandedChange = { expanded = it },
    ) {
        TextField(
            value = selected.label,
            onValueChange = {},
            readOnly = true,
            label = { Text(label) },
            trailingIcon = { ExposedDropdownMenuDefaults.TrailingIcon(expanded = expanded) },
            modifier = Modifier
                .fillMaxWidth()
                .menuAnchor(androidx.compose.material3.MenuAnchorType.PrimaryNotEditable),
        )
        ExposedDropdownMenu(expanded = expanded, onDismissRequest = { expanded = false }) {
            options.forEach { opt ->
                DropdownMenuItem(
                    text = { Text(opt.label) },
                    onClick = {
                        onSelect(opt)
                        expanded = false
                    },
                )
            }
        }
    }
}

@Composable
private fun ConfirmDialog(
    title: String,
    text: String,
    confirmText: String,
    onDismiss: () -> Unit,
    onConfirm: () -> Unit,
) {
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(title) },
        text = { Text(text) },
        confirmButton = {
            TextButton(onClick = onConfirm) {
                Text(confirmText, color = MaterialTheme.colorScheme.error)
            }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) { Text("Cancel") }
        },
    )
}

/** A selectable role entry. [value] is the wire value sent to the API (null = default 'user'). */
private data class RoleOption(val label: String, val value: String?)

private fun roleOptions(roles: List<TenantRole>): List<RoleOption> =
    listOf(RoleOption("Member (user)", "user")) +
        roles.map { RoleOption(it.name, "role:${it.id}") }
