package altare.console.ui.rewards

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Bolt
import androidx.compose.material.icons.filled.ContentCopy
import androidx.compose.material.icons.filled.EmojiEvents
import androidx.compose.material.icons.filled.Redeem
import androidx.compose.material.icons.filled.Share
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Snackbar
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import altare.console.data.model.LeaderboardEntry
import altare.console.data.model.ReferralInfo
import altare.console.data.model.RewardsStatus
import altare.console.data.remote.ApiResult
import altare.console.data.repository.EconomyRepository
import altare.console.ui.appViewModel
import altare.console.ui.components.FullScreenMessage
import altare.console.ui.components.LoadingScreen
import altare.console.ui.components.MetricStat
import altare.console.ui.components.PrimaryButton
import altare.console.ui.components.SectionCard
import altare.console.ui.components.SecondaryButton
import altare.console.ui.util.formatCredits
import altare.console.ui.util.relativeTime

data class RewardsUiState(
    val loading: Boolean = true,
    val refreshing: Boolean = false,
    val claiming: Boolean = false,
    val rewards: RewardsStatus? = null,
    val referral: ReferralInfo? = null,
    val leaderboard: List<LeaderboardEntry> = emptyList(),
    val error: String? = null,
    val message: String? = null,
    val afkActive: Boolean = false,
    val afkStarting: Boolean = false,
)

