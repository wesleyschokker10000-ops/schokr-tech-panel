package altare.console.data.repository

import altare.console.data.model.ActivityEntry
import altare.console.data.model.Ack
import altare.console.data.model.Backup
import altare.console.data.model.CreateBackupRequest
import altare.console.data.model.CreateDirectoryRequest
import altare.console.data.model.CreateScheduleRequest
import altare.console.data.model.CreateServerRequest
import altare.console.data.model.CreateServerResponse
import altare.console.data.model.DeleteFilesRequest
import altare.console.data.model.FileContentsResponse
import altare.console.data.model.FileEntry
import altare.console.data.model.RenameFileRequest
import altare.console.data.model.Schedule
import altare.console.data.model.ServerDetails
import altare.console.data.model.ServerSettings
import altare.console.data.model.ServerSummary
import altare.console.data.model.StartupConfig
import altare.console.data.model.UpdateResourcesRequest
import altare.console.data.model.UpdateSettingsRequest
import altare.console.data.model.UpdateStartupRequest
import altare.console.data.model.UrlResponse
import altare.console.data.model.UploadUrlRequest
import altare.console.data.model.WriteFileRequest
import altare.console.data.remote.ApiProvider
import altare.console.data.remote.ApiResult
import altare.console.data.remote.map
import altare.console.data.remote.safeCall
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaTypeOrNull
import okhttp3.MultipartBody
import okhttp3.Request
import okhttp3.RequestBody
import okio.BufferedSink
import okio.source
import java.io.IOException
import java.io.InputStream

/** Everything under a server: list/detail/settings/startup/files/backups/etc. */
class ServerRepository(private val provider: ApiProvider) {

    suspend fun list(tenantId: String): ApiResult<List<ServerSummary>> =
        safeCall(provider.json) { provider.api().servers(tenantId) }.map { it.items }

    suspend fun eggs(): ApiResult<List<altare.console.data.model.EggInfo>> =
        safeCall(provider.json) { provider.api().eggs() }.map { it.items }

    suspend fun locations(): ApiResult<List<altare.console.data.model.LocationInfo>> =
        safeCall(provider.json) { provider.api().locations() }.map { it.items }

    suspend fun create(tenantId: String, body: CreateServerRequest): ApiResult<CreateServerResponse> =
        safeCall(provider.json) { provider.api().createServer(tenantId, body) }

    suspend fun delete(tenantId: String, serverId: String): ApiResult<Ack> =
        safeCall(provider.json) { provider.api().deleteServer(tenantId, serverId) }

    suspend fun details(tenantId: String, serverId: String): ApiResult<ServerDetails> =
        safeCall(provider.json) { provider.api().serverDetails(tenantId, serverId) }

    suspend fun settings(tenantId: String, serverId: String): ApiResult<ServerSettings> =
        safeCall(provider.json) { provider.api().serverSettings(tenantId, serverId) }

    suspend fun updateSettings(
        tenantId: String,
        serverId: String,
        name: String?,
        description: String?,
    ): ApiResult<ServerSettings> =
        safeCall(provider.json) {
            provider.api().updateServerSettings(tenantId, serverId, UpdateSettingsRequest(name, description))
        }

    suspend fun reinstall(tenantId: String, serverId: String): ApiResult<Ack> =
        safeCall(provider.json) { provider.api().reinstallServer(tenantId, serverId) }

    suspend fun updateResources(
        tenantId: String,
        serverId: String,
        memoryMb: Int,
        diskMb: Int,
        cpuPercent: Int,
    ): ApiResult<*> =
        safeCall(provider.json) {
            provider.api().updateServerResources(tenantId, serverId, UpdateResourcesRequest(memoryMb, diskMb, cpuPercent))
        }

    suspend fun startup(tenantId: String, serverId: String): ApiResult<StartupConfig> =
        safeCall(provider.json) { provider.api().startup(tenantId, serverId) }

    suspend fun updateStartup(tenantId: String, serverId: String, body: UpdateStartupRequest): ApiResult<StartupConfig> =
        safeCall(provider.json) { provider.api().updateStartup(tenantId, serverId, body) }

    suspend fun activity(tenantId: String, serverId: String): ApiResult<List<ActivityEntry>> =
        safeCall(provider.json) { provider.api().serverActivity(tenantId, serverId) }.map { it.items }

    suspend fun schedules(tenantId: String, serverId: String): ApiResult<List<Schedule>> =
        safeCall(provider.json) { provider.api().schedules(tenantId, serverId) }.map { it.items }

    suspend fun createSchedule(tenantId: String, serverId: String, body: CreateScheduleRequest): ApiResult<Schedule> =
        safeCall(provider.json) { provider.api().createSchedule(tenantId, serverId, body) }

    suspend fun deleteSchedule(tenantId: String, serverId: String, scheduleId: Int): ApiResult<Ack> =
        safeCall(provider.json) { provider.api().deleteSchedule(tenantId, serverId, scheduleId) }

