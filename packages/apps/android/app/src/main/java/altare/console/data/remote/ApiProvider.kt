package altare.console.data.remote

import kotlinx.serialization.json.Json
import okhttp3.Interceptor
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.logging.HttpLoggingInterceptor
import retrofit2.Retrofit
import retrofit2.converter.kotlinx.serialization.asConverterFactory
import altare.console.BuildConfig
import altare.console.data.session.SessionManager
import java.util.concurrent.TimeUnit

/**
 * Owns the JSON config, the OkHttp clients, and a cached [NexusSchokrApi] bound to
 * the current panel base URL. The Retrofit instance is rebuilt transparently
 * whenever the base URL changes (e.g. logging into a different panel).
 */
class ApiProvider(
    private val session: SessionManager,
) {
    val json: Json = Json {
        ignoreUnknownKeys = true
        isLenient = true
        coerceInputValues = true
        explicitNulls = false
    }

    private val authInterceptor = Interceptor { chain ->
        val builder = chain.request().newBuilder().header("Accept", "application/json")
        if (chain.request().method !in setOf("GET", "HEAD") && chain.request().header("Idempotency-Key") == null) {
            builder.header("Idempotency-Key", java.util.UUID.randomUUID().toString())
        }
        session.currentToken()?.let { builder.header("Authorization", "Bearer $it") }
        chain.proceed(builder.build())
    }

    /** Standard client for short-lived REST calls. */
    val restClient: OkHttpClient = OkHttpClient.Builder()
        .addInterceptor(authInterceptor)
        .apply {
            if (BuildConfig.DEBUG) {
                addInterceptor(HttpLoggingInterceptor().apply { level = HttpLoggingInterceptor.Level.BASIC })
            }
        }
        .connectTimeout(30, TimeUnit.SECONDS)
        .readTimeout(30, TimeUnit.SECONDS)
        .writeTimeout(30, TimeUnit.SECONDS)
        .callTimeout(60, TimeUnit.SECONDS)
        .build()

    /** Long-lived client for the SSE stream — no read/call timeout. */
    val sseClient: OkHttpClient = restClient.newBuilder()
        .readTimeout(0, TimeUnit.MILLISECONDS)
        .callTimeout(0, TimeUnit.MILLISECONDS)
        .retryOnConnectionFailure(true)
        .build()

    /**
     * Bare client for presigned upload/download URLs. These point directly at
     * Wings/object storage on another host, so it must NOT carry the Nexus-Schokr
     * Bearer header; large files get no write/call timeout.
     */
    val uploadClient: OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(30, TimeUnit.SECONDS)
        .readTimeout(120, TimeUnit.SECONDS)
        .writeTimeout(0, TimeUnit.MILLISECONDS)
        .callTimeout(0, TimeUnit.MILLISECONDS)
        .build()

    private val converterFactory = json.asConverterFactory("application/json".toMediaType())

    @Volatile private var cachedBase: String? = null
    @Volatile private var cachedApi: NexusSchokrApi? = null

    fun api(): NexusSchokrApi {
        val base = session.requireBaseUrl()
        val current = cachedApi
        if (current != null && base == cachedBase) return current
        val api = Retrofit.Builder()
            .baseUrl(base)
            .client(restClient)
            .addConverterFactory(converterFactory)
            .build()
            .create(NexusSchokrApi::class.java)
        cachedApi = api
        cachedBase = base
        return api
    }
}
