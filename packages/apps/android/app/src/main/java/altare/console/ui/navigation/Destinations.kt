package altare.console.ui.navigation

/** Routes for the logged-in nav graph. */
object Routes {
    const val MAIN = "main"

    const val SERVER = "server/{tenantId}/{serverId}"
    fun server(tenantId: String, serverId: String) = "server/$tenantId/$serverId"

    const val CREATE_SERVER = "createServer/{tenantId}"
    fun createServer(tenantId: String) = "createServer/$tenantId"

    const val TEAM = "team/{tenantId}"
    fun team(tenantId: String) = "team/$tenantId"

    const val SESSIONS = "sessions"

    const val BILLING = "billing/{tenantId}"
    fun billing(tenantId: String) = "billing/$tenantId"
}
