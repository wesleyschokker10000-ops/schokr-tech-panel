package altare.console.data.model

import kotlinx.serialization.Serializable

@Serializable
data class LoginRequest(
    val identifier: String,
    val password: String,
    val capToken: String? = null,
)

@Serializable
data class RegisterRequest(
    val email: String,
    val username: String,
    val password: String,
    val referralCode: String? = null,
    val capToken: String? = null,
)

/** POST /api/auth/login and /api/auth/register. */
@Serializable
data class AuthResponse(
    val token: String,
    val userId: String,
)

/** GET /api/user/me → `{ user: ... | null }`. */
@Serializable
data class MeResponse(val user: UserProfile? = null)

@Serializable
data class UserProfile(
    val id: String,
    val email: String? = null,
    val username: String? = null,
    val discordId: String? = null,
    val googleId: String? = null,
    val avatarUrl: String? = null,
    val hasPassword: Boolean? = null,
    val isAdmin: Boolean? = null,
    val maxTenants: Int? = null,
    val createdAt: String? = null,
    val updatedAt: String? = null,
) {
    val displayName: String get() = username ?: email ?: id.take(8)
}

/** GET /api/auth/sessions item. */
@Serializable
data class SessionEntry(
    val id: String,
    val createdAt: String? = null,
    val expiresAt: String? = null,
    val isCurrent: Boolean = false,
    val ip: String? = null,
    val userAgent: String? = null,
)

/** GET /api/auth/audit (and tenant audit) item. */
@Serializable
data class AuditEntry(
    val id: String,
    val action: String,
    val actorType: String? = null,
    val ip: String? = null,
    val userAgent: String? = null,
    val createdAt: String? = null,
    val tenantId: String? = null,
    val actorEmail: String? = null,
    val actorUsername: String? = null,
)

@Serializable
data class UpdateAccountRequest(val email: String? = null, val username: String? = null)

@Serializable
data class ChangePasswordRequest(val currentPassword: String, val newPassword: String)
