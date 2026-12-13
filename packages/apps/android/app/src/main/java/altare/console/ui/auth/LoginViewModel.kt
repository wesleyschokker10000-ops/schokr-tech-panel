package altare.console.ui.auth

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import altare.console.data.remote.ApiResult
import altare.console.data.repository.AuthRepository
import altare.console.data.session.SessionManager

data class LoginUiState(
    val identifier: String = "",
    val password: String = "",
    val email: String = "",
    val username: String = "",
    val referralCode: String = "",
    val registerMode: Boolean = false,
    val loading: Boolean = false,
    val error: String? = null,
) {
    val canSubmit: Boolean
        get() = password.isNotEmpty() &&
            if (registerMode) email.isNotBlank() && username.isNotBlank() else identifier.isNotBlank()
}

class LoginViewModel(
    private val auth: AuthRepository,
    private val session: SessionManager,
) : ViewModel() {

    private val _ui = MutableStateFlow(LoginUiState())
    val ui: StateFlow<LoginUiState> = _ui.asStateFlow()

    fun onIdentifier(v: String) = _ui.update { it.copy(identifier = v, error = null) }
    fun onPassword(v: String) = _ui.update { it.copy(password = v, error = null) }
    fun onEmail(v: String) = _ui.update { it.copy(email = v, error = null) }
    fun onUsername(v: String) = _ui.update { it.copy(username = v, error = null) }
    fun onReferral(v: String) = _ui.update { it.copy(referralCode = v, error = null) }
    fun toggleMode() = _ui.update { it.copy(registerMode = !it.registerMode, error = null) }

    fun submit() {
        val s = _ui.value
        if (!s.canSubmit || s.loading) return
        _ui.update { it.copy(loading = true, error = null) }
        viewModelScope.launch {
            // The app always targets the official Nexus-Schokr panel.
            session.setBaseUrl(SessionManager.DEFAULT_BASE_URL)
            val result = if (s.registerMode) {
                auth.register(
                    email = s.email,
                    username = s.username,
                    password = s.password,
                    referralCode = s.referralCode.ifBlank { null },
                )
            } else {
                auth.login(identifier = s.identifier, password = s.password)
            }
            when (result) {
                is ApiResult.Success -> _ui.update { it.copy(loading = false) }
                is ApiResult.Failure -> _ui.update { it.copy(loading = false, error = result.message) }
            }
        }
    }
}
