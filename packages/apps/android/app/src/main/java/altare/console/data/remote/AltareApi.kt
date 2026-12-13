package altare.console.data.remote

import retrofit2.http.Body
import retrofit2.http.DELETE
import retrofit2.http.GET
import retrofit2.http.PATCH
import retrofit2.http.POST
import retrofit2.http.Path
import retrofit2.http.Query
import altare.console.data.model.AccessInfo
import altare.console.data.model.Ack
import altare.console.data.model.ActivityEntry
import altare.console.data.model.AddMemberRequest
import altare.console.data.model.AssignRoleRequest
import altare.console.data.model.AuditEntry
import altare.console.data.model.AuthResponse
import altare.console.data.model.Backup
import altare.console.data.model.ChangePasswordRequest
import altare.console.data.model.CheckoutRequest
import altare.console.data.model.CheckoutResponse
import altare.console.data.model.CommandRequest
import altare.console.data.model.ConfigResponse
import altare.console.data.model.CreateBackupRequest
import altare.console.data.model.CreateDirectoryRequest
import altare.console.data.model.CreateRoleRequest
import altare.console.data.model.CreateServerRequest
import altare.console.data.model.CreateServerResponse
import altare.console.data.model.CreateScheduleRequest
import altare.console.data.model.CreateTenantRequest
import altare.console.data.model.CreateTenantResponse
import altare.console.data.model.DeleteFilesRequest
import altare.console.data.model.EggInfo
import altare.console.data.model.FileContentsResponse
import altare.console.data.model.FilesListResponse
import altare.console.data.model.Items
import altare.console.data.model.LeaderboardEntry
import altare.console.data.model.LocationInfo
import altare.console.data.model.LoginRequest
import altare.console.data.model.MeResponse
import altare.console.data.model.Page
import altare.console.data.model.PowerControlRequest
import altare.console.data.model.Purchase
import altare.console.data.model.RegisterRequest
import altare.console.data.model.ReferralEntry
import altare.console.data.model.ReferralInfo
import altare.console.data.model.RenameFileRequest
import altare.console.data.model.ResourceLimits
import altare.console.data.model.RewardsClaimResult
import altare.console.data.model.RewardsStatus
import altare.console.data.model.Schedule
import altare.console.data.model.ServerDetails
import altare.console.data.model.ServerSettings
import altare.console.data.model.ServerSummary
import altare.console.data.model.SessionEntry
import altare.console.data.model.StartupConfig
import altare.console.data.model.StorePricesResponse
import altare.console.data.model.StorePurchaseRequest
import altare.console.data.model.StorePurchaseResult
import altare.console.data.model.Tenant
import altare.console.data.model.TenantMember
import altare.console.data.model.TenantResources
import altare.console.data.model.TenantRole
import altare.console.data.model.UpdateAccountRequest
import altare.console.data.model.UpdateResourcesRequest
import altare.console.data.model.UpdateSettingsRequest
import altare.console.data.model.UpdateStartupRequest
import altare.console.data.model.UrlResponse
import altare.console.data.model.UserProfile
import altare.console.data.model.WalletInfo
import altare.console.data.model.WalletPocket
import altare.console.data.model.WalletTransaction
import altare.console.data.model.WalletTransferRequest
import altare.console.data.model.WalletTransferResult

/**
 * Full Nexus-Schokr/Schokr-Panel REST surface. All paths are relative to the configured
 * panel base URL (which must end in `/`); auth is the `Authorization: Bearer`
 * header injected by the OkHttp interceptor in [ApiProvider].
 */
interface NexusSchokrApi {

    // --- runtime config ---
    @GET("config.json")
    suspend fun config(): ConfigResponse

    // --- auth / account ---
    @POST("api/auth/login")
    suspend fun login(@Body body: LoginRequest): AuthResponse

    @POST("api/auth/register")
    suspend fun register(@Body body: RegisterRequest): AuthResponse

