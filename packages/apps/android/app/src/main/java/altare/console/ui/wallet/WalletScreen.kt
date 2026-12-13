package altare.console.ui.wallet

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Remove
import androidx.compose.material.icons.filled.SwapHoriz
import androidx.compose.material.icons.outlined.AccountBalanceWallet
import androidx.compose.material.icons.outlined.Bolt
import androidx.compose.material.icons.outlined.Memory
import androidx.compose.material.icons.automirrored.outlined.ReceiptLong
import androidx.compose.material.icons.outlined.Storage
import androidx.compose.material.icons.outlined.Dns
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.text.font.FontWeight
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
import altare.console.data.model.StorePrices
import altare.console.data.model.StorePurchaseRequest
import altare.console.data.model.WalletInfo
import altare.console.data.model.WalletTransaction
import altare.console.data.remote.ApiResult
import altare.console.data.repository.EconomyRepository
import altare.console.ui.appViewModel
import altare.console.ui.components.FullScreenMessage
import altare.console.ui.components.LoadingScreen
import altare.console.ui.components.PrimaryButton
import altare.console.ui.components.SecondaryButton
import altare.console.ui.components.SectionCard
import altare.console.ui.util.formatCredits
import altare.console.ui.util.formatUsd
import altare.console.ui.util.relativeTime

// --- ViewModel ---

/** Quantities the user has staged in the "Buy resources" section. */
data class StoreCart(
    val memoryMb: Int = 0,
    val diskMb: Int = 0,
    val cpuPercent: Int = 0,
    val serverSlots: Int = 0,
) {
    val isEmpty: Boolean get() = memoryMb == 0 && diskMb == 0 && cpuPercent == 0 && serverSlots == 0
}

data class WalletUiState(
    val loading: Boolean = true,
    val wallet: WalletInfo? = null,
    val prices: StorePrices? = null,
    val transactions: List<WalletTransaction> = emptyList(),
    val error: String? = null,
    val cart: StoreCart = StoreCart(),
    val checkoutBusy: Boolean = false,
    val purchaseBusy: Boolean = false,
    val transferBusy: Boolean = false,
    val message: String? = null,
)

