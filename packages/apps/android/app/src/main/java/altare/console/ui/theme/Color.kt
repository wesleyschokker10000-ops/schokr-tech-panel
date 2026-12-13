package altare.console.ui.theme

import androidx.compose.ui.graphics.Color

// Nexus-Schokr console palette — a monochrome neutral scheme mirroring the web console
// (Tailwind `neutral` ramp): near-black/near-white primaries, neutral surfaces, a
// blue accent for links, and red for errors. Used unless the user opts in to
// Material You dynamic color. Tailwind ramp for reference:
//   50 #FAFAFA · 100 #F5F5F5 · 200 #E5E5E5 · 300 #D4D4D4 · 400 #A3A3A3
//   500 #737373 · 600 #525252 · 700 #404040 · 800 #262626 · 900 #171717 · 950 #0A0A0A

// Dark — background neutral-950, near-white primary (matches `dark:bg-white text-black` buttons).
val DarkPrimary = Color(0xFFFAFAFA)
val DarkOnPrimary = Color(0xFF0A0A0A)
val DarkPrimaryContainer = Color(0xFF262626)
val DarkOnPrimaryContainer = Color(0xFFFAFAFA)
val DarkSecondary = Color(0xFFA3A3A3)
val DarkOnSecondary = Color(0xFF0A0A0A)
val DarkSecondaryContainer = Color(0xFF262626)
val DarkOnSecondaryContainer = Color(0xFFF5F5F5)
val DarkTertiary = Color(0xFF60A5FA)
val DarkOnTertiary = Color(0xFF0A1A33)
val DarkTertiaryContainer = Color(0xFF1E3A8A)
val DarkOnTertiaryContainer = Color(0xFFDBEAFE)
val DarkBackground = Color(0xFF0A0A0A)
val DarkOnBackground = Color(0xFFF5F5F5)
val DarkSurface = Color(0xFF0A0A0A)
val DarkOnSurface = Color(0xFFF5F5F5)
val DarkSurfaceVariant = Color(0xFF262626)
val DarkOnSurfaceVariant = Color(0xFFA3A3A3)
val DarkSurfaceContainer = Color(0xFF171717)
val DarkSurfaceContainerHigh = Color(0xFF262626)
val DarkOutline = Color(0xFF404040)
val DarkOutlineVariant = Color(0xFF262626)
val DarkError = Color(0xFFF87171)
val DarkOnError = Color(0xFF450A0A)
val DarkErrorContainer = Color(0xFF7F1D1D)
val DarkOnErrorContainer = Color(0xFFFECACA)

// Light — background white, near-black primary (matches `bg-black text-white` buttons).
val LightPrimary = Color(0xFF0A0A0A)
val LightOnPrimary = Color(0xFFFFFFFF)
val LightPrimaryContainer = Color(0xFF171717)
val LightOnPrimaryContainer = Color(0xFFFAFAFA)
val LightSecondary = Color(0xFF525252)
val LightOnSecondary = Color(0xFFFFFFFF)
val LightSecondaryContainer = Color(0xFFF5F5F5)
val LightOnSecondaryContainer = Color(0xFF171717)
val LightTertiary = Color(0xFF2563EB)
val LightOnTertiary = Color(0xFFFFFFFF)
val LightTertiaryContainer = Color(0xFFDBEAFE)
val LightOnTertiaryContainer = Color(0xFF1E3A8A)
val LightBackground = Color(0xFFFFFFFF)
val LightOnBackground = Color(0xFF0A0A0A)
val LightSurface = Color(0xFFFFFFFF)
val LightOnSurface = Color(0xFF0A0A0A)
val LightSurfaceVariant = Color(0xFFF5F5F5)
val LightOnSurfaceVariant = Color(0xFF525252)
val LightSurfaceContainer = Color(0xFFFAFAFA)
val LightSurfaceContainerHigh = Color(0xFFF5F5F5)
val LightOutline = Color(0xFFD4D4D4)
val LightOutlineVariant = Color(0xFFE5E5E5)
val LightError = Color(0xFFDC2626)
val LightOnError = Color(0xFFFFFFFF)
val LightErrorContainer = Color(0xFFFEE2E2)
val LightOnErrorContainer = Color(0xFF7F1D1D)

// Semantic status colors for server power states (used outside the M3 scheme).
val StatusRunning = Color(0xFF5FD08A)
val StatusStarting = Color(0xFFE9C46A)
val StatusStopping = Color(0xFFE9A23B)
val StatusOffline = Color(0xFF8A8A99)
val StatusError = Color(0xFFFF6B6B)