    @POST("api/auth/logout")
    suspend fun logout(): Ack

    @GET("api/user/me")
    suspend fun me(): MeResponse

    @PATCH("api/auth/account")
    suspend fun updateAccount(@Body body: UpdateAccountRequest): Ack

    @POST("api/auth/account/password")
    suspend fun changePassword(@Body body: ChangePasswordRequest): Ack

    @GET("api/auth/sessions")
    suspend fun sessions(@Query("page") page: Int = 1, @Query("pageSize") pageSize: Int = 20): Page<SessionEntry>

    @DELETE("api/auth/sessions/{id}")
    suspend fun deleteSession(@Path("id") id: String): Ack

    @GET("api/auth/audit")
    suspend fun audit(@Query("page") page: Int = 1, @Query("pageSize") pageSize: Int = 20): Page<AuditEntry>

    @GET("api/auth/discord/link")
    suspend fun discordLink(@Query("redirect") redirect: String? = null): UrlResponse

    // --- core ---
    @GET("api/core/locations")
    suspend fun locations(): Items<LocationInfo>

    @GET("api/core/eggs")
    suspend fun eggs(): Items<EggInfo>

    // --- tenants ---
    @GET("api/tenants")
    suspend fun tenants(): Items<Tenant>

    @POST("api/tenants")
    suspend fun createTenant(@Body body: CreateTenantRequest): CreateTenantResponse

    @DELETE("api/tenants/{t}")
    suspend fun deleteTenant(@Path("t") tenantId: String): Ack

    @GET("api/tenants/{t}/access")
    suspend fun access(@Path("t") tenantId: String): AccessInfo

    @GET("api/tenants/{t}/resources")
    suspend fun resources(@Path("t") tenantId: String): TenantResources

    @GET("api/tenants/{t}/audit")
    suspend fun tenantAudit(
        @Path("t") tenantId: String,
        @Query("page") page: Int = 1,
        @Query("pageSize") pageSize: Int = 20,
    ): Page<AuditEntry>

    // --- team / members / roles ---
    @GET("api/tenants/{t}/members")
    suspend fun members(@Path("t") tenantId: String): Items<TenantMember>

    @POST("api/tenants/{t}/members/by-email")
    suspend fun addMember(@Path("t") tenantId: String, @Body body: AddMemberRequest): Ack

    @DELETE("api/tenants/{t}/members/{userId}")
    suspend fun removeMember(@Path("t") tenantId: String, @Path("userId") userId: String): Ack

    @PATCH("api/tenants/{t}/members/{userId}/role")
    suspend fun assignMemberRole(
        @Path("t") tenantId: String,
        @Path("userId") userId: String,
        @Body body: AssignRoleRequest,
    ): Ack

    @GET("api/tenants/{t}/roles")
    suspend fun roles(@Path("t") tenantId: String): Items<TenantRole>

    @POST("api/tenants/{t}/roles")
    suspend fun createRole(@Path("t") tenantId: String, @Body body: CreateRoleRequest): TenantRole

    @DELETE("api/tenants/{t}/roles/{roleId}")
    suspend fun deleteRole(@Path("t") tenantId: String, @Path("roleId") roleId: String): Ack

    // --- wallet ---
    @GET("api/tenants/{t}/wallet")
    suspend fun wallet(@Path("t") tenantId: String): WalletInfo

    @GET("api/tenants/{t}/wallet/transactions")
    suspend fun walletTransactions(
        @Path("t") tenantId: String,
        @Query("page") page: Int = 1,
        @Query("pageSize") pageSize: Int = 20,
    ): Page<WalletTransaction>

    @POST("api/tenants/{t}/wallet/transfer")
    suspend fun walletTransfer(@Path("t") tenantId: String, @Body body: WalletTransferRequest): WalletTransferResult

    @GET("api/tenants/{t}/wallet/pockets")
    suspend fun walletPockets(@Path("t") tenantId: String): Items<WalletPocket>

