package altare.console

import android.app.Application

/**
 * Application entry point. Owns the [altare.console.di.AppContainer] (the
 * manual dependency graph) for the process lifetime.
 */
class NexusSchokrApp : Application() {
    // Initialized lazily in di/AppContainer once the data layer lands.
    val container: altare.console.di.AppContainer by lazy {
        altare.console.di.AppContainer(this)
    }
}
