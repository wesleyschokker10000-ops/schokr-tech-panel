package altare.console.di

import android.content.Context
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import altare.console.data.prefs.AppPreferences
import altare.console.data.remote.ApiProvider
import altare.console.data.remote.ConsoleStream
import altare.console.data.repository.AuthRepository
import altare.console.data.repository.ConsoleRepository
import altare.console.data.repository.EconomyRepository
import altare.console.data.repository.ServerRepository
import altare.console.data.repository.TenantRepository
import altare.console.data.session.SessionManager

/**
 * Manual dependency graph for the app, constructed once by [altare.console.NexusSchokrApp].
 *
 * Hand-rolled instead of Hilt/Dagger: the graph is small, the build stays free
 * of annotation processors, and every dependency is trivially fakeable in
 * pure-JVM unit tests.
 */
class AppContainer(context: Context) {
    private val appContext: Context = context.applicationContext

    val appScope: CoroutineScope = CoroutineScope(SupervisorJob() + Dispatchers.Default)

    val preferences: AppPreferences = AppPreferences(appContext)
    val session: SessionManager = SessionManager(preferences, appScope)

    private val apiProvider: ApiProvider = ApiProvider(session)
    private val consoleStream: ConsoleStream = ConsoleStream(apiProvider, session)

    val authRepository: AuthRepository = AuthRepository(apiProvider, session)
    val tenantRepository: TenantRepository = TenantRepository(apiProvider)
    val serverRepository: ServerRepository = ServerRepository(apiProvider)
    val economyRepository: EconomyRepository = EconomyRepository(apiProvider)
    val consoleRepository: ConsoleRepository = ConsoleRepository(apiProvider, consoleStream)
}