    // --- store ---
    @GET("api/tenants/{t}/store/prices")
    suspend fun storePrices(@Path("t") tenantId: String): StorePricesResponse

    @POST("api/tenants/{t}/store/purchase")
    suspend fun storePurchase(@Path("t") tenantId: String, @Body body: StorePurchaseRequest): StorePurchaseResult

    // --- rewards ---
    @GET("api/tenants/{t}/rewards")
    suspend fun rewards(@Path("t") tenantId: String): RewardsStatus

    @POST("api/tenants/{t}/rewards/claim")
    suspend fun claimReward(@Path("t") tenantId: String): RewardsClaimResult

    @POST("api/tenants/{t}/rewards/afk/start")
    suspend fun afkStart(@Path("t") tenantId: String): Ack

    @POST("api/tenants/{t}/rewards/afk/heartbeat")
    suspend fun afkHeartbeat(@Path("t") tenantId: String): Ack

    @POST("api/tenants/{t}/rewards/afk/stop")
    suspend fun afkStop(@Path("t") tenantId: String): Ack

    @GET("api/rewards/leaderboard")
    suspend fun leaderboard(): Items<LeaderboardEntry>

    @GET("api/tenants/{t}/rewards/referral")
    suspend fun referral(@Path("t") tenantId: String): ReferralInfo

    @GET("api/tenants/{t}/rewards/referrals")
    suspend fun referrals(@Path("t") tenantId: String): Items<ReferralEntry>

    // --- billing ---
    @POST("api/tenants/{t}/billing/checkout")
    suspend fun checkout(@Path("t") tenantId: String, @Body body: CheckoutRequest): CheckoutResponse

    @GET("api/tenants/{t}/billing/purchases")
    suspend fun purchases(@Path("t") tenantId: String): Items<Purchase>

    // --- servers ---
    @GET("api/tenants/{t}/servers")
    suspend fun servers(@Path("t") tenantId: String): Items<ServerSummary>

    @POST("api/tenants/{t}/servers")
    suspend fun createServer(@Path("t") tenantId: String, @Body body: CreateServerRequest): CreateServerResponse

    @DELETE("api/tenants/{t}/servers/{id}")
    suspend fun deleteServer(@Path("t") tenantId: String, @Path("id") serverId: String): Ack

    @GET("api/tenants/{t}/servers/{id}/details")
    suspend fun serverDetails(@Path("t") tenantId: String, @Path("id") serverId: String): ServerDetails

    @GET("api/tenants/{t}/servers/{id}/settings")
    suspend fun serverSettings(@Path("t") tenantId: String, @Path("id") serverId: String): ServerSettings

    @PATCH("api/tenants/{t}/servers/{id}/settings")
    suspend fun updateServerSettings(
        @Path("t") tenantId: String,
        @Path("id") serverId: String,
        @Body body: UpdateSettingsRequest,
    ): ServerSettings

    @POST("api/tenants/{t}/servers/{id}/settings/reinstall")
    suspend fun reinstallServer(@Path("t") tenantId: String, @Path("id") serverId: String): Ack

    @PATCH("api/tenants/{t}/servers/{id}/resources")
    suspend fun updateServerResources(
        @Path("t") tenantId: String,
        @Path("id") serverId: String,
        @Body body: UpdateResourcesRequest,
    ): ResourceLimits

    @GET("api/tenants/{t}/servers/{id}/startup")
    suspend fun startup(@Path("t") tenantId: String, @Path("id") serverId: String): StartupConfig

    @PATCH("api/tenants/{t}/servers/{id}/startup")
    suspend fun updateStartup(
        @Path("t") tenantId: String,
        @Path("id") serverId: String,
        @Body body: UpdateStartupRequest,
    ): StartupConfig

    @GET("api/tenants/{t}/servers/{id}/activity")
    suspend fun serverActivity(@Path("t") tenantId: String, @Path("id") serverId: String): Items<ActivityEntry>