    // --- files ---
    suspend fun files(tenantId: String, serverId: String, path: String): ApiResult<List<FileEntry>> =
        safeCall(provider.json) { provider.api().filesList(tenantId, serverId, path) }.map { it.items }

    suspend fun fileContents(tenantId: String, serverId: String, path: String): ApiResult<FileContentsResponse> =
        safeCall(provider.json) { provider.api().fileContents(tenantId, serverId, path) }

    suspend fun writeFile(tenantId: String, serverId: String, path: String, content: String): ApiResult<Ack> =
        safeCall(provider.json) { provider.api().writeFile(tenantId, serverId, WriteFileRequest(path, content)) }

    suspend fun createDirectory(tenantId: String, serverId: String, path: String, name: String): ApiResult<Ack> =
        safeCall(provider.json) { provider.api().createDirectory(tenantId, serverId, CreateDirectoryRequest(path, name)) }

    suspend fun deleteFiles(tenantId: String, serverId: String, paths: List<String>): ApiResult<Ack> =
        safeCall(provider.json) { provider.api().deleteFiles(tenantId, serverId, DeleteFilesRequest(paths)) }

    suspend fun renameFile(tenantId: String, serverId: String, from: String, to: String): ApiResult<Ack> =
        safeCall(provider.json) { provider.api().renameFile(tenantId, serverId, RenameFileRequest(from, to)) }

    suspend fun fileDownloadUrl(tenantId: String, serverId: String, path: String): ApiResult<UrlResponse> =
        safeCall(provider.json) { provider.api().fileDownloadUrl(tenantId, serverId, path) }

    /**
     * Upload a file into [directory]. Two steps, mirroring the web client:
     * 1) ask the panel for a presigned Wings upload URL, then
     * 2) stream the file to it as multipart `file` with a bare client (no auth header).
     * The file is streamed from [openStream] so large uploads don't load into memory.
     * Wings places the file in the directory baked into the signed URL; as a fallback
     * we best-effort move `/<name>` into [directory] (ignoring failures).
     */
    suspend fun uploadFile(
        tenantId: String,
        serverId: String,
        directory: String,
        fileName: String,
        mimeType: String?,
        contentLength: Long,
        openStream: () -> InputStream?,
    ): ApiResult<Ack> {
        val urlRes = safeCall(provider.json) {
            provider.api().fileUploadUrl(tenantId, serverId, UploadUrlRequest(directory))
        }
        val uploadUrl = when (urlRes) {
            is ApiResult.Success -> urlRes.data.url
            is ApiResult.Failure -> return urlRes
        }
        if (uploadUrl.isBlank()) return ApiResult.Failure("The server did not return an upload URL.")

        val sent = withContext(Dispatchers.IO) {
            try {
                val media = (mimeType ?: "application/octet-stream").toMediaTypeOrNull()
                val fileBody = object : RequestBody() {
                    override fun contentType() = media
                    override fun contentLength() = if (contentLength > 0) contentLength else -1L
                    override fun writeTo(sink: BufferedSink) {
                        val input = openStream() ?: throw IOException("Unable to read the selected file.")
                        input.use { sink.writeAll(it.source()) }
                    }
                }
                val multipart = MultipartBody.Builder()
                    .setType(MultipartBody.FORM)
                    .addFormDataPart("file", fileName, fileBody)
                    .build()
                val request = Request.Builder().url(uploadUrl).post(multipart).build()
                provider.uploadClient.newCall(request).execute().use { resp ->
                    if (resp.isSuccessful) ApiResult.Success(Ack(ok = true))
                    else ApiResult.Failure("Upload failed (HTTP ${resp.code}).", resp.code)
                }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                ApiResult.Failure(e.message ?: "Upload failed.")
            }
        }
        if (sent is ApiResult.Failure) return sent

        val dir = directory.trimEnd('/')
        if (dir.isNotEmpty()) {
            val from = "/$fileName"
            val to = "$dir/$fileName"
            if (from != to) renameFile(tenantId, serverId, from, to)
        }
        return ApiResult.Success(Ack(ok = true))
    }

    // --- backups ---
    suspend fun backups(tenantId: String, serverId: String): ApiResult<List<Backup>> =
        safeCall(provider.json) { provider.api().backups(tenantId, serverId) }.map { it.items }

    suspend fun createBackup(tenantId: String, serverId: String, name: String?): ApiResult<Backup> =
        safeCall(provider.json) { provider.api().createBackup(tenantId, serverId, CreateBackupRequest(name)) }

    suspend fun backupDownloadUrl(tenantId: String, serverId: String, backupId: String): ApiResult<UrlResponse> =
        safeCall(provider.json) { provider.api().backupDownloadUrl(tenantId, serverId, backupId) }

    suspend fun deleteBackup(tenantId: String, serverId: String, backupId: String): ApiResult<Ack> =
        safeCall(provider.json) { provider.api().deleteBackup(tenantId, serverId, backupId) }
}
