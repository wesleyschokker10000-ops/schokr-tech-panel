package altare.console.data.session

import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import altare.console.data.prefs.AppPreferences
import altare.console.data.remote.NoBaseUrlException

/**
 * Single source of truth for auth/session state. Holds the values in memory
 * (so the OkHttp interceptor and Retrofit factory can read them synchronously)
 * and mirrors every change to [AppPreferences] for persistence.
 */
class SessionManager(
    private val prefs: AppPreferences,
    scope: CoroutineScope,
) {
    private val _baseUrl = MutableStateFlow<String?>(null)
    val baseUrl: StateFlow<String?> = _baseUrl.asStateFlow()

    private val _token = MutableStateFlow<String?>(null)
    val token: StateFlow<String?> = _token.asStateFlow()

    private val _userId = MutableStateFlow<String?>(null)
    val userId: StateFlow<String?> = _userId.asStateFlow()

    private val _activeTenantId = MutableStateFlow<String?>(null)
    val activeTenantId: StateFlow<String?> = _activeTenantId.asStateFlow()

    private val _dynamicColor = MutableStateFlow(false)
    val dynamicColor: StateFlow<Boolean> = _dynamicColor.asStateFlow()

    /** False until persisted values are hydrated; the UI shows a splash until then. */
    val loaded = MutableStateFlow(false)

    init {
        scope.launch {
            // Default to the official Nexus-Schokr API; persisted value (e.g. a custom
            // self-hosted panel) takes precedence when present.
            _baseUrl.value = prefs.baseUrl.first() ?: normalizeBaseUrl(DEFAULT_BASE_URL)
            _token.value = prefs.token.first()
            _userId.value = prefs.userId.first()
            _activeTenantId.value = prefs.activeTenantId.first()
            _dynamicColor.value = prefs.dynamicColor.first()
            loaded.value = true
        }
    }

    val isLoggedIn: Boolean get() = !_token.value.isNullOrEmpty()

    suspend fun setBaseUrl(raw: String): String {
        val normalized = normalizeBaseUrl(raw)
        prefs.setBaseUrl(normalized)
        _baseUrl.value = normalized
        return normalized
    }

    suspend fun setSession(token: String, userId: String) {
        prefs.setSession(token, userId)
        _token.value = token
        _userId.value = userId
    }

    suspend fun setActiveTenant(id: String?) {
        prefs.setActiveTenant(id)
        _activeTenantId.value = id
    }

    suspend fun setDynamicColor(enabled: Boolean) {
        prefs.setDynamicColor(enabled)
        _dynamicColor.value = enabled
    }

    suspend fun clearSession() {
        prefs.clearSession()
        _token.value = null
        _userId.value = null
        _activeTenantId.value = null
    }

    fun currentToken(): String? = _token.value

    fun requireBaseUrl(): String = _baseUrl.value?.takeIf { it.isNotBlank() } ?: throw NoBaseUrlException()

    companion object {
        /** The official Nexus-Schokr panel the app targets. */
        const val DEFAULT_BASE_URL = "https://hosting.altare.gg"

        /**
         * Normalizes a user-entered panel URL: defaults the scheme to https,
         * strips whitespace, and guarantees a single trailing slash (Retrofit
         * requires the base URL to end in `/`).
         */
        fun normalizeBaseUrl(raw: String): String {
            var s = raw.trim()
            if (s.isEmpty()) return s
            if (!s.startsWith("http://", ignoreCase = true) && !s.startsWith("https://", ignoreCase = true)) {
                s = "https://$s"
            }
            s = s.trimEnd('/')
            return "$s/"
        }
    }
}