    @GET("api/tenants/{t}/servers/{id}/schedules")
    suspend fun schedules(@Path("t") tenantId: String, @Path("id") serverId: String): Items<Schedule>

    @POST("api/tenants/{t}/servers/{id}/schedules")
    suspend fun createSchedule(
        @Path("t") tenantId: String,
        @Path("id") serverId: String,
        @Body body: CreateScheduleRequest,
    ): Schedule

    @DELETE("api/tenants/{t}/servers/{id}/schedules/{scheduleId}")
    suspend fun deleteSchedule(
        @Path("t") tenantId: String,
        @Path("id") serverId: String,
        @Path("scheduleId") scheduleId: Int,
    ): Ack

    // --- files ---
    @GET("api/tenants/{t}/servers/{id}/files")
    suspend fun filesList(
        @Path("t") tenantId: String,
        @Path("id") serverId: String,
        @Query("path") path: String = "/",
    ): FilesListResponse

    @GET("api/tenants/{t}/servers/{id}/files/contents")
    suspend fun fileContents(
        @Path("t") tenantId: String,
        @Path("id") serverId: String,
        @Query("path") path: String,
    ): FileContentsResponse

    @POST("api/tenants/{t}/servers/{id}/files/write")
    suspend fun writeFile(
        @Path("t") tenantId: String,
        @Path("id") serverId: String,
        @Body body: altare.console.data.model.WriteFileRequest,
    ): Ack

    @POST("api/tenants/{t}/servers/{id}/files/directories")
    suspend fun createDirectory(
        @Path("t") tenantId: String,
        @Path("id") serverId: String,
        @Body body: CreateDirectoryRequest,
    ): Ack

    @POST("api/tenants/{t}/servers/{id}/files/delete")
    suspend fun deleteFiles(
        @Path("t") tenantId: String,
        @Path("id") serverId: String,
        @Body body: DeleteFilesRequest,
    ): Ack

    @POST("api/tenants/{t}/servers/{id}/files/rename")
    suspend fun renameFile(
        @Path("t") tenantId: String,
        @Path("id") serverId: String,
        @Body body: RenameFileRequest,
    ): Ack

    @POST("api/tenants/{t}/servers/{id}/files/uploads/url")
    suspend fun fileUploadUrl(
        @Path("t") tenantId: String,
        @Path("id") serverId: String,
        @Body body: altare.console.data.model.UploadUrlRequest,
    ): UrlResponse

    @GET("api/tenants/{t}/servers/{id}/files/download")
    suspend fun fileDownloadUrl(
        @Path("t") tenantId: String,
        @Path("id") serverId: String,
        @Query("path") path: String,
    ): UrlResponse

    // --- backups ---
    @GET("api/tenants/{t}/servers/{id}/backups")
    suspend fun backups(@Path("t") tenantId: String, @Path("id") serverId: String): Items<Backup>

    @POST("api/tenants/{t}/servers/{id}/backups")
    suspend fun createBackup(
        @Path("t") tenantId: String,
        @Path("id") serverId: String,
        @Body body: CreateBackupRequest,
    ): Backup

    @POST("api/tenants/{t}/servers/{id}/backups/{backupId}/download")
    suspend fun backupDownloadUrl(
        @Path("t") tenantId: String,
        @Path("id") serverId: String,
        @Path("backupId") backupId: String,
    ): UrlResponse

    @DELETE("api/tenants/{t}/servers/{id}/backups/{backupId}")
    suspend fun deleteBackup(
        @Path("t") tenantId: String,
        @Path("id") serverId: String,
        @Path("backupId") backupId: String,
    ): Ack

    // --- console control (server-side relay) ---
    @POST("api/core/control/servers/{id}/command")
    suspend fun sendCommand(@Path("id") serverId: String, @Body body: CommandRequest): Ack

    @POST("api/core/control/servers/{id}/power")
    suspend fun sendPower(@Path("id") serverId: String, @Body body: PowerControlRequest): Ack
}
