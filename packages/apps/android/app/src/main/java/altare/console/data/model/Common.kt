package altare.console.data.model

import kotlinx.serialization.KSerializer
import kotlinx.serialization.Serializable
import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.builtins.serializer
import kotlinx.serialization.descriptors.SerialDescriptor
import kotlinx.serialization.encoding.Decoder
import kotlinx.serialization.encoding.Encoder
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonDecoder
import kotlinx.serialization.json.JsonEncoder
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull

/** `{ items: [...] }` — the server's standard list envelope. */
@Serializable
data class Items<T>(val items: List<T> = emptyList())

/** Pagination metadata (server lib/pagination.ts buildPageMeta). */
@Serializable
data class PageMeta(
    val page: Int = 1,
    val pageSize: Int = 20,
    val total: Int? = null,
    val nextPage: Int? = null,
    val prevPage: Int? = null,
    val hasMore: Boolean? = null,
)

/** `{ items: [...], meta: {...} }` — paginated list envelope. */
@Serializable
data class Page<T>(val items: List<T> = emptyList(), val meta: PageMeta? = null)

/** Generic `{ ok: true }` ack. */
@Serializable
data class Ack(val ok: Boolean = false)

/** Error envelope returned by the server on non-2xx (`{ error }` or `{ message }`). */
@Serializable
data class ApiErrorBody(
    val error: String? = null,
    val message: String? = null,
    val code: String? = null,
)

/** GET /config.json (server index.ts). */
@Serializable
data class ConfigResponse(
    val apiBaseUrl: String = "/",
    val developer: Boolean = false,
    val cap: CapConfig? = null,
)

@Serializable
data class CapConfig(
    val enabled: Boolean = false,
    val siteKey: String? = null,
    val scriptUrl: String? = null,
    val widgetApiEndpoint: String? = null,
)

@Serializable
data class LocationInfo(
    val id: Int,
    val slug: String,
    val name: String,
    val lockedPackage: String? = null,
)

@Serializable
data class EggInfo(
    val eggId: Int,
    val name: String,
    val dockerImage: String,
)

/**
 * Accepts a string-list field that the server may send as a real JSON array,
 * a JSON-encoded string ("[\"a\",\"b\"]" from sqlite json columns), a plain
 * comma-separated string, or null. Always decodes to `List<String>`.
 */
object FlexibleStringListSerializer : KSerializer<List<String>> {
    private val delegate = ListSerializer(String.serializer())
    override val descriptor: SerialDescriptor = delegate.descriptor

    override fun deserialize(decoder: Decoder): List<String> {
        val input = decoder as? JsonDecoder ?: return emptyList()
        return when (val el = input.decodeJsonElement()) {
            is JsonArray -> el.mapNotNull { (it as? JsonPrimitive)?.contentOrNull }
            is JsonPrimitive -> {
                val s = el.contentOrNull ?: return emptyList()
                if (s.isBlank()) return emptyList()
                runCatching {
                    val parsed = Json.parseToJsonElement(s)
                    if (parsed is JsonArray) parsed.mapNotNull { (it as? JsonPrimitive)?.contentOrNull }
                    else null
                }.getOrNull() ?: s.split(',').map { it.trim() }.filter { it.isNotEmpty() }
            }
            else -> emptyList()
        }
    }

    override fun serialize(encoder: Encoder, value: List<String>) {
        val out = encoder as? JsonEncoder ?: return
        out.encodeJsonElement(JsonArray(value.map { JsonPrimitive(it) }))
    }
}