class RewardsViewModel(
    private val repo: EconomyRepository,
    private val tenantId: String,
) : ViewModel() {

    private val _ui = MutableStateFlow(RewardsUiState())
    val ui: StateFlow<RewardsUiState> = _ui.asStateFlow()

    init {
        load()
    }

    fun load(isRefresh: Boolean = false) {
        _ui.update {
            it.copy(
                loading = !isRefresh && it.rewards == null,
                refreshing = isRefresh,
                error = null,
            )
        }
        viewModelScope.launch {
            var error: String? = null

            when (val r = repo.rewards(tenantId)) {
                is ApiResult.Success -> _ui.update { it.copy(rewards = r.data) }
                is ApiResult.Failure -> error = r.message
            }
            when (val r = repo.referral(tenantId)) {
                is ApiResult.Success -> _ui.update { it.copy(referral = r.data) }
                is ApiResult.Failure -> if (error == null) error = r.message
            }
            when (val r = repo.leaderboard()) {
                is ApiResult.Success -> _ui.update { it.copy(leaderboard = r.data) }
                is ApiResult.Failure -> if (error == null) error = r.message
            }

            _ui.update { it.copy(loading = false, refreshing = false, error = error) }
        }
    }

    fun claimDaily() {
        if (_ui.value.claiming) return
        _ui.update { it.copy(claiming = true, message = null) }
        viewModelScope.launch {
            when (val r = repo.claimDaily(tenantId)) {
                is ApiResult.Success -> {
                    _ui.update {
                        it.copy(
                            claiming = false,
                            message = "Claimed ${formatCredits(r.data.totalRewardCents)}",
                        )
                    }
                    refreshRewards()
                }
                is ApiResult.Failure -> _ui.update { it.copy(claiming = false, error = r.message) }
            }
        }
    }

    private suspend fun refreshRewards() {
        when (val r = repo.rewards(tenantId)) {
            is ApiResult.Success -> _ui.update { it.copy(rewards = r.data) }
            is ApiResult.Failure -> Unit
        }
    }

    private var afkJob: Job? = null

    /** Toggle the AFK earning session. */
    fun toggleAfk() {
        if (_ui.value.afkActive) stopAfk() else startAfk()
    }

    private fun startAfk() {
        if (_ui.value.afkStarting || _ui.value.afkActive) return
        _ui.update { it.copy(afkStarting = true, error = null) }
        viewModelScope.launch {
            when (val r = repo.afkStart(tenantId)) {
                is ApiResult.Success -> {
                    _ui.update { it.copy(afkStarting = false, afkActive = true, message = "AFK session started") }
                    refreshRewards()
                    startHeartbeats()
                }
                is ApiResult.Failure -> _ui.update { it.copy(afkStarting = false, error = r.message) }
            }
        }
    }

    private fun startHeartbeats() {
        afkJob?.cancel()
        // viewModelScope here is tied to the MAIN nav entry, so heartbeats keep flowing
        // across tab switches and while the app is backgrounded — until the user stops or
        // signs out. The server expires presence ~70s after the last heartbeat.
        afkJob = viewModelScope.launch {
            while (isActive) {
                delay(30_000)
                repo.afkHeartbeat(tenantId)
                refreshRewards()
            }
        }
    }

    private fun stopAfk() {
        afkJob?.cancel()
        afkJob = null
        _ui.update { it.copy(afkActive = false, message = "AFK session stopped") }
        viewModelScope.launch {
            repo.afkStop(tenantId)
            refreshRewards()
        }
    }

    override fun onCleared() {
        super.onCleared()
        afkJob?.cancel()
    }

    fun messageShown() = _ui.update { it.copy(message = null) }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun RewardsScreen(tenantId: String, modifier: Modifier = Modifier) {
    val vm: RewardsViewModel = appViewModel(key = "rewards-$tenantId") { c ->
        RewardsViewModel(c.economyRepository, tenantId)
    }
    val ui by vm.ui.collectAsStateWithLifecycle()
    val snackbar = remember { SnackbarHostState() }

    ui.message?.let { msg ->
        LaunchedEffect(msg) {
            snackbar.showSnackbar(msg)
            vm.messageShown()
        }
    }

    Box(modifier.fillMaxSize()) {
        when {
            ui.loading -> LoadingScreen()
            ui.error != null && ui.rewards == null -> FullScreenMessage(
                title = "Couldn't load rewards",
                subtitle = ui.error,
                icon = Icons.Filled.Redeem,
                actionText = "Retry",
                onAction = { vm.load() },
            )
            else -> PullToRefreshBox(
                isRefreshing = ui.refreshing,
                onRefresh = { vm.load(isRefresh = true) },
                modifier = Modifier.fillMaxSize(),
            ) {
                LazyColumn(
                    modifier = Modifier.fillMaxSize(),
                    contentPadding = PaddingValues(16.dp),
                    verticalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    ui.rewards?.let { rewards ->
                        item { DailyRewardCard(rewards, claiming = ui.claiming, onClaim = { vm.claimDaily() }) }
                        item {
                            AfkCard(
                                rewards = rewards,
                                active = ui.afkActive,
                                starting = ui.afkStarting,
                                onToggle = vm::toggleAfk,
                            )
                        }
                    }
                    ui.referral?.let { referral ->
                        item { ReferralCard(referral) }
                    }
                    item {
                        Text(
                            "Leaderboard",
                            style = MaterialTheme.typography.titleSmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            modifier = Modifier.padding(top = 4.dp, start = 4.dp),
                        )
                    }
                    if (ui.leaderboard.isEmpty()) {
                        item {
                            Text(
                                "No leaderboard entries yet.",
                                style = MaterialTheme.typography.bodyMedium,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                                modifier = Modifier.padding(start = 4.dp),
                            )
                        }
                    } else {
                        itemsIndexed(ui.leaderboard, key = { _, e -> e.tenantId }) { index, entry ->
                            LeaderboardRow(rank = index + 1, entry = entry)
                        }
                    }
                }
            }
        }

        SnackbarHost(
            hostState = snackbar,
            modifier = Modifier.align(Alignment.BottomCenter),
        ) { Snackbar(it) }
    }
}

@Composable
private fun DailyRewardCard(rewards: RewardsStatus, claiming: Boolean, onClaim: () -> Unit) {
    val daily = rewards.daily
    SectionCard(title = "Daily reward") {
        Row(horizontalArrangement = Arrangement.spacedBy(12.dp), modifier = Modifier.fillMaxWidth()) {
            MetricStat(
                label = "Reward",
                value = formatCredits(daily.totalRewardCents),
                accent = MaterialTheme.colorScheme.primary,
                modifier = Modifier.weight(1f),
            )
            MetricStat(
                label = "Streak",
                value = daily.currentStreak.toString(),
                modifier = Modifier.weight(1f),
            )
            MetricStat(
                label = "Next streak",
                value = daily.nextStreak.toString(),
                modifier = Modifier.weight(1f),
            )
        }
        if (daily.canClaim) {
            PrimaryButton(
                text = "Claim",
                onClick = onClaim,
                enabled = !claiming,
                loading = claiming,
                leadingIcon = Icons.Filled.Redeem,
                modifier = Modifier.fillMaxWidth(),
            )
        } else {
            Text(
                "Come back tomorrow" +
                    (daily.lastClaimISO?.let { " — last claimed ${relativeTime(it)}" } ?: ""),
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
    }
}

@Composable
private fun AfkCard(
    rewards: RewardsStatus,
    active: Boolean,
    starting: Boolean,
    onToggle: () -> Unit,
) {
    val afk = rewards.afk
    SectionCard(title = "AFK rewards") {
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Box(
                Modifier
                    .size(10.dp)
                    .clip(CircleShape)
                    .background(
                        if (active) MaterialTheme.colorScheme.primary
                        else MaterialTheme.colorScheme.onSurfaceVariant.copy(alpha = 0.4f),
                    ),
            )
            Text(
                if (active) "Earning credits while the app stays open" else "Not earning",
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
        Row(horizontalArrangement = Arrangement.spacedBy(12.dp), modifier = Modifier.fillMaxWidth()) {
            MetricStat(
                label = "AFK now",
                value = afk.activeCount.toString(),
                modifier = Modifier.weight(1f),
            )
            MetricStat(
                label = "Per minute",
                value = formatCredits(afk.estimatedPerMinuteCents.toLong()),
                accent = MaterialTheme.colorScheme.primary,
                modifier = Modifier.weight(1f),
            )
            MetricStat(
                label = "Party x",
                value = "${afk.partyMultiplier}x",
                modifier = Modifier.weight(1f),
            )
        }
        if (active) {
            SecondaryButton(
                text = "Stop earning",
                onClick = onToggle,
                modifier = Modifier.fillMaxWidth(),
            )
        } else {
            PrimaryButton(
                text = "Start earning",
                onClick = onToggle,
                enabled = !starting,
                loading = starting,
                leadingIcon = Icons.Filled.Bolt,
                modifier = Modifier.fillMaxWidth(),
            )
        }
    }
}

@Composable
private fun ReferralCard(referral: ReferralInfo) {
    val clipboard = LocalClipboardManager.current
    val uriHandler = LocalUriHandler.current
    SectionCard(title = "Referrals") {
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween,
        ) {
            Column {
                Text(
                    "Your code",
                    style = MaterialTheme.typography.labelMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                Text(
                    referral.referralCode,
                    style = MaterialTheme.typography.titleMedium,
                    fontFamily = FontFamily.Monospace,
                    fontWeight = FontWeight.SemiBold,
                )
            }
            IconButton(onClick = { clipboard.setText(AnnotatedString(referral.referralCode)) }) {
                Icon(Icons.Filled.ContentCopy, contentDescription = "Copy referral code")
            }
        }
        Row(horizontalArrangement = Arrangement.spacedBy(12.dp), modifier = Modifier.fillMaxWidth()) {
            MetricStat(
                label = "Referred",
                value = referral.totalReferred.toString(),
                modifier = Modifier.weight(1f),
            )
            MetricStat(
                label = "Earned",
                value = formatCredits(referral.totalEarnedCents),
                accent = MaterialTheme.colorScheme.primary,
                modifier = Modifier.weight(1f),
            )
        }
        SecondaryButton(
            text = "Share invite link",
            onClick = { uriHandler.openUri(referral.referralLink) },
            leadingIcon = Icons.Filled.Share,
            modifier = Modifier.fillMaxWidth(),
        )
    }
}

@Composable
private fun LeaderboardRow(rank: Int, entry: LeaderboardEntry) {
    val accent: Color? = when (rank) {
        1 -> MaterialTheme.colorScheme.primary
        2, 3 -> MaterialTheme.colorScheme.tertiary
        else -> null
    }
    Surface(
        shape = RoundedCornerShape(16.dp),
        color = MaterialTheme.colorScheme.surfaceContainer,
        modifier = Modifier.fillMaxWidth(),
    ) {
        Row(
            Modifier.padding(horizontal = 16.dp, vertical = 12.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Box(
                Modifier
                    .size(32.dp)
                    .clip(CircleShape)
                    .background(
                        (accent ?: MaterialTheme.colorScheme.onSurfaceVariant).copy(alpha = 0.16f),
                    ),
                contentAlignment = Alignment.Center,
            ) {
                Text(
                    "$rank",
                    style = MaterialTheme.typography.labelLarge,
                    fontWeight = FontWeight.Bold,
                    color = accent ?: MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
            Column(Modifier.weight(1f)) {
                Text(
                    entry.tenantName,
                    style = MaterialTheme.typography.titleSmall,
                    fontWeight = FontWeight.SemiBold,
                )
                Text(
                    entry.owner,
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
            Spacer(Modifier.width(8.dp))
            Text(
                formatCredits(entry.creditsCents),
                style = MaterialTheme.typography.titleSmall,
                fontWeight = FontWeight.SemiBold,
                color = accent ?: MaterialTheme.colorScheme.onSurface,
            )
        }
    }
}
