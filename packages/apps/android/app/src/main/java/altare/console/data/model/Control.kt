package altare.console.data.model

import kotlinx.serialization.Serializable

/** Power signals accepted by the control + lifecycle power routes. */
enum class PowerSignal(val wire: String) {
    START("start"),
    STOP("stop"),
    RESTART("restart"),
    KILL("kill"),
}

/** POST /api/core/control/servers/:id/command body. */
@Serializable
data class CommandRequest(val tenantId: String, val command: String)

/** POST /api/core/control/servers/:id/power body. */
@Serializable
data class PowerControlRequest(val tenantId: String, val signal: String)
