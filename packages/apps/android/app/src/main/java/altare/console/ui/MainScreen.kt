package altare.console.ui

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.ArrowDropDown
import androidx.compose.material.icons.filled.Dns
import androidx.compose.material.icons.filled.Person
import androidx.compose.material.icons.outlined.AccountBalanceWallet
import androidx.compose.material.icons.outlined.CardGiftcard
import androidx.compose.material.icons.outlined.Dns
import androidx.compose.material.icons.outlined.Person
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FloatingActionButton
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.font.FontWeight
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation.NavController
import altare.console.ui.account.AccountScreen
import altare.console.ui.components.FullScreenMessage
import altare.console.ui.navigation.Routes
import altare.console.ui.rewards.RewardsScreen
import altare.console.ui.servers.ServersScreen
import altare.console.ui.wallet.WalletScreen

private enum class HomeTab(val label: String, val filled: ImageVector, val outlined: ImageVector) {
    SERVERS("Servers", Icons.Filled.Dns, Icons.Outlined.Dns),
    WALLET("Wallet", Icons.Outlined.AccountBalanceWallet, Icons.Outlined.AccountBalanceWallet),
    REWARDS("Rewards", Icons.Outlined.CardGiftcard, Icons.Outlined.CardGiftcard),
    ACCOUNT("Account", Icons.Filled.Person, Icons.Outlined.Person),
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun MainScreen(appVm: AppViewModel, state: AppState, nav: NavController) {
    var tabIndex by rememberSaveable { mutableIntStateOf(0) }
    val tab = HomeTab.entries[tabIndex]
    val statuses by appVm.statuses.collectAsStateWithLifecycle()
    val activeTenantId = state.activeTenantId

    Scaffold(
        topBar = {
            TopAppBar(
                title = { TenantSwitcher(state, onSelect = appVm::selectTenant) },
            )
        },
        bottomBar = {
            NavigationBar {
                HomeTab.entries.forEachIndexed { index, t ->
                    NavigationBarItem(
                        selected = index == tabIndex,
                        onClick = { tabIndex = index },
                        icon = { Icon(if (index == tabIndex) t.filled else t.outlined, t.label) },
                        label = { Text(t.label) },
                    )
                }
            }
        },
        floatingActionButton = {
            if (tab == HomeTab.SERVERS && activeTenantId != null) {
                FloatingActionButton(onClick = { nav.navigate(Routes.createServer(activeTenantId)) }) {
                    Icon(Icons.Filled.Add, "New server")
                }
            }
        },
    ) { padding ->
        val contentModifier = Modifier.padding(padding).fillMaxSize()
        if (activeTenantId == null) {
            FullScreenMessage(
                title = "No team available",
                subtitle = "You don't belong to a team yet. Create one on the web panel to get started.",
                icon = Icons.Filled.Dns,
                modifier = contentModifier,
            )
            return@Scaffold
        }
        when (tab) {
            HomeTab.SERVERS -> ServersScreen(
                tenantId = activeTenantId,
                statuses = statuses,
                onOpenServer = { server -> nav.navigate(Routes.server(activeTenantId, server.id)) },
                modifier = contentModifier,
            )
            HomeTab.WALLET -> WalletScreen(tenantId = activeTenantId, modifier = contentModifier)
            HomeTab.REWARDS -> RewardsScreen(tenantId = activeTenantId, modifier = contentModifier)
            HomeTab.ACCOUNT -> AccountScreen(
                user = state.user,
                tenantId = activeTenantId,
                dynamicColor = state.dynamicColor,
                onToggleDynamicColor = appVm::setDynamicColor,
                onOpenSessions = { nav.navigate(Routes.SESSIONS) },
                onOpenTeam = { nav.navigate(Routes.team(activeTenantId)) },
                onLogout = appVm::logout,
                modifier = contentModifier,
            )
        }
    }
}

@Composable
private fun TenantSwitcher(state: AppState, onSelect: (String) -> Unit) {
    var expanded by remember { mutableStateOf(false) }
    Box {
        TextButton(onClick = { expanded = true }) {
            Text(
                state.activeTenant?.name ?: "Select team",
                style = MaterialTheme.typography.titleLarge,
                fontWeight = FontWeight.SemiBold,
                color = MaterialTheme.colorScheme.onSurface,
            )
            Icon(Icons.Filled.ArrowDropDown, "Switch team", tint = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        DropdownMenu(expanded = expanded, onDismissRequest = { expanded = false }) {
            state.tenants.forEach { tenant ->
                DropdownMenuItem(
                    text = { Text(tenant.name) },
                    onClick = {
                        expanded = false
                        onSelect(tenant.id)
                    },
                )
            }
        }
    }
}
