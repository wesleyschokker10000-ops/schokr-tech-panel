package altare.console.data.model

import kotlinx.serialization.Serializable

/** File listing entry. */
@Serializable
data class FileEntry(
    val name: String,
    val mode: String = "",
    val size: Long = 0,
    val isFile: Boolean = true,
    val isSymlink: Boolean = false,
    val mime: String? = null,
    val modifiedAt: String? = null,
)

@Serializable
data class FilesListResponse(
    val directory: String = "/",
    val items: List<FileEntry> = emptyList(),
)

@Serializable
data class FileContentsResponse(val path: String = "", val content: String = "")

@Serializable
data class WriteFileRequest(val path: String, val content: String)

@Serializable
data class CreateDirectoryRequest(val path: String, val name: String)

@Serializable
data class DeleteFilesRequest(val paths: List<String>)

@Serializable
data class RenameFileRequest(val from: String, val to: String)

/** Body for requesting a presigned upload URL targeting [directory]. */
@Serializable
data class UploadUrlRequest(val directory: String)

@Serializable
data class SignedUrlResponse(val url: String)

// --- Backups ---

@Serializable
data class Backup(
    val id: String,
    val name: String = "",
    val status: String = "processing",
    val sizeBytes: Long? = null,
    val checksumSha256: String? = null,
    val createdAt: String? = null,
    val completedAt: String? = null,
) {
    val isComplete: Boolean get() = status == "completed"
}

@Serializable
data class CreateBackupRequest(val name: String? = null)

@Serializable
data class SnapshotsState(
    val enabled: Boolean = false,
    val times: List<String> = emptyList(),
)
