package altare.console.data.prefs

import android.content.Context
import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.booleanPreferencesKey
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.map

private val Context.dataStore: DataStore<Preferences> by preferencesDataStore(name = "altare_settings")

/** Persistent settings: panel URL, session token, active tenant, theme prefs. */
class AppPreferences(private val context: Context) {

    private object Keys {
        val BASE_URL = stringPreferencesKey("base_url")
        val TOKEN = stringPreferencesKey("token")
        val USER_ID = stringPreferencesKey("user_id")
        val ACTIVE_TENANT = stringPreferencesKey("active_tenant")
        val DYNAMIC_COLOR = booleanPreferencesKey("dynamic_color")
    }

    val baseUrl: Flow<String?> = context.dataStore.data.map { it[Keys.BASE_URL] }
    val token: Flow<String?> = context.dataStore.data.map { it[Keys.TOKEN] }
    val userId: Flow<String?> = context.dataStore.data.map { it[Keys.USER_ID] }
    val activeTenantId: Flow<String?> = context.dataStore.data.map { it[Keys.ACTIVE_TENANT] }
    // Material You off by default — fall back to the Nexus-Schokr brand palette unless the user opts in.
    val dynamicColor: Flow<Boolean> = context.dataStore.data.map { it[Keys.DYNAMIC_COLOR] ?: false }

    suspend fun setBaseUrl(value: String) = context.dataStore.edit { it[Keys.BASE_URL] = value }

    suspend fun setSession(token: String, userId: String) = context.dataStore.edit {
        it[Keys.TOKEN] = token
        it[Keys.USER_ID] = userId
    }

    suspend fun setActiveTenant(id: String?) = context.dataStore.edit {
        if (id == null) it.remove(Keys.ACTIVE_TENANT) else it[Keys.ACTIVE_TENANT] = id
    }

    suspend fun setDynamicColor(enabled: Boolean) = context.dataStore.edit { it[Keys.DYNAMIC_COLOR] = enabled }

    /** Clears the session but keeps the panel URL for convenient re-login. */
    suspend fun clearSession() = context.dataStore.edit {
        it.remove(Keys.TOKEN)
        it.remove(Keys.USER_ID)
        it.remove(Keys.ACTIVE_TENANT)
    }
}