class WalletViewModel(
    private val economyRepo: EconomyRepository,
    private val tenantId: String,
) : ViewModel() {

    private val _ui = MutableStateFlow(WalletUiState())
    val ui: StateFlow<WalletUiState> = _ui.asStateFlow()

    init {
        load()
    }

    fun load() {
        _ui.update { it.copy(loading = it.wallet == null, error = null) }
        viewModelScope.launch {
            when (val r = economyRepo.wallet(tenantId)) {
                is ApiResult.Success -> _ui.update { it.copy(wallet = r.data, loading = false, error = null) }
                is ApiResult.Failure -> {
                    _ui.update { it.copy(loading = false, error = r.message) }
                    return@launch
                }
            }
            when (val r = economyRepo.storePrices(tenantId)) {
                is ApiResult.Success -> _ui.update { it.copy(prices = r.data) }
                is ApiResult.Failure -> _ui.update { it.copy(message = r.message) }
            }
            when (val r = economyRepo.transactions(tenantId)) {
                is ApiResult.Success -> _ui.update { it.copy(transactions = r.data.items) }
                is ApiResult.Failure -> _ui.update { it.copy(message = r.message) }
            }
        }
    }

    private fun refreshWallet() {
        viewModelScope.launch {
            when (val r = economyRepo.wallet(tenantId)) {
                is ApiResult.Success -> _ui.update { it.copy(wallet = r.data) }
                is ApiResult.Failure -> _ui.update { it.copy(message = r.message) }
            }
            when (val r = economyRepo.transactions(tenantId)) {
                is ApiResult.Success -> _ui.update { it.copy(transactions = r.data.items) }
                is ApiResult.Failure -> Unit
            }
        }
    }

    /** Starts a Stripe checkout for [amountUsdCents]; delivers the URL to [onUrl] to open. */
    fun checkout(amountUsdCents: Long, onUrl: (String) -> Unit) {
        if (amountUsdCents <= 0) return
        _ui.update { it.copy(checkoutBusy = true) }
        viewModelScope.launch {
            when (val r = economyRepo.checkout(tenantId, amountUsdCents)) {
                is ApiResult.Success -> {
                    _ui.update { it.copy(checkoutBusy = false, message = "Opening secure checkout…") }
                    if (r.data.url.isNotBlank()) onUrl(r.data.url)
                }
                is ApiResult.Failure -> _ui.update { it.copy(checkoutBusy = false, message = r.message) }
            }
        }
    }

    // --- Cart steppers ---

    fun stepMemory(deltaMb: Int) = _ui.update {
        it.copy(cart = it.cart.copy(memoryMb = (it.cart.memoryMb + deltaMb).coerceAtLeast(0)))
    }

    fun stepDisk(deltaMb: Int) = _ui.update {
        it.copy(cart = it.cart.copy(diskMb = (it.cart.diskMb + deltaMb).coerceAtLeast(0)))
    }

    fun stepCpu(deltaPercent: Int) = _ui.update {
        it.copy(cart = it.cart.copy(cpuPercent = (it.cart.cpuPercent + deltaPercent).coerceAtLeast(0)))
    }

    fun stepSlots(delta: Int) = _ui.update {
        it.copy(cart = it.cart.copy(serverSlots = (it.cart.serverSlots + delta).coerceAtLeast(0)))
    }

    fun clearCart() = _ui.update { it.copy(cart = StoreCart()) }

    /** Estimated cost in credit-cents for the current cart given the current prices. */
    fun estimatedCostCents(): Long {
        val p = _ui.value.prices ?: return 0L
        val c = _ui.value.cart
        val total = c.memoryMb * p.memoryMb +
            c.diskMb * p.diskMb +
            c.cpuPercent * p.cpuPercent +
            c.serverSlots * p.serverSlot
        return total.toLong()
    }

    fun purchaseResources() {
        val cart = _ui.value.cart
        if (cart.isEmpty) return
        _ui.update { it.copy(purchaseBusy = true) }
        viewModelScope.launch {
            val body = StorePurchaseRequest(
                memoryMb = cart.memoryMb.takeIf { it > 0 },
                diskMb = cart.diskMb.takeIf { it > 0 },
                cpuPercent = cart.cpuPercent.takeIf { it > 0 },
                serverSlots = cart.serverSlots.takeIf { it > 0 },
            )
            when (val r = economyRepo.storePurchase(tenantId, body)) {
                is ApiResult.Success -> {
                    _ui.update {
                        it.copy(
                            purchaseBusy = false,
                            cart = StoreCart(),
                            wallet = it.wallet?.copy(balanceCents = r.data.balanceCents),
                            message = if (r.data.ok) "Resources added to your team" else "Purchase failed",
                        )
                    }
                    refreshWallet()
                }
                is ApiResult.Failure -> _ui.update { it.copy(purchaseBusy = false, message = r.message) }
            }
        }
    }

    /** [credits] is a whole-credit amount; the API expects cents, so we send credits * 100. */
    fun transfer(to: String, credits: Long) {
        if (to.isBlank() || credits <= 0) return
        _ui.update { it.copy(transferBusy = true) }
        viewModelScope.launch {
            when (val r = economyRepo.transfer(tenantId, to.trim(), credits * 100)) {
                is ApiResult.Success -> {
                    _ui.update {
                        it.copy(
                            transferBusy = false,
                            wallet = it.wallet?.copy(balanceCents = r.data.balanceCents),
                            message = if (r.data.ok) "Sent to @${to.trim()}" else "Transfer failed",
                        )
                    }
                    refreshWallet()
                }
                is ApiResult.Failure -> _ui.update { it.copy(transferBusy = false, message = r.message) }
            }
        }
    }

    fun messageShown() = _ui.update { it.copy(message = null) }
}

// --- Composables ---

@Composable
fun WalletScreen(tenantId: String, modifier: Modifier = Modifier) {
    val vm: WalletViewModel = appViewModel(key = "wallet-$tenantId") { c ->
        WalletViewModel(c.economyRepository, tenantId)
    }
    val ui by vm.ui.collectAsStateWithLifecycle()
    val uriHandler = LocalUriHandler.current

    // Auto-dismiss transient status messages so they don't linger across recompositions.
    LaunchedEffect(ui.message) {
        if (ui.message != null) {
            kotlinx.coroutines.delay(2500)
            vm.messageShown()
        }
    }

    var showAddCredits by rememberSaveable { mutableStateOf(false) }
    var showTransfer by rememberSaveable { mutableStateOf(false) }

    Box(modifier.fillMaxSize()) {
        when {
            ui.loading -> LoadingScreen()
            ui.error != null && ui.wallet == null -> FullScreenMessage(
                title = "Couldn't load wallet",
                subtitle = ui.error,
                icon = Icons.Outlined.AccountBalanceWallet,
                actionText = "Retry",
                onAction = { vm.load() },
            )
            else -> {
                val wallet = ui.wallet
                LazyColumn(
                    modifier = Modifier.fillMaxSize(),
                    contentPadding = PaddingValues(16.dp),
                    verticalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    item("balance") {
                        BalanceCard(
                            balanceCents = wallet?.balanceCents ?: 0,
                            handle = wallet?.handle,
                            onAddCredits = { showAddCredits = true },
                            onTransfer = { showTransfer = true },
                        )
                    }
                    item("message") {
                        ui.message?.let { msg ->
                            Text(
                                msg,
                                style = MaterialTheme.typography.bodyMedium,
                                color = MaterialTheme.colorScheme.primary,
                                modifier = Modifier.padding(horizontal = 4.dp),
                            )
                        }
                    }
                    item("store") {
                        BuyResourcesCard(ui = ui, vm = vm)
                    }
                    item("transactions-title") {
                        Text(
                            "Recent transactions",
                            style = MaterialTheme.typography.titleSmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            modifier = Modifier.padding(start = 4.dp, top = 4.dp),
                        )
                    }
                    if (ui.transactions.isEmpty()) {
                        item("transactions-empty") {
                            SectionCard {
                                Text(
                                    "No transactions yet.",
                                    style = MaterialTheme.typography.bodyMedium,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                )
                            }
                        }
                    } else {
                        items(ui.transactions, key = { it.id }) { tx ->
                            TransactionRow(tx)
                        }
                    }
                }
            }
        }
    }

    if (showAddCredits) {
        AddCreditsDialog(
            busy = ui.checkoutBusy,
            onDismiss = { showAddCredits = false },
            onConfirm = { usdCents ->
                vm.checkout(usdCents) { url -> uriHandler.openUri(url) }
                showAddCredits = false
            },
        )
    }

    if (showTransfer) {
        TransferDialog(
            busy = ui.transferBusy,
            onDismiss = { showTransfer = false },
            onConfirm = { handle, credits ->
                vm.transfer(handle, credits)
                showTransfer = false
            },
        )
    }
}

