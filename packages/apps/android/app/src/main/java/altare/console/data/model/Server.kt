package altare.console.data.model

import kotlinx.serialization.Serializable

/** GET /api/tenants/:t/servers item. */
@Serializable
data class ServerSummary(
    val id: String,
    val tenantId: String? = null,
    val pteroServerId: Long? = null,
    val pteroIdentifier: String? = null,
    val name: String,
    val eggId: Int? = null,
    val dockerImage: String? = null,
    val memoryMb: Int = 0,
    val diskMb: Int = 0,
    val cpuPercent: Int = 0,
    val locationId: Int? = null,
    val createdAt: String? = null,
)

@Serializable
data class SftpDetails(
    val host: String? = null,
    val port: Int? = null,
    val username: String? = null,
    val url: String? = null,
)

@Serializable
data class ServerNodeInfo(
    val name: String? = null,
    val fqdn: String? = null,
    val scheme: String? = null,
)

@Serializable
data class LocationRef(val id: Int, val slug: String, val name: String)

@Serializable
data class PrimaryAllocation(
    val id: Int? = null,
    val host: String? = null,
    val port: Int? = null,
    val isDefault: Boolean = false,
)

@Serializable
data class NetworkInfo(
    val primary: PrimaryAllocation? = null,
    val count: Int = 0,
)

/** GET /api/tenants/:t/servers/:id/details. */
@Serializable
data class ServerDetails(
    val id: String,
    val name: String,
    val description: String = "",
    val ip: String? = null,
    val network: NetworkInfo = NetworkInfo(),
    val node: ServerNodeInfo = ServerNodeInfo(),
    val location: LocationRef? = null,
    val sftp: SftpDetails = SftpDetails(),
)

/** GET/PATCH /api/tenants/:t/servers/:id/settings. */
@Serializable
data class ServerSettings(
    val id: String,
    val name: String,
    val description: String = "",
    val sftp: SftpDetails = SftpDetails(),
    val node: ServerNodeInfo = ServerNodeInfo(),
    val pteroServerId: Long? = null,
    val identifier: String? = null,
    val createdAt: String? = null,
)

@Serializable
data class CreateServerRequest(
    val name: String,
    val eggId: Int,
    val memoryMb: Int,
    val diskMb: Int,
    val cpuPercent: Int,
    val location: String,
)

@Serializable
data class UpdateSettingsRequest(val name: String? = null, val description: String? = null)

@Serializable
data class UpdateResourcesRequest(val memoryMb: Int, val diskMb: Int, val cpuPercent: Int)

// --- Startup ---

@Serializable
data class StartupServerRef(val id: String? = null, val name: String? = null)

@Serializable
data class StartupEggRef(val id: Int? = null, val name: String? = null)

@Serializable
data class StartupVariable(
    val key: String,
    val name: String = "",
    val description: String = "",
    val value: String = "",
    val defaultValue: String = "",
    val isEditable: Boolean = true,
    val rules: String? = null,
)

@Serializable
data class StartupConfig(
    val server: StartupServerRef = StartupServerRef(),
    val startup: String = "",
    val dockerImage: String = "",
    val environment: Map<String, String> = emptyMap(),
    val variables: List<StartupVariable> = emptyList(),
    val egg: StartupEggRef = StartupEggRef(),
)

@Serializable
data class StartupVarUpdate(val key: String, val value: String)

@Serializable
data class UpdateStartupRequest(
    val startup: String? = null,
    val dockerImage: String? = null,
    val variables: List<StartupVarUpdate>? = null,
)

// --- Network allocations ---

@Serializable
data class Allocation(
    val id: Int,
    val ip: String = "",
    val ipAlias: String? = null,
    val port: Int = 0,
    val notes: String? = null,
    val isPrimary: Boolean = false,
    val displayHost: String = "",
    val displayAddress: String = "",
)

// --- Activity ---

@Serializable
data class ActivityEntry(
    val uuid: String,
    val action: String = "",
    val description: String = "",
    val ip: String? = null,
    val occurredAt: String? = null,
)

// --- Schedules ---

@Serializable
data class Cron(
    val minute: String = "*",
    val hour: String = "*",
    val dayOfMonth: String = "*",
    val month: String = "*",
    val dayOfWeek: String = "*",
)

@Serializable
data class ScheduleTask(
    val id: Int,
    val sequenceId: Int = 0,
    val action: String = "command",
    val payload: String = "",
    val timeOffset: Int = 0,
    val isQueued: Boolean = false,
    val createdAt: String? = null,
    val updatedAt: String? = null,
)

@Serializable
data class Schedule(
    val id: Int,
    val name: String = "",
    val cron: Cron = Cron(),
    val isActive: Boolean = false,
    val isProcessing: Boolean = false,
    val lastRunAt: String? = null,
    val nextRunAt: String? = null,
    val createdAt: String? = null,
    val updatedAt: String? = null,
    val tasks: List<ScheduleTask> = emptyList(),
)

@Serializable
data class CreateScheduleRequest(
    val name: String,
    val minute: String,
    val hour: String,
    val day_of_month: String,
    val month: String,
    val day_of_week: String,
    val is_active: Boolean? = null,
)
