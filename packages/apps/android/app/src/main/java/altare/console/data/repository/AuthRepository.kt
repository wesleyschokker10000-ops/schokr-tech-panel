package altare.console.data.repository

import altare.console.data.model.Ack
import altare.console.data.model.AuditEntry
import altare.console.data.model.AuthResponse
import altare.console.data.model.ChangePasswordRequest
import altare.console.data.model.ConfigResponse
import altare.console.data.model.LoginRequest
import altare.console.data.model.Page
import altare.console.data.model.RegisterRequest
import altare.console.data.model.SessionEntry
import altare.console.data.model.UpdateAccountRequest
import altare.console.data.model.UrlResponse
import altare.console.data.model.UserProfile
import altare.console.data.remote.ApiProvider
import altare.console.data.remote.ApiResult
import altare.console.data.remote.safeCall
import altare.console.data.session.SessionManager

/** Authentication, the current user, sessions/audit, and account management. */
class AuthRepository(
    private val provider: ApiProvider,
    private val session: SessionManager,
) {
    /** Sets the panel base URL and probes `/config.json` to confirm it's reachable. */
    suspend fun configureBaseUrl(rawUrl: String): ApiResult<ConfigResponse> {
        session.setBaseUrl(rawUrl)
        return safeCall(provider.json) { provider.api().config() }
    }

    suspend fun login(identifier: String, password: String, capToken: String? = null): ApiResult<AuthResponse> {
        val result = safeCall(provider.json) {
            provider.api().login(LoginRequest(identifier.trim(), password, capToken))
        }
        if (result is ApiResult.Success) session.setSession(result.data.token, result.data.userId)
        return result
    }

    suspend fun register(
        email: String,
        username: String,
        password: String,
        referralCode: String? = null,
        capToken: String? = null,
    ): ApiResult<AuthResponse> {
        val result = safeCall(provider.json) {
            provider.api().register(RegisterRequest(email.trim(), username.trim(), password, referralCode, capToken))
        }
        if (result is ApiResult.Success) session.setSession(result.data.token, result.data.userId)
        return result
    }

    suspend fun me(): ApiResult<UserProfile?> =
        safeCall(provider.json) { provider.api().me().user }

    suspend fun logout() {
        runCatching { safeCall(provider.json) { provider.api().logout() } }
        session.clearSession()
    }

    suspend fun updateAccount(email: String?, username: String?): ApiResult<Ack> =
        safeCall(provider.json) { provider.api().updateAccount(UpdateAccountRequest(email, username)) }

    suspend fun changePassword(current: String, new: String): ApiResult<Ack> =
        safeCall(provider.json) { provider.api().changePassword(ChangePasswordRequest(current, new)) }

    suspend fun sessions(page: Int = 1): ApiResult<Page<SessionEntry>> =
        safeCall(provider.json) { provider.api().sessions(page) }

    suspend fun revokeSession(id: String): ApiResult<Ack> =
        safeCall(provider.json) { provider.api().deleteSession(id) }

    suspend fun audit(page: Int = 1): ApiResult<Page<AuditEntry>> =
        safeCall(provider.json) { provider.api().audit(page) }

    suspend fun discordLinkUrl(redirect: String? = null): ApiResult<UrlResponse> =
        safeCall(provider.json) { provider.api().discordLink(redirect) }
}
