package altare.console.data.model

import kotlinx.serialization.Serializable

/** Generic `{ url }` response (discord link, file/backup download urls). */
@Serializable
data class UrlResponse(val url: String = "")

@Serializable
data class CreateServerResponse(
    val id: String,
    val pteroServerId: Long? = null,
    val name: String = "",
)

@Serializable
data class CreateTenantResponse(val id: String, val name: String = "")

@Serializable
data class CreateRoleRequest(
    val name: String,
    val description: String? = null,
    val permissions: List<String> = emptyList(),
    val serverIds: List<String>? = null,
    val dashboardSections: List<String>? = null,
)

@Serializable
data class UpdateRoleRequest(
    val name: String? = null,
    val description: String? = null,
    val permissions: List<String>? = null,
    val serverIds: List<String>? = null,
    val dashboardSections: List<String>? = null,
)
