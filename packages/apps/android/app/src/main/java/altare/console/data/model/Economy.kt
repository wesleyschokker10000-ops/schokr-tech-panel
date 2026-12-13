package altare.console.data.model

import kotlinx.serialization.Serializable

// --- Wallet ---

@Serializable
data class WalletInfo(
    val balanceCents: Long = 0,
    val paymentsEnabled: Boolean = false,
    val handle: String? = null,
)

@Serializable
data class WalletTransaction(
    val id: String,
    val tenantId: String? = null,
    val amountCents: Long = 0,
    val type: String = "",
    val counterpartyTenantId: String? = null,
    val counterpartyHandle: String? = null,
    val description: String? = null,
    val createdAt: String? = null,
)

@Serializable
data class WalletTransferRequest(val to: String, val amountCents: Long)

@Serializable
data class WalletTransferResult(val ok: Boolean = false, val balanceCents: Long = 0)

@Serializable
data class WalletPocket(
    val id: String,
    val tenantId: String? = null,
    val name: String = "",
    val color: String = "",
    val icon: String = "",
    val type: String = "",
    val balanceCents: Long = 0,
    val interestRatePerDay: Double = 0.0,
    val stakingDurationDays: Int? = null,
    val lockedUntil: String? = null,
    val lastInterestAt: String? = null,
    val createdAt: String? = null,
    val updatedAt: String? = null,
)

// --- Store ---

@Serializable
data class StorePrices(
    val memoryMb: Double = 0.0,
    val diskMb: Double = 0.0,
    val cpuPercent: Double = 0.0,
    val serverSlot: Double = 0.0,
)

@Serializable
data class StorePricesResponse(val prices: StorePrices = StorePrices())

@Serializable
data class StorePurchaseRequest(
    val memoryMb: Int? = null,
    val diskMb: Int? = null,
    val cpuPercent: Int? = null,
    val serverSlots: Int? = null,
)

@Serializable
data class StorePurchaseResult(
    val ok: Boolean = false,
    val balanceCents: Long = 0,
    val extras: ResourceLimits = ResourceLimits(),
)

// --- Rewards ---

@Serializable
data class DailyStatus(
    val canClaim: Boolean = false,
    val lastClaimISO: String? = null,
    val currentStreak: Int = 0,
    val nextStreak: Int = 0,
    val baseRewardCents: Long = 0,
    val streakBonusCents: Long = 0,
    val totalRewardCents: Long = 0,
)

@Serializable
data class AfkStatus(
    val activeCount: Int = 0,
    val ratePerMinuteCents: Double = 0.0,
    val partyMultiplier: Double = 1.0,
    val estimatedPerMinuteCents: Double = 0.0,
)

@Serializable
data class RewardsStatus(
    val daily: DailyStatus = DailyStatus(),
    val afk: AfkStatus = AfkStatus(),
)

@Serializable
data class RewardsClaimResult(
    val ok: Boolean = false,
    val balanceCents: Long = 0,
    val baseRewardCents: Long = 0,
    val streakBonusCents: Long = 0,
    val totalRewardCents: Long = 0,
    val newStreak: Int = 0,
)

@Serializable
data class ReferralInfo(
    val referralCode: String = "",
    val referralLink: String = "",
    val totalReferred: Int = 0,
    val totalEarnedCents: Long = 0,
)

@Serializable
data class ReferralEntry(
    val id: String,
    val referredName: String = "",
    val referredTenantName: String = "",
    val referrerCreditsCents: Long = 0,
    val referredCreditsCents: Long = 0,
    val createdAt: String? = null,
)

@Serializable
data class LeaderboardEntry(
    val tenantId: String,
    val tenantName: String = "",
    val owner: String = "",
    val creditsCents: Long = 0,
)

// --- Billing ---

@Serializable
data class CheckoutRequest(val amountUsdCents: Long)

@Serializable
data class CheckoutResponse(val url: String = "", val sessionId: String = "")

@Serializable
data class Purchase(
    val id: String,
    val stripeSessionId: String? = null,
    val amountUsdCents: Long = 0,
    val creditsCents: Long = 0,
    val status: String = "",
    val createdAt: String? = null,
    val completedAt: String? = null,
)