@Composable
private fun BalanceCard(
    balanceCents: Long,
    handle: String?,
    onAddCredits: () -> Unit,
    onTransfer: () -> Unit,
) {
    SectionCard {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Icon(
                Icons.Outlined.AccountBalanceWallet,
                contentDescription = null,
                tint = MaterialTheme.colorScheme.primary,
            )
            Text("Balance", style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        Text(
            "${formatCredits(balanceCents)} credits",
            style = MaterialTheme.typography.headlineMedium,
            fontWeight = FontWeight.Bold,
        )
        if (!handle.isNullOrBlank()) {
            Text(
                "@$handle",
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            PrimaryButton(
                text = "Add credits",
                onClick = onAddCredits,
                leadingIcon = Icons.Filled.Add,
                modifier = Modifier.weight(1f),
            )
            SecondaryButton(
                text = "Transfer",
                onClick = onTransfer,
                leadingIcon = Icons.Filled.SwapHoriz,
                modifier = Modifier.weight(1f),
            )
        }
    }
}

@Composable
private fun BuyResourcesCard(ui: WalletUiState, vm: WalletViewModel) {
    SectionCard(title = "Buy resources") {
        val prices = ui.prices
        if (prices == null) {
            Text(
                "Pricing unavailable right now.",
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            return@SectionCard
        }

        ResourceStepper(
            icon = Icons.Outlined.Memory,
            label = "Memory",
            valueText = "${ui.cart.memoryMb} MB",
            unitNote = "${formatCredits(prices.memoryMb.toLong())} cr / MB",
            onMinus = { vm.stepMemory(-256) },
            onPlus = { vm.stepMemory(256) },
        )
        ResourceStepper(
            icon = Icons.Outlined.Storage,
            label = "Disk",
            valueText = "${ui.cart.diskMb} MB",
            unitNote = "${formatCredits(prices.diskMb.toLong())} cr / MB",
            onMinus = { vm.stepDisk(-512) },
            onPlus = { vm.stepDisk(512) },
        )
        ResourceStepper(
            icon = Icons.Outlined.Bolt,
            label = "CPU",
            valueText = "${ui.cart.cpuPercent}%",
            unitNote = "${formatCredits(prices.cpuPercent.toLong())} cr / %",
            onMinus = { vm.stepCpu(-25) },
            onPlus = { vm.stepCpu(25) },
        )
        ResourceStepper(
            icon = Icons.Outlined.Dns,
            label = "Server slots",
            valueText = "${ui.cart.serverSlots}",
            unitNote = "${formatCredits(prices.serverSlot.toLong())} cr each",
            onMinus = { vm.stepSlots(-1) },
            onPlus = { vm.stepSlots(1) },
        )

        HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)

        Row(
            Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text("Estimated cost", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            Text(
                "${formatCredits(vm.estimatedCostCents())} credits",
                style = MaterialTheme.typography.titleMedium,
                fontWeight = FontWeight.SemiBold,
            )
        }

        PrimaryButton(
            text = "Purchase",
            onClick = vm::purchaseResources,
            enabled = !ui.cart.isEmpty,
            loading = ui.purchaseBusy,
            modifier = Modifier.fillMaxWidth(),
        )
    }
}

@Composable
private fun ResourceStepper(
    icon: androidx.compose.ui.graphics.vector.ImageVector,
    label: String,
    valueText: String,
    unitNote: String,
    onMinus: () -> Unit,
    onPlus: () -> Unit,
) {
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        Icon(icon, null, modifier = Modifier.size(20.dp), tint = MaterialTheme.colorScheme.onSurfaceVariant)
        Spacer(Modifier.width(10.dp))
        Column(Modifier.weight(1f)) {
            Text(label, style = MaterialTheme.typography.bodyMedium)
            Text(unitNote, style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        IconButton(onClick = onMinus) {
            Icon(Icons.Filled.Remove, "Decrease $label", tint = MaterialTheme.colorScheme.primary)
        }
        Text(
            valueText,
            style = MaterialTheme.typography.bodyLarge,
            fontWeight = FontWeight.Medium,
            modifier = Modifier.width(72.dp),
            textAlign = androidx.compose.ui.text.style.TextAlign.Center,
        )
        IconButton(onClick = onPlus) {
            Icon(Icons.Filled.Add, "Increase $label", tint = MaterialTheme.colorScheme.primary)
        }
    }
}

@Composable
private fun TransactionRow(tx: WalletTransaction) {
    SectionCard {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            Icon(
                Icons.AutoMirrored.Outlined.ReceiptLong,
                null,
                modifier = Modifier.size(20.dp),
                tint = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            Spacer(Modifier.width(12.dp))
            Column(Modifier.weight(1f)) {
                Text(
                    tx.description?.takeIf { it.isNotBlank() } ?: tx.type.ifBlank { "Transaction" },
                    style = MaterialTheme.typography.bodyLarge,
                )
                Text(
                    relativeTime(tx.createdAt),
                    style = MaterialTheme.typography.labelMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
            val positive = tx.amountCents >= 0
            val sign = if (positive) "+" else "−"
            Text(
                "$sign${formatCredits(kotlin.math.abs(tx.amountCents))}",
                style = MaterialTheme.typography.titleMedium,
                fontWeight = FontWeight.SemiBold,
                color = if (positive) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.error,
            )
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun AddCreditsDialog(
    busy: Boolean,
    onDismiss: () -> Unit,
    onConfirm: (amountUsdCents: Long) -> Unit,
) {
    val presets = listOf(5L, 10L, 25L, 50L)
    var selectedUsd by rememberSaveable { mutableStateOf(10L) }
    var custom by rememberSaveable { mutableStateOf("") }

    val customCents = custom.toDoubleOrNull()?.let { (it * 100).toLong() }
    val effectiveCents = customCents ?: (selectedUsd * 100)

    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("Add credits") },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    presets.forEach { usd ->
                        FilterChip(
                            selected = custom.isBlank() && selectedUsd == usd,
                            onClick = {
                                selectedUsd = usd
                                custom = ""
                            },
                            label = { Text("$$usd") },
                        )
                    }
                }
                OutlinedTextField(
                    value = custom,
                    onValueChange = { custom = it.filter { ch -> ch.isDigit() || ch == '.' } },
                    label = { Text("Custom amount (USD)") },
                    singleLine = true,
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                    modifier = Modifier.fillMaxWidth(),
                )
                Text(
                    "You'll pay ${formatUsd(effectiveCents)}. Your browser will open to complete payment securely with Stripe.",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        },
        confirmButton = {
            PrimaryButton(
                text = "Continue",
                onClick = { onConfirm(effectiveCents) },
                enabled = effectiveCents > 0,
                loading = busy,
            )
        },
        dismissButton = {
            TextButton(onClick = onDismiss) { Text("Cancel") }
        },
    )
}

@Composable
private fun TransferDialog(
    busy: Boolean,
    onDismiss: () -> Unit,
    onConfirm: (handle: String, credits: Long) -> Unit,
) {
    var handle by rememberSaveable { mutableStateOf("") }
    var amount by rememberSaveable { mutableStateOf("") }
    val credits = amount.toLongOrNull()
    val valid = handle.isNotBlank() && credits != null && credits > 0

    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("Transfer credits") },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                OutlinedTextField(
                    value = handle,
                    onValueChange = { handle = it.trim() },
                    label = { Text("Recipient handle") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth(),
                )
                OutlinedTextField(
                    value = amount,
                    onValueChange = { amount = it.filter { ch -> ch.isDigit() } },
                    label = { Text("Amount (credits)") },
                    singleLine = true,
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                    modifier = Modifier.fillMaxWidth(),
                )
            }
        },
        confirmButton = {
            PrimaryButton(
                text = "Send",
                onClick = { if (credits != null) onConfirm(handle, credits) },
                enabled = valid,
                loading = busy,
            )
        },
        dismissButton = {
            TextButton(onClick = onDismiss) { Text("Cancel") }
        },
    )
}
