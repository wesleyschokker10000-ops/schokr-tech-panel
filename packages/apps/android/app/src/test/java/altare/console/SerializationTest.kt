package altare.console

import com.google.common.truth.Truth.assertThat
import kotlinx.serialization.json.Json
import org.junit.Test
import altare.console.data.model.AuthResponse
import altare.console.data.model.ConfigResponse
import altare.console.data.model.ServerSummary
import altare.console.data.model.Tenant
import altare.console.data.model.TenantResources
import altare.console.data.model.TenantRole

class SerializationTest {

    private val json = Json { ignoreUnknownKeys = true; isLenient = true; coerceInputValues = true }

    @Test
    fun authResponse() {
        val a = json.decodeFromString(AuthResponse.serializer(), """{"token":"t","userId":"u"}""")
        assertThat(a.token).isEqualTo("t")
        assertThat(a.userId).isEqualTo("u")
    }

    @Test
    fun configDefaults() {
        val c = json.decodeFromString(ConfigResponse.serializer(), """{"apiBaseUrl":"/","developer":true}""")
        assertThat(c.apiBaseUrl).isEqualTo("/")
        assertThat(c.developer).isTrue()
        assertThat(c.cap).isNull()
    }

    @Test
    fun tenantBooleanAsNumber() {
        val t = json.decodeFromString(
            Tenant.serializer(),
            """{"id":"x","name":"My Team","creditsCents":500,"paymentsEnabled":1,"role":"owner"}""",
        )
        assertThat(t.name).isEqualTo("My Team")
        assertThat(t.creditsCents).isEqualTo(500L)
        assertThat(t.paymentsEnabled).isEqualTo(1)
        assertThat(t.isOwner).isTrue()
    }

    @Test
    fun serverSummaryToleratesMissingFields() {
        val s = json.decodeFromString(
            ServerSummary.serializer(),
            """{"id":"s1","name":"Game","memoryMb":2048,"diskMb":10240,"cpuPercent":100}""",
        )
        assertThat(s.id).isEqualTo("s1")
        assertThat(s.name).isEqualTo("Game")
        assertThat(s.memoryMb).isEqualTo(2048)
        assertThat(s.pteroIdentifier).isNull()
    }

    @Test
    fun tenantResourcesPackageKeyword() {
        val r = json.decodeFromString(
            TenantResources.serializer(),
            """{"package":{"memoryMb":4096,"diskMb":20480,"cpuPercent":200,"serverSlots":2},
                "extra":{"memoryMb":0,"diskMb":0,"cpuPercent":0,"serverSlots":0},
                "used":{"memoryMb":2048,"diskMb":10240,"cpuPercent":100,"servers":1},
                "remaining":{"memoryMb":2048,"diskMb":10240,"cpuPercent":100,"serverSlots":1}}""",
        )
        assertThat(r.pkg.memoryMb).isEqualTo(4096)
        assertThat(r.used.servers).isEqualTo(1)
        assertThat(r.remaining.serverSlots).isEqualTo(1)
    }

    @Test
    fun roleListFieldsAsRealArray() {
        val role = json.decodeFromString(
            TenantRole.serializer(),
            """{"id":"r","name":"Mod","permissions":["servers:view","servers:console"],"serverIds":[],"dashboardSections":[]}""",
        )
        assertThat(role.permissions).containsExactly("servers:view", "servers:console").inOrder()
    }

    @Test
    fun roleListFieldsAsJsonEncodedString() {
        // sqlite json columns sometimes arrive as a JSON-encoded string.
        val role = json.decodeFromString(
            TenantRole.serializer(),
            """{"id":"r","name":"Mod","permissions":"[\"servers:view\",\"servers:power\"]"}""",
        )
        assertThat(role.permissions).containsExactly("servers:view", "servers:power").inOrder()
    }

    @Test
    fun roleListFieldsAsCsvString() {
        val role = json.decodeFromString(
            TenantRole.serializer(),
            """{"id":"r","name":"Mod","permissions":"servers:view, servers:files"}""",
        )
        assertThat(role.permissions).containsExactly("servers:view", "servers:files").inOrder()
    }
}
