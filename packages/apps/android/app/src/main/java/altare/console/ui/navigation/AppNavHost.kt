package altare.console.ui.navigation

import androidx.compose.runtime.Composable
import androidx.navigation.NavType
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.rememberNavController
import androidx.navigation.navArgument
import altare.console.ui.AppState
import altare.console.ui.AppViewModel
import altare.console.ui.MainScreen
import altare.console.ui.account.SessionsScreen
import altare.console.ui.server.ServerDetailScreen
import altare.console.ui.servers.CreateServerScreen
import altare.console.ui.team.TeamScreen

/** Navigation graph for the authenticated area. */
@Composable
fun AppNavHost(appVm: AppViewModel, state: AppState) {
    val nav = rememberNavController()

    NavHost(navController = nav, startDestination = Routes.MAIN) {
        composable(Routes.MAIN) {
            MainScreen(appVm = appVm, state = state, nav = nav)
        }

        composable(
            Routes.SERVER,
            arguments = listOf(
                navArgument("tenantId") { type = NavType.StringType },
                navArgument("serverId") { type = NavType.StringType },
            ),
        ) { entry ->
            val tenantId = entry.arguments?.getString("tenantId").orEmpty()
            val serverId = entry.arguments?.getString("serverId").orEmpty()
            ServerDetailScreen(
                tenantId = tenantId,
                serverId = serverId,
                access = state.access,
                onBack = { nav.popBackStack() },
            )
        }

        composable(
            Routes.CREATE_SERVER,
            arguments = listOf(navArgument("tenantId") { type = NavType.StringType }),
        ) { entry ->
            val tenantId = entry.arguments?.getString("tenantId").orEmpty()
            CreateServerScreen(
                tenantId = tenantId,
                onBack = { nav.popBackStack() },
                onCreated = { nav.popBackStack() },
            )
        }

        composable(
            Routes.TEAM,
            arguments = listOf(navArgument("tenantId") { type = NavType.StringType }),
        ) { entry ->
            val tenantId = entry.arguments?.getString("tenantId").orEmpty()
            TeamScreen(tenantId = tenantId, onBack = { nav.popBackStack() })
        }

        composable(Routes.SESSIONS) {
            SessionsScreen(onBack = { nav.popBackStack() })
        }
    }
}
