package altare.console.data.remote

import kotlinx.coroutines.channels.awaitClose
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.callbackFlow
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.Request
import okhttp3.Response
import okhttp3.sse.EventSource
import okhttp3.sse.EventSourceListener
import okhttp3.sse.EventSources
import altare.console.data.model.LiveUpdate
import altare.console.data.model.parseLiveUpdate
import altare.console.data.session.SessionManager
import java.io.IOException

/**
 * Opens the panel's Server-Sent Events stream
 * (`GET /api/core/updates/subscribe?token=&tenants=&servers=`) and emits parsed
 * [LiveUpdate]s. Server scopes own their relay leases for the stream's lifetime.
 * Reconnection is the caller's concern (see
 * [altare.console.data.repository.ConsoleRepository]).
 */
class ConsoleStream(
    private val apiProvider: ApiProvider,
    private val session: SessionManager,
) {
    fun connect(tenantIds: List<String>, serverIds: List<String> = emptyList()): Flow<LiveUpdate> = callbackFlow {
        val base = session.requireBaseUrl()
        val token = session.currentToken().orEmpty()

        val url = base.toHttpUrl().newBuilder()
            .addPathSegments("api/core/updates/subscribe")
            .addQueryParameter("token", token)
            .apply { if (tenantIds.isNotEmpty()) addQueryParameter("tenants", tenantIds.joinToString(",")) }
            .apply { if (serverIds.isNotEmpty()) addQueryParameter("servers", serverIds.distinct().sorted().joinToString(",")) }
            .build()

        val request = Request.Builder()
            .url(url)
            .header("Accept", "text/event-stream")
            .header("Cache-Control", "no-cache")
            .build()

        val listener = object : EventSourceListener() {
            override fun onEvent(eventSource: EventSource, id: String?, type: String?, data: String) {
                parseLiveUpdate(apiProvider.json, data)?.let { trySend(it) }
            }

            override fun onFailure(eventSource: EventSource, t: Throwable?, response: Response?) {
                val code = response?.code
                close(t ?: IOException("SSE stream failed${if (code != null) " ($code)" else ""}"))
            }

            override fun onClosed(eventSource: EventSource) {
                close()
            }
        }

        val eventSource = EventSources.createFactory(apiProvider.sseClient).newEventSource(request, listener)
        awaitClose { eventSource.cancel() }
    }
}
