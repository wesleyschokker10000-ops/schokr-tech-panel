package altare.console.ui

import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider.AndroidViewModelFactory.Companion.APPLICATION_KEY
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import androidx.compose.runtime.Composable
import altare.console.NexusSchokrApp
import altare.console.di.AppContainer

/**
 * Creates/retrieves a [ViewModel] built from the app's manual [AppContainer].
 * `key` lets screens that take nav args (tenantId/serverId) get a distinct
 * instance per target instead of sharing one.
 */
@Composable
inline fun <reified VM : ViewModel> appViewModel(
    key: String? = null,
    crossinline create: (AppContainer) -> VM,
): VM = viewModel(
    key = key,
    factory = viewModelFactory {
        initializer {
            val app = this[APPLICATION_KEY] as NexusSchokrApp
            create(app.container)
        }
    },
)
