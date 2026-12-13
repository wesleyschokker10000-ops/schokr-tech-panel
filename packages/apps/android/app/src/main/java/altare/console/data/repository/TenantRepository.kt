package altare.console.data.repository

import altare.console.data.model.AccessInfo
import altare.console.data.model.Ack
import altare.console.data.model.AddMemberRequest
import altare.console.data.model.AssignRoleRequest
import altare.console.data.model.CreateRoleRequest
import altare.console.data.model.CreateTenantRequest
import altare.console.data.model.CreateTenantResponse
import altare.console.data.model.Tenant
import altare.console.data.model.TenantMember
import altare.console.data.model.TenantResources
import altare.console.data.model.TenantRole
import altare.console.data.remote.ApiProvider
import altare.console.data.remote.ApiResult
import altare.console.data.remote.map
import altare.console.data.remote.safeCall

/** Tenants, access/permissions, resources, members, and roles. */
class TenantRepository(private val provider: ApiProvider) {

    suspend fun tenants(): ApiResult<List<Tenant>> =
        safeCall(provider.json) { provider.api().tenants() }.map { it.items }

    suspend fun createTenant(name: String): ApiResult<CreateTenantResponse> =
        safeCall(provider.json) { provider.api().createTenant(CreateTenantRequest(name.trim())) }

    suspend fun deleteTenant(tenantId: String): ApiResult<Ack> =
        safeCall(provider.json) { provider.api().deleteTenant(tenantId) }

    suspend fun access(tenantId: String): ApiResult<AccessInfo> =
        safeCall(provider.json) { provider.api().access(tenantId) }

    suspend fun resources(tenantId: String): ApiResult<TenantResources> =
        safeCall(provider.json) { provider.api().resources(tenantId) }

    suspend fun members(tenantId: String): ApiResult<List<TenantMember>> =
        safeCall(provider.json) { provider.api().members(tenantId) }.map { it.items }

    suspend fun addMember(tenantId: String, email: String, role: String?): ApiResult<Ack> =
        safeCall(provider.json) { provider.api().addMember(tenantId, AddMemberRequest(email.trim(), role)) }

    suspend fun removeMember(tenantId: String, userId: String): ApiResult<Ack> =
        safeCall(provider.json) { provider.api().removeMember(tenantId, userId) }

    suspend fun assignRole(tenantId: String, userId: String, role: String): ApiResult<Ack> =
        safeCall(provider.json) { provider.api().assignMemberRole(tenantId, userId, AssignRoleRequest(role)) }

    suspend fun roles(tenantId: String): ApiResult<List<TenantRole>> =
        safeCall(provider.json) { provider.api().roles(tenantId) }.map { it.items }

    suspend fun createRole(tenantId: String, body: CreateRoleRequest): ApiResult<TenantRole> =
        safeCall(provider.json) { provider.api().createRole(tenantId, body) }

    suspend fun deleteRole(tenantId: String, roleId: String): ApiResult<Ack> =
        safeCall(provider.json) { provider.api().deleteRole(tenantId, roleId) }
}
