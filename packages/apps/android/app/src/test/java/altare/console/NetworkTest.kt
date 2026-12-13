package altare.console

import com.google.common.truth.Truth.assertThat
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.Json
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import org.junit.After
import org.junit.Before
import org.junit.Test
import retrofit2.Retrofit
import retrofit2.converter.kotlinx.serialization.asConverterFactory
import altare.console.data.model.LoginRequest
import altare.console.data.remote.NexusSchokrApi
import altare.console.data.remote.ApiResult
import altare.console.data.remote.safeCall

/**
 * End-to-end check of the Retrofit + kotlinx-serialization wiring and the
 * [safeCall] error envelope handling, against a mock HTTP server.
 */
class NetworkTest {

    private lateinit var server: MockWebServer
    private lateinit var api: NexusSchokrApi
    private val json = Json { ignoreUnknownKeys = true; isLenient = true; coerceInputValues = true }

    @Before
    fun setUp() {
        server = MockWebServer()
        server.start()
        api = Retrofit.Builder()
            .baseUrl(server.url("/"))
            .addConverterFactory(json.asConverterFactory("application/json".toMediaType()))
            .build()
            .create(NexusSchokrApi::class.java)
    }

    @After
    fun tearDown() {
        server.shutdown()
    }

    @Test
    fun loginParsesTokenAndUser() = runTest {
        server.enqueue(
            MockResponse()
                .setHeader("Content-Type", "application/json")
                .setBody("""{"token":"abc.def","userId":"u-1"}"""),
        )
        val res = safeCall(json) { api.login(LoginRequest("me@example.com", "secret")) }
        assertThat(res).isInstanceOf(ApiResult.Success::class.java)
        val data = (res as ApiResult.Success).data
        assertThat(data.token).isEqualTo("abc.def")
        assertThat(data.userId).isEqualTo("u-1")

        val recorded = server.takeRequest()
        assertThat(recorded.path).isEqualTo("/api/auth/login")
        assertThat(recorded.method).isEqualTo("POST")
    }

    @Test
    fun serversParsesItemsEnvelope() = runTest {
        server.enqueue(
            MockResponse()
                .setHeader("Content-Type", "application/json")
                .setBody(
                    """{"items":[
                        {"id":"s1","name":"Alpha","memoryMb":1024,"diskMb":5120,"cpuPercent":100},
                        {"id":"s2","name":"Beta","memoryMb":2048,"diskMb":10240,"cpuPercent":200}
                    ]}""",
                ),
        )
        val res = safeCall(json) { api.servers("tenant-1") }
        assertThat(res).isInstanceOf(ApiResult.Success::class.java)
        val items = (res as ApiResult.Success).data.items
        assertThat(items).hasSize(2)
        assertThat(items[0].name).isEqualTo("Alpha")
        assertThat(items[1].memoryMb).isEqualTo(2048)
        assertThat(server.takeRequest().path).isEqualTo("/api/tenants/tenant-1/servers")
    }

    @Test
    fun errorEnvelopeBecomesFailureWithMessage() = runTest {
        server.enqueue(
            MockResponse()
                .setResponseCode(401)
                .setHeader("Content-Type", "application/json")
                .setBody("""{"error":"Invalid credentials"}"""),
        )
        val res = safeCall(json) { api.me() }
        assertThat(res).isInstanceOf(ApiResult.Failure::class.java)
        val failure = res as ApiResult.Failure
        assertThat(failure.code).isEqualTo(401)
        assertThat(failure.message).isEqualTo("Invalid credentials")
    }
}
