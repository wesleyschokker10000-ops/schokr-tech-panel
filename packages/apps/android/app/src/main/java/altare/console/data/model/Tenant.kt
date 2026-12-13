package altare.console.data.model

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

/** GET /api/tenants item. */
@Serializable
data class Tenant(
    val id: String,
    val name: String,
    val ownerUserId: String? = null,
    val packageId: String? = null,
    val creditsCents: Long = 0,
    // sqlite boolean arrives as 0/1
    val paymentsEnabled: Int = 0,
    val handle: String? = null,
    val stripeCustomerId: String? = null,
    val extraMemoryMb: Int = 0,
    val extraDiskMb: Int = 0,
    val extraCpuPercent: Int = 0,
    val extraServerSlots: Int = 0,
    val currentStreak: Int = 0,
    val afkLockedByUserId: String? = null,
    val createdAt: String? = null,
    val updatedAt: String? = null,
    /** Membership role of the current user: 'owner' | 'user' | 'role:<id>'. */
    val role: String = "user",
) {
    val isOwner: Boolean get() = role == "owner"
}

/** GET /api/tenants/:id/access. */
@Serializable
data class AccessInfo(
    val role: String = "user",
    val roleName: String = "",
    val customRoleId: String? = null,
    val permissions: List<String> = emptyList(),
    val serverIds: List<String> = emptyList(),
    val dashboardSections: List<String> = emptyList(),
) {
    fun has(permission: String): Boolean =
        role == "owner" || permissions.contains(permission)
}

/** GET /api/tenants/:id/members item. */
@Serializable
data class TenantMember(
    val userId: String,
    val role: String = "user",
    val email: String? = null,
    val username: String? = null,
    val avatarUrl: String? = null,
    val customRoleId: String? = null,
    val roleName: String = "",
) {
    val displayName: String get() = username ?: email ?: userId.take(8)
}

/** Tenant custom role (list columns may arrive as JSON-encoded strings). */
@Serializable
data class TenantRole(
    val id: String,
    val tenantId: String? = null,
    val name: String,
    val description: String? = null,
    @Serializable(with = FlexibleStringListSerializer::class)
    val permissions: List<String> = emptyList(),
    @Serializable(with = FlexibleStringListSerializer::class)
    val serverIds: List<String> = emptyList(),
    @Serializable(with = FlexibleStringListSerializer::class)
    val dashboardSections: List<String> = emptyList(),
    val createdAt: String? = null,
    val updatedAt: String? = null,
)

@Serializable
data class ResourceLimits(
    val memoryMb: Int = 0,
    val diskMb: Int = 0,
    val cpuPercent: Int = 0,
    val serverSlots: Int = 0,
)

@Serializable
data class ResourceUsage(
    val memoryMb: Int = 0,
    val diskMb: Int = 0,
    val cpuPercent: Int = 0,
    val servers: Int = 0,
)

/** GET /api/tenants/:id/resources. */
@Serializable
data class TenantResources(
    @SerialName("package") val pkg: ResourceLimits = ResourceLimits(),
    val extra: ResourceLimits = ResourceLimits(),
    val used: ResourceUsage = ResourceUsage(),
    val remaining: ResourceLimits = ResourceLimits(),
)

@Serializable
data class CreateTenantRequest(val name: String)

@Serializable
data class AssignRoleRequest(val role: String)

@Serializable
data class AddMemberRequest(val email: String, val role: String? = null)
