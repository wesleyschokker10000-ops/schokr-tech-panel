package altare.console.data.repository

import altare.console.data.model.Ack
import altare.console.data.model.CheckoutRequest
import altare.console.data.model.CheckoutResponse
import altare.console.data.model.LeaderboardEntry
import altare.console.data.model.Page
import altare.console.data.model.Purchase
import altare.console.data.model.ReferralEntry
import altare.console.data.model.ReferralInfo
import altare.console.data.model.RewardsClaimResult
import altare.console.data.model.RewardsStatus
import altare.console.data.model.StorePrices
import altare.console.data.model.StorePurchaseRequest
import altare.console.data.model.StorePurchaseResult
import altare.console.data.model.WalletInfo
import altare.console.data.model.WalletPocket
import altare.console.data.model.WalletTransaction
import altare.console.data.model.WalletTransferRequest
import altare.console.data.model.WalletTransferResult
import altare.console.data.remote.ApiProvider
import altare.console.data.remote.ApiResult
import altare.console.data.remote.map
import altare.console.data.remote.safeCall

/** Wallet, store, rewards, referrals, and Stripe billing. */
class EconomyRepository(private val provider: ApiProvider) {

    // wallet
    suspend fun wallet(tenantId: String): ApiResult<WalletInfo> =
        safeCall(provider.json) { provider.api().wallet(tenantId) }

    suspend fun transactions(tenantId: String, page: Int = 1): ApiResult<Page<WalletTransaction>> =
        safeCall(provider.json) { provider.api().walletTransactions(tenantId, page) }

    suspend fun transfer(tenantId: String, to: String, amountCents: Long): ApiResult<WalletTransferResult> =
        safeCall(provider.json) { provider.api().walletTransfer(tenantId, WalletTransferRequest(to.trim(), amountCents)) }

    suspend fun pockets(tenantId: String): ApiResult<List<WalletPocket>> =
        safeCall(provider.json) { provider.api().walletPockets(tenantId) }.map { it.items }

    // store
    suspend fun storePrices(tenantId: String): ApiResult<StorePrices> =
        safeCall(provider.json) { provider.api().storePrices(tenantId).prices }

    suspend fun storePurchase(tenantId: String, body: StorePurchaseRequest): ApiResult<StorePurchaseResult> =
        safeCall(provider.json) { provider.api().storePurchase(tenantId, body) }

    // rewards
    suspend fun rewards(tenantId: String): ApiResult<RewardsStatus> =
        safeCall(provider.json) { provider.api().rewards(tenantId) }

    suspend fun claimDaily(tenantId: String): ApiResult<RewardsClaimResult> =
        safeCall(provider.json) { provider.api().claimReward(tenantId) }

    // AFK session: start, then heartbeat periodically (presence times out ~70s server-side), then stop.
    suspend fun afkStart(tenantId: String): ApiResult<Ack> =
        safeCall(provider.json) { provider.api().afkStart(tenantId) }

    suspend fun afkHeartbeat(tenantId: String): ApiResult<Ack> =
        safeCall(provider.json) { provider.api().afkHeartbeat(tenantId) }

    suspend fun afkStop(tenantId: String): ApiResult<Ack> =
        safeCall(provider.json) { provider.api().afkStop(tenantId) }

    suspend fun leaderboard(): ApiResult<List<LeaderboardEntry>> =
        safeCall(provider.json) { provider.api().leaderboard() }.map { it.items }

    suspend fun referral(tenantId: String): ApiResult<ReferralInfo> =
        safeCall(provider.json) { provider.api().referral(tenantId) }

    suspend fun referrals(tenantId: String): ApiResult<List<ReferralEntry>> =
        safeCall(provider.json) { provider.api().referrals(tenantId) }.map { it.items }

    // billing
    suspend fun checkout(tenantId: String, amountUsdCents: Long): ApiResult<CheckoutResponse> =
        safeCall(provider.json) { provider.api().checkout(tenantId, CheckoutRequest(amountUsdCents)) }

    suspend fun purchases(tenantId: String): ApiResult<List<Purchase>> =
        safeCall(provider.json) { provider.api().purchases(tenantId) }.map { it.items }
}
