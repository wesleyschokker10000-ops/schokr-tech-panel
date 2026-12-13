package altare.console.ui.servers

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.Dns
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ExposedDropdownMenuBox
import androidx.compose.material3.ExposedDropdownMenuDefaults
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import altare.console.data.model.CreateServerRequest
import altare.console.data.model.EggInfo
import altare.console.data.model.LocationInfo
import altare.console.data.model.ResourceLimits
import altare.console.data.remote.ApiResult
import altare.console.data.repository.ServerRepository
import altare.console.data.repository.TenantRepository
import altare.console.ui.appViewModel
import altare.console.ui.components.FullScreenMessage
import altare.console.ui.components.LoadingScreen
import altare.console.ui.components.PrimaryButton
import altare.console.ui.components.SectionCard
import altare.console.ui.util.formatMegabytes

data class CreateServerUiState(
    val loading: Boolean = true,
    val error: String? = null,
    val eggs: List<EggInfo> = emptyList(),
    val locations: List<LocationInfo> = emptyList(),
    val remaining: ResourceLimits = ResourceLimits(),
    // form fields
    val name: String = "",
    val selectedEgg: EggInfo? = null,
    val selectedLocation: LocationInfo? = null,
    val memoryMb: String = "",
    val diskMb: String = "",
    val cpuPercent: String = "",
    // submission
    val creating: Boolean = false,
    val createError: String? = null,
)

class CreateServerViewModel(
    private val serverRepo: ServerRepository,
    private val tenantRepo: TenantRepository,
    private val tenantId: String,
) : ViewModel() {

    private val _ui = MutableStateFlow(CreateServerUiState())
    val ui: StateFlow<CreateServerUiState> = _ui.asStateFlow()

    init {
        load()
    }

    fun load() {
        _ui.update { it.copy(loading = true, error = null) }
        viewModelScope.launch {
            when (val eggsRes = serverRepo.eggs()) {
                is ApiResult.Success -> _ui.update { it.copy(eggs = eggsRes.data) }
                is ApiResult.Failure -> {
                    _ui.update { it.copy(loading = false, error = eggsRes.message) }
                    return@launch
                }
            }
            when (val locRes = serverRepo.locations()) {
                is ApiResult.Success -> _ui.update { it.copy(locations = locRes.data) }
                is ApiResult.Failure -> {
                    _ui.update { it.copy(loading = false, error = locRes.message) }
                    return@launch
                }
            }
            when (val resRes = tenantRepo.resources(tenantId)) {
                is ApiResult.Success -> _ui.update {
                    it.copy(loading = false, error = null, remaining = resRes.data.remaining)
                }
                is ApiResult.Failure -> _ui.update { it.copy(loading = false, error = resRes.message) }
            }
        }
    }

    fun onName(value: String) = _ui.update { it.copy(name = value, createError = null) }
    fun onEgg(egg: EggInfo) = _ui.update { it.copy(selectedEgg = egg, createError = null) }
    fun onLocation(location: LocationInfo) = _ui.update { it.copy(selectedLocation = location, createError = null) }
    fun onMemory(value: String) = _ui.update { it.copy(memoryMb = value.filter(Char::isDigit), createError = null) }
    fun onDisk(value: String) = _ui.update { it.copy(diskMb = value.filter(Char::isDigit), createError = null) }
    fun onCpu(value: String) = _ui.update { it.copy(cpuPercent = value.filter(Char::isDigit), createError = null) }

    fun create(onCreated: () -> Unit) {
        val s = _ui.value
        val egg = s.selectedEgg ?: return
        val location = s.selectedLocation ?: return
        val memory = s.memoryMb.toIntOrNull() ?: return
        val disk = s.diskMb.toIntOrNull() ?: return
        val cpu = s.cpuPercent.toIntOrNull() ?: return

        _ui.update { it.copy(creating = true, createError = null) }
        viewModelScope.launch {
            val body = CreateServerRequest(
                name = s.name.trim(),
                eggId = egg.eggId,
                memoryMb = memory,
                diskMb = disk,
                cpuPercent = cpu,
                location = location.slug,
            )
            when (val r = serverRepo.create(tenantId, body)) {
                is ApiResult.Success -> {
                    _ui.update { it.copy(creating = false, createError = null) }
                    onCreated()
                }
                is ApiResult.Failure -> _ui.update { it.copy(creating = false, createError = r.message) }
            }
        }
    }
}

