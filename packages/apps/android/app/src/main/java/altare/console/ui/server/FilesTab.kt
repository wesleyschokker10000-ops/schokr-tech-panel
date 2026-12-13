package altare.console.ui.server

import android.content.ContentResolver
import android.net.Uri
import android.provider.OpenableColumns
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.material.icons.filled.UploadFile
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.ui.platform.LocalContext
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.automirrored.filled.InsertDriveFile
import androidx.compose.material.icons.filled.CreateNewFolder
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material.icons.filled.DriveFileRenameOutline
import androidx.compose.material.icons.filled.Folder
import androidx.compose.material.icons.filled.FolderOpen
import androidx.compose.material.icons.filled.MoreVert
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import altare.console.data.model.FileEntry
import altare.console.data.remote.ApiResult
import altare.console.data.repository.ServerRepository
import altare.console.ui.appViewModel
import altare.console.ui.components.LoadingScreen
import altare.console.ui.components.PrimaryButton
import altare.console.ui.components.SecondaryButton
import altare.console.ui.theme.ConsoleTextStyle
import altare.console.ui.util.formatBytes
import altare.console.ui.util.relativeTime

// --- Path helpers (kept top-level so the VM and UI agree on joining rules) ---

/** Join a directory path and a child name, collapsing any duplicate slashes. */
private fun joinPath(dir: String, name: String): String {
    val base = dir.trimEnd('/')
    return if (base.isEmpty()) "/$name" else "$base/$name"
}

/** The parent directory of [path], or "/" when already at (or above) root. */
private fun parentPath(path: String): String {
    val trimmed = path.trimEnd('/')
    if (trimmed.isEmpty() || trimmed == "/") return "/"
    val idx = trimmed.lastIndexOf('/')
    return if (idx <= 0) "/" else trimmed.substring(0, idx)
}

/** Heuristic: treat as editable text if mime is null/empty or starts with "text", and not huge. */
private fun FileEntry.looksEditable(): Boolean {
    if (!isFile || isSymlink) return false
    val m = mime?.lowercase()
    val textyMime = m.isNullOrBlank() ||
        m.startsWith("text") ||
        m == "application/json" ||
        m == "application/xml" ||
        m == "application/x-yaml" ||
        m == "application/yaml" ||
        m == "application/javascript" ||
        m == "inode/x-empty"
    // Guard against opening a multi-megabyte binary in a text field.
    return textyMime && size <= 1_000_000L
}

data class FileEditing(
    val path: String,
    val content: String,
    val saving: Boolean = false,
)

data class FilesUiState(
    val path: String = "/",
    val entries: List<FileEntry> = emptyList(),
    val loading: Boolean = true,
    val error: String? = null,
    val message: String? = null,
    val editing: FileEditing? = null,
    val editorLoading: Boolean = false,
    val uploading: Boolean = false,
)

