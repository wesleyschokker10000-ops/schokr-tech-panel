package altare.console.ui

import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import altare.console.ui.auth.DiscordLinkGate
import altare.console.ui.auth.LoginScreen
import altare.console.ui.components.LoadingScreen
import altare.console.ui.navigation.AppNavHost
import altare.console.ui.theme.NexusSchokrTheme

/**
 * Root composable: applies the theme (honoring the dynamic-color preference)
 * and routes between the boot splash, the login screen, and the in-app nav
 * graph based on auth state. Auth transitions are reactive — logging in/out
 * flips [AppState.loggedIn] and this recomposes automatically.
 */
@Composable
fun NexusSchokrRoot() {
    val appVm: AppViewModel = appViewModel { c ->
        AppViewModel(c.session, c.authRepository, c.tenantRepository, c.consoleRepository)
    }
    val state by appVm.state.collectAsStateWithLifecycle()

    NexusSchokrTheme(dynamicColor = state.dynamicColor) {
        Surface(modifier = Modifier.fillMaxSize(), color = MaterialTheme.colorScheme.background) {
            when {
                state.booting -> LoadingScreen()
                !state.loggedIn -> LoginScreen()
                state.needsDiscordLink -> DiscordLinkGate(
                    refreshing = state.recheckingUser,
                    onRefresh = appVm::recheckDiscordLink,
                    onSignOut = appVm::logout,
                )
                else -> AppNavHost(appVm = appVm, state = state)
            }
        }
    }
}
