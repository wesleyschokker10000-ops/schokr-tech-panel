package altare.console.data.remote

import kotlinx.coroutines.CancellationException
import kotlinx.serialization.json.Json
import retrofit2.HttpException
import altare.console.data.model.ApiErrorBody
import java.io.IOException

/** Result of an API call: either data or a human-readable error. */
sealed interface ApiResult<out T> {
    data class Success<T>(val data: T) : ApiResult<T>
    data class Failure(val message: String, val code: Int? = null) : ApiResult<Nothing>
}

inline fun <T, R> ApiResult<T>.map(transform: (T) -> R): ApiResult<R> = when (this) {
    is ApiResult.Success -> ApiResult.Success(transform(data))
    is ApiResult.Failure -> this
}

fun <T> ApiResult<T>.getOrNull(): T? = (this as? ApiResult.Success)?.data

private fun parseErrorMessage(json: Json, body: String?, fallback: String): String {
    if (body.isNullOrBlank()) return fallback
    return runCatching {
        val parsed = json.decodeFromString(ApiErrorBody.serializer(), body)
        parsed.error ?: parsed.message
    }.getOrNull() ?: body.take(200).ifBlank { fallback }
}

/**
 * Runs a Retrofit suspend call and normalizes failures into [ApiResult.Failure]
 * with a message lifted from the server's `{ error }` envelope when present.
 */
suspend fun <T> safeCall(json: Json, block: suspend () -> T): ApiResult<T> = try {
    ApiResult.Success(block())
} catch (e: CancellationException) {
    throw e
} catch (e: HttpException) {
    val errorBody = runCatching { e.response()?.errorBody()?.string() }.getOrNull()
    val msg = parseErrorMessage(json, errorBody, "Request failed (${e.code()})")
    val friendly = when (e.code()) {
        401 -> if (errorBody.isNullOrBlank()) "Your session has expired. Please sign in again." else msg
        403 -> if (msg.isBlank()) "You don't have permission to do that." else msg
        429 -> "Too many requests — please wait a moment and try again."
        else -> msg
    }
    ApiResult.Failure(friendly, e.code())
} catch (e: IOException) {
    ApiResult.Failure("Can't reach the server. Check your connection and the panel URL.")
} catch (e: Exception) {
    ApiResult.Failure(e.message ?: "Something went wrong.")
}

/** Thrown by the auth interceptor when no base URL has been configured yet. */
class NoBaseUrlException : IllegalStateException("No panel URL configured")