class FilesViewModel(
    private val servers: ServerRepository,
    private val tenantId: String,
    private val serverId: String,
) : ViewModel() {

    private val _ui = MutableStateFlow(FilesUiState())
    val ui: StateFlow<FilesUiState> = _ui.asStateFlow()

    init {
        load("/")
    }

    fun load(path: String) {
        _ui.update { it.copy(path = path, loading = true, error = null, editing = null, editorLoading = false) }
        viewModelScope.launch {
            when (val r = servers.files(tenantId, serverId, path)) {
                is ApiResult.Success -> _ui.update {
                    it.copy(entries = sortEntries(r.data), loading = false, error = null)
                }
                is ApiResult.Failure -> _ui.update {
                    it.copy(entries = emptyList(), loading = false, error = r.message)
                }
            }
        }
    }

    fun refresh() = load(_ui.value.path)

    fun enterDirectory(entry: FileEntry) = load(joinPath(_ui.value.path, entry.name))

    fun goUp() = load(parentPath(_ui.value.path))

    fun openFile(entry: FileEntry) {
        val full = joinPath(_ui.value.path, entry.name)
        _ui.update { it.copy(editorLoading = true, error = null) }
        viewModelScope.launch {
            when (val r = servers.fileContents(tenantId, serverId, full)) {
                is ApiResult.Success -> _ui.update {
                    it.copy(editing = FileEditing(path = full, content = r.data.content), editorLoading = false)
                }
                is ApiResult.Failure -> _ui.update {
                    it.copy(editorLoading = false, message = r.message)
                }
            }
        }
    }

    fun editContent(content: String) {
        _ui.update { state -> state.editing?.let { state.copy(editing = it.copy(content = content)) } ?: state }
    }

    fun closeEditor() = _ui.update { it.copy(editing = null, editorLoading = false) }

    fun saveFile() {
        val editing = _ui.value.editing ?: return
        if (editing.saving) return
        _ui.update { it.copy(editing = editing.copy(saving = true)) }
        viewModelScope.launch {
            when (val r = servers.writeFile(tenantId, serverId, editing.path, editing.content)) {
                is ApiResult.Success -> _ui.update {
                    it.copy(editing = it.editing?.copy(saving = false), message = "Saved")
                }
                is ApiResult.Failure -> _ui.update {
                    it.copy(editing = it.editing?.copy(saving = false), message = r.message)
                }
            }
        }
    }

    fun createDirectory(name: String) {
        val trimmed = name.trim()
        if (trimmed.isEmpty()) return
        val dir = _ui.value.path
        viewModelScope.launch {
            when (val r = servers.createDirectory(tenantId, serverId, dir, trimmed)) {
                is ApiResult.Success -> {
                    _ui.update { it.copy(message = "Folder created") }
                    load(dir)
                }
                is ApiResult.Failure -> _ui.update { it.copy(message = r.message) }
            }
        }
    }

    fun deleteEntry(entry: FileEntry) {
        val dir = _ui.value.path
        val full = joinPath(dir, entry.name)
        viewModelScope.launch {
            when (val r = servers.deleteFiles(tenantId, serverId, listOf(full))) {
                is ApiResult.Success -> {
                    _ui.update { it.copy(message = "Deleted ${entry.name}") }
                    load(dir)
                }
                is ApiResult.Failure -> _ui.update { it.copy(message = r.message) }
            }
        }
    }

    fun renameEntry(entry: FileEntry, newName: String) {
        val target = newName.trim()
        if (target.isEmpty() || target == entry.name) return
        val dir = _ui.value.path
        val from = joinPath(dir, entry.name)
        val to = joinPath(dir, target)
        viewModelScope.launch {
            when (val r = servers.renameFile(tenantId, serverId, from, to)) {
                is ApiResult.Success -> {
                    _ui.update { it.copy(message = "Renamed") }
                    load(dir)
                }
                is ApiResult.Failure -> _ui.update { it.copy(message = r.message) }
            }
        }
    }

    fun uploadFile(resolver: ContentResolver, uri: Uri) {
        if (_ui.value.uploading) return
        val dir = _ui.value.path
        _ui.update { it.copy(uploading = true) }
        viewModelScope.launch {
            val name = withContext(Dispatchers.IO) { queryName(resolver, uri) } ?: "upload.bin"
            val mime = resolver.getType(uri)
            val size = withContext(Dispatchers.IO) { querySize(resolver, uri) }
            when (val r = servers.uploadFile(tenantId, serverId, dir, name, mime, size) { resolver.openInputStream(uri) }) {
                is ApiResult.Success -> {
                    _ui.update { it.copy(uploading = false, message = "Uploaded $name") }
                    load(dir)
                }
                is ApiResult.Failure -> _ui.update { it.copy(uploading = false, message = r.message) }
            }
        }
    }

    private fun queryName(resolver: ContentResolver, uri: Uri): String? =
        resolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { c ->
            if (c.moveToFirst() && !c.isNull(0)) c.getString(0) else null
        }

    private fun querySize(resolver: ContentResolver, uri: Uri): Long =
        resolver.query(uri, arrayOf(OpenableColumns.SIZE), null, null, null)?.use { c ->
            if (c.moveToFirst() && !c.isNull(0)) c.getLong(0) else -1L
        } ?: -1L

    fun messageShown() = _ui.update { it.copy(message = null) }

    private fun sortEntries(items: List<FileEntry>): List<FileEntry> =
        items.sortedWith(compareBy({ it.isFile }, { it.name.lowercase() }))
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun FilesTab(
    tenantId: String,
    serverId: String,
    canEdit: Boolean,
    modifier: Modifier = Modifier,
) {
    val vm: FilesViewModel = appViewModel(key = "files-$serverId") { c ->
        FilesViewModel(c.serverRepository, tenantId, serverId)
    }
    val ui by vm.ui.collectAsStateWithLifecycle()
    val snackbar = remember { SnackbarHostState() }
    val context = LocalContext.current
    val pickFile = rememberLauncherForActivityResult(ActivityResultContracts.GetContent()) { uri: Uri? ->
        if (uri != null) vm.uploadFile(context.contentResolver, uri)
    }

    LaunchedEffect(ui.message) {
        ui.message?.let {
            snackbar.showSnackbar(it)
            vm.messageShown()
        }
    }

    // Dialog / confirmation state lives in the UI layer.
    var showNewFolder by remember { mutableStateOf(false) }
    var renameTarget by remember { mutableStateOf<FileEntry?>(null) }
    var deleteTarget by remember { mutableStateOf<FileEntry?>(null) }

    Box(modifier.fillMaxSize()) {
        val editing = ui.editing
        when {
            editing != null -> FileEditor(
                editing = editing,
                canEdit = canEdit,
                onChange = vm::editContent,
                onSave = vm::saveFile,
                onClose = vm::closeEditor,
            )

            ui.loading && ui.entries.isEmpty() -> LoadingScreen()

            ui.error != null && ui.entries.isEmpty() -> altare.console.ui.components.FullScreenMessage(
                title = "Couldn't load files",
                subtitle = ui.error,
                icon = Icons.Filled.FolderOpen,
                actionText = "Retry",
                onAction = vm::refresh,
            )

            else -> Column(Modifier.fillMaxSize()) {
                Breadcrumb(
                    path = ui.path,
                    canEdit = canEdit,
                    uploading = ui.uploading,
                    onUp = vm::goUp,
                    onRefresh = vm::refresh,
                    onNewFolder = { showNewFolder = true },
                    onUpload = { pickFile.launch("*/*") },
                )
                HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
                if (ui.uploading) {
                    LinearProgressIndicator(Modifier.fillMaxWidth())
                }

                if (ui.entries.isEmpty()) {
                    altare.console.ui.components.FullScreenMessage(
                        title = "Empty folder",
                        subtitle = "There are no files in this directory.",
                        icon = Icons.Filled.FolderOpen,
                    )
                } else {
                    LazyColumn(
                        modifier = Modifier.fillMaxSize(),
                        contentPadding = PaddingValues(16.dp),
                        verticalArrangement = Arrangement.spacedBy(12.dp),
                    ) {
                        items(ui.entries, key = { it.name }) { entry ->
                            FileRow(
                                entry = entry,
                                canEdit = canEdit,
                                onClick = {
                                    if (!entry.isFile) {
                                        vm.enterDirectory(entry)
                                    } else if (entry.looksEditable()) {
                                        vm.openFile(entry)
                                    }
                                },
                                onRename = { renameTarget = entry },
                                onDelete = { deleteTarget = entry },
                            )
                        }
                    }
                }
            }
        }

        SnackbarHost(snackbar, modifier = Modifier.align(Alignment.BottomCenter))
    }

    if (showNewFolder) {
        TextInputDialog(
            title = "New folder",
            label = "Folder name",
            confirmText = "Create",
            onConfirm = { name ->
                vm.createDirectory(name)
                showNewFolder = false
            },
            onDismiss = { showNewFolder = false },
        )
    }

    renameTarget?.let { target ->
        TextInputDialog(
            title = "Rename",
            label = "New name",
            confirmText = "Rename",
            initial = target.name,
            onConfirm = { name ->
                vm.renameEntry(target, name)
                renameTarget = null
            },
            onDismiss = { renameTarget = null },
        )
    }

    deleteTarget?.let { target ->
        AlertDialog(
            onDismissRequest = { deleteTarget = null },
            title = { Text("Delete ${target.name}?") },
            text = {
                Text(
                    if (target.isFile) "This file will be permanently deleted."
                    else "This folder and all of its contents will be permanently deleted.",
                )
            },
            confirmButton = {
                TextButton(onClick = {
                    vm.deleteEntry(target)
                    deleteTarget = null
                }) {
                    Text("Delete", color = MaterialTheme.colorScheme.error)
                }
            },
            dismissButton = {
                TextButton(onClick = { deleteTarget = null }) { Text("Cancel") }
            },
        )
    }
}

@Composable
private fun Breadcrumb(
    path: String,
    canEdit: Boolean,
    uploading: Boolean,
    onUp: () -> Unit,
    onRefresh: () -> Unit,
    onNewFolder: () -> Unit,
    onUpload: () -> Unit,
) {
    val atRoot = path.trimEnd('/').isEmpty()
    Row(
        Modifier.fillMaxWidth().padding(start = 12.dp, end = 4.dp, top = 4.dp, bottom = 4.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        IconButton(onClick = onUp, enabled = !atRoot) {
            Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Up to parent folder")
        }
        Text(
            text = if (atRoot) "/" else path,
            style = ConsoleTextStyle,
            color = MaterialTheme.colorScheme.onSurface,
            maxLines = 1,
            modifier = Modifier.weight(1f),
        )
        if (canEdit) {
            IconButton(onClick = onUpload, enabled = !uploading) {
                Icon(Icons.Filled.UploadFile, contentDescription = "Upload file")
            }
            IconButton(onClick = onNewFolder) {
                Icon(Icons.Filled.CreateNewFolder, contentDescription = "New folder")
            }
        }
        IconButton(onClick = onRefresh) {
            Icon(Icons.Filled.Refresh, contentDescription = "Refresh")
        }
    }
}

@Composable
private fun FileRow(
    entry: FileEntry,
    canEdit: Boolean,
    onClick: () -> Unit,
    onRename: () -> Unit,
    onDelete: () -> Unit,
) {
    val isDir = !entry.isFile
    val editableFile = entry.isFile && entry.looksEditable()
    val clickable = isDir || editableFile

    Surface(
        shape = androidx.compose.foundation.shape.RoundedCornerShape(14.dp),
        color = MaterialTheme.colorScheme.surfaceContainerHigh,
        modifier = Modifier
            .fillMaxWidth()
            .then(if (clickable) Modifier.clickable(onClick = onClick) else Modifier),
    ) {
        Row(
            Modifier.padding(start = 14.dp, end = 4.dp).padding(vertical = 12.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Icon(
                imageVector = if (isDir) Icons.Filled.Folder else Icons.AutoMirrored.Filled.InsertDriveFile,
                contentDescription = null,
                tint = if (isDir) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.size(24.dp),
            )
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(
                    entry.name,
                    style = MaterialTheme.typography.bodyLarge,
                    fontWeight = FontWeight.Medium,
                    maxLines = 1,
                    color = MaterialTheme.colorScheme.onSurface,
                )
                if (entry.isFile) {
                    Text(
                        "${formatBytes(entry.size)} · ${relativeTime(entry.modifiedAt)}",
                        style = MaterialTheme.typography.labelMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                } else {
                    Text(
                        "Folder · ${relativeTime(entry.modifiedAt)}",
                        style = MaterialTheme.typography.labelMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            }
            if (canEdit) {
                RowOverflowMenu(onRename = onRename, onDelete = onDelete)
            }
        }
    }
}

@Composable
private fun RowOverflowMenu(onRename: () -> Unit, onDelete: () -> Unit) {
    var expanded by remember { mutableStateOf(false) }
    Box {
        IconButton(onClick = { expanded = true }) {
            Icon(Icons.Filled.MoreVert, contentDescription = "Actions")
        }
        DropdownMenu(expanded = expanded, onDismissRequest = { expanded = false }) {
            DropdownMenuItem(
                text = { Text("Rename") },
                leadingIcon = { Icon(Icons.Filled.DriveFileRenameOutline, contentDescription = null) },
                onClick = {
                    expanded = false
                    onRename()
                },
            )
            DropdownMenuItem(
                text = { Text("Delete", color = MaterialTheme.colorScheme.error) },
                leadingIcon = {
                    Icon(Icons.Filled.Delete, contentDescription = null, tint = MaterialTheme.colorScheme.error)
                },
                onClick = {
                    expanded = false
                    onDelete()
                },
            )
        }
    }
}

@Composable
private fun FileEditor(
    editing: FileEditing,
    canEdit: Boolean,
    onChange: (String) -> Unit,
    onSave: () -> Unit,
    onClose: () -> Unit,
) {
    Column(Modifier.fillMaxSize().padding(12.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            IconButton(onClick = onClose) {
                Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back to files")
            }
            Text(
                editing.path,
                style = MaterialTheme.typography.titleSmall,
                fontWeight = FontWeight.SemiBold,
                maxLines = 1,
                color = MaterialTheme.colorScheme.onSurface,
                modifier = Modifier.weight(1f),
            )
        }

        OutlinedTextField(
            value = editing.content,
            onValueChange = onChange,
            modifier = Modifier.fillMaxWidth().weight(1f),
            textStyle = ConsoleTextStyle,
            readOnly = !canEdit,
            label = { Text(if (canEdit) "Contents" else "Contents (read-only)") },
        )

        if (canEdit) {
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                SecondaryButton(
                    text = "Back",
                    onClick = onClose,
                    modifier = Modifier.weight(1f),
                    leadingIcon = Icons.AutoMirrored.Filled.ArrowBack,
                )
                PrimaryButton(
                    text = "Save",
                    onClick = onSave,
                    modifier = Modifier.weight(1f),
                    loading = editing.saving,
                    enabled = !editing.saving,
                )
            }
        } else {
            SecondaryButton(
                text = "Back to files",
                onClick = onClose,
                modifier = Modifier.fillMaxWidth(),
                leadingIcon = Icons.AutoMirrored.Filled.ArrowBack,
            )
        }
    }
}

@Composable
private fun TextInputDialog(
    title: String,
    label: String,
    confirmText: String,
    onConfirm: (String) -> Unit,
    onDismiss: () -> Unit,
    initial: String = "",
) {
    var value by remember { mutableStateOf(initial) }
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(title) },
        text = {
            OutlinedTextField(
                value = value,
                onValueChange = { value = it },
                label = { Text(label) },
                singleLine = true,
                modifier = Modifier.fillMaxWidth(),
            )
        },
        confirmButton = {
            TextButton(
                onClick = { onConfirm(value) },
                enabled = value.isNotBlank(),
            ) { Text(confirmText) }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) { Text("Cancel") }
        },
    )
}