private fun CreateServerUiState.isValid(): Boolean {
    val memory = memoryMb.toIntOrNull()
    val disk = diskMb.toIntOrNull()
    val cpu = cpuPercent.toIntOrNull()
    return name.isNotBlank() &&
        selectedEgg != null &&
        selectedLocation != null &&
        memory != null && memory > 0 && memory <= remaining.memoryMb &&
        disk != null && disk > 0 && disk <= remaining.diskMb &&
        cpu != null && cpu > 0 && cpu <= remaining.cpuPercent
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun CreateServerScreen(
    tenantId: String,
    onBack: () -> Unit,
    onCreated: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val vm: CreateServerViewModel = appViewModel(key = "create-server-$tenantId") { c ->
        CreateServerViewModel(c.serverRepository, c.tenantRepository, tenantId)
    }
    val ui by vm.ui.collectAsStateWithLifecycle()

    Scaffold(
        modifier = modifier,
        topBar = {
            TopAppBar(
                title = { Text("New server") },
                navigationIcon = {
                    IconButton(onClick = onBack) {
                        Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back")
                    }
                },
            )
        },
    ) { padding ->
        Box(Modifier.fillMaxSize().padding(padding)) {
            when {
                ui.loading -> LoadingScreen()
                ui.error != null -> FullScreenMessage(
                    title = "Couldn't load options",
                    subtitle = ui.error,
                    icon = Icons.Filled.Dns,
                    actionText = "Retry",
                    onAction = { vm.load() },
                )
                else -> CreateServerForm(
                    ui = ui,
                    onName = vm::onName,
                    onEgg = vm::onEgg,
                    onLocation = vm::onLocation,
                    onMemory = vm::onMemory,
                    onDisk = vm::onDisk,
                    onCpu = vm::onCpu,
                    onCreate = { vm.create(onCreated) },
                )
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun CreateServerForm(
    ui: CreateServerUiState,
    onName: (String) -> Unit,
    onEgg: (EggInfo) -> Unit,
    onLocation: (LocationInfo) -> Unit,
    onMemory: (String) -> Unit,
    onDisk: (String) -> Unit,
    onCpu: (String) -> Unit,
    onCreate: () -> Unit,
) {
    Column(
        Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        SectionCard(title = "Details") {
            OutlinedTextField(
                value = ui.name,
                onValueChange = onName,
                label = { Text("Server name") },
                singleLine = true,
                modifier = Modifier.fillMaxWidth(),
            )

            EggPicker(eggs = ui.eggs, selected = ui.selectedEgg, onSelect = onEgg)

            LocationPicker(locations = ui.locations, selected = ui.selectedLocation, onSelect = onLocation)
        }

        SectionCard(title = "Resources") {
            ResourceField(
                value = ui.memoryMb,
                onValueChange = onMemory,
                label = "Memory (MB)",
                remainingHint = "Remaining: ${formatMegabytes(ui.remaining.memoryMb)}",
            )
            ResourceField(
                value = ui.diskMb,
                onValueChange = onDisk,
                label = "Disk (MB)",
                remainingHint = "Remaining: ${formatMegabytes(ui.remaining.diskMb)}",
            )
            ResourceField(
                value = ui.cpuPercent,
                onValueChange = onCpu,
                label = "CPU (%)",
                remainingHint = "Remaining: ${ui.remaining.cpuPercent}%",
            )
        }

        if (ui.createError != null) {
            Text(
                ui.createError,
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.error,
            )
        }

        PrimaryButton(
            text = "Create server",
            onClick = onCreate,
            modifier = Modifier.fillMaxWidth(),
            enabled = ui.isValid(),
            loading = ui.creating,
        )
    }
}

@Composable
private fun ResourceField(
    value: String,
    onValueChange: (String) -> Unit,
    label: String,
    remainingHint: String,
) {
    OutlinedTextField(
        value = value,
        onValueChange = onValueChange,
        label = { Text(label) },
        supportingText = { Text(remainingHint) },
        singleLine = true,
        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
        modifier = Modifier.fillMaxWidth(),
    )
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun EggPicker(
    eggs: List<EggInfo>,
    selected: EggInfo?,
    onSelect: (EggInfo) -> Unit,
) {
    var expanded by remember { mutableStateOf(false) }
    ExposedDropdownMenuBox(
        expanded = expanded,
        onExpandedChange = { expanded = it },
        modifier = Modifier.fillMaxWidth(),
    ) {
        OutlinedTextField(
            value = selected?.name ?: "",
            onValueChange = {},
            readOnly = true,
            label = { Text("Software (egg)") },
            placeholder = { Text("Select software") },
            trailingIcon = { ExposedDropdownMenuDefaults.TrailingIcon(expanded = expanded) },
            modifier = Modifier
                .menuAnchor(androidx.compose.material3.MenuAnchorType.PrimaryNotEditable)
                .fillMaxWidth(),
        )
        ExposedDropdownMenu(expanded = expanded, onDismissRequest = { expanded = false }) {
            eggs.forEach { egg ->
                DropdownMenuItem(
                    text = { Text(egg.name) },
                    onClick = {
                        onSelect(egg)
                        expanded = false
                    },
                )
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun LocationPicker(
    locations: List<LocationInfo>,
    selected: LocationInfo?,
    onSelect: (LocationInfo) -> Unit,
) {
    var expanded by remember { mutableStateOf(false) }
    ExposedDropdownMenuBox(
        expanded = expanded,
        onExpandedChange = { expanded = it },
        modifier = Modifier.fillMaxWidth(),
    ) {
        OutlinedTextField(
            value = selected?.name ?: "",
            onValueChange = {},
            readOnly = true,
            label = { Text("Location") },
            placeholder = { Text("Select location") },
            trailingIcon = { ExposedDropdownMenuDefaults.TrailingIcon(expanded = expanded) },
            modifier = Modifier
                .menuAnchor(androidx.compose.material3.MenuAnchorType.PrimaryNotEditable)
                .fillMaxWidth(),
        )
        ExposedDropdownMenu(expanded = expanded, onDismissRequest = { expanded = false }) {
            locations.forEach { location ->
                DropdownMenuItem(
                    text = { Text(location.name) },
                    onClick = {
                        onSelect(location)
                        expanded = false
                    },
                )
            }
        }
    }
}
