package altare.console.ui.theme

import androidx.compose.material3.Typography
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.sp
import altare.console.R

/**
 * Nexus-Schokr brand typeface — Kunst Grotesk, the same face the web console uses.
 * Only two physical weights ship with the app (regular 400, medium 500), so the
 * heavier weights are mapped onto the medium file so bold-ish text still renders
 * in the brand face instead of falling back to the system sans.
 */
val KunstGrotesk = FontFamily(
    Font(R.font.kunst_grotesk_regular, FontWeight.Normal),
    Font(R.font.kunst_grotesk_medium, FontWeight.Medium),
    Font(R.font.kunst_grotesk_medium, FontWeight.SemiBold),
    Font(R.font.kunst_grotesk_medium, FontWeight.Bold),
)

private val baseTypography = Typography()

/** Material 3 type scale, re-skinned so every text style uses Kunst Grotesk. */
val NexusSchokrTypography = baseTypography.copy(
    displayLarge = baseTypography.displayLarge.copy(fontFamily = KunstGrotesk),
    displayMedium = baseTypography.displayMedium.copy(fontFamily = KunstGrotesk),
    displaySmall = baseTypography.displaySmall.copy(fontFamily = KunstGrotesk),
    headlineLarge = baseTypography.headlineLarge.copy(fontFamily = KunstGrotesk),
    headlineMedium = baseTypography.headlineMedium.copy(fontFamily = KunstGrotesk),
    headlineSmall = baseTypography.headlineSmall.copy(fontFamily = KunstGrotesk),
    titleLarge = baseTypography.titleLarge.copy(fontFamily = KunstGrotesk),
    titleMedium = baseTypography.titleMedium.copy(fontFamily = KunstGrotesk),
    titleSmall = baseTypography.titleSmall.copy(fontFamily = KunstGrotesk),
    bodyLarge = baseTypography.bodyLarge.copy(fontFamily = KunstGrotesk),
    bodyMedium = baseTypography.bodyMedium.copy(fontFamily = KunstGrotesk),
    bodySmall = baseTypography.bodySmall.copy(fontFamily = KunstGrotesk),
    labelLarge = baseTypography.labelLarge.copy(fontFamily = KunstGrotesk),
    labelMedium = baseTypography.labelMedium.copy(fontFamily = KunstGrotesk),
    labelSmall = baseTypography.labelSmall.copy(fontFamily = KunstGrotesk),
)

/** Monospace style used by the live console terminal. */
val ConsoleTextStyle = TextStyle(
    fontFamily = FontFamily.Monospace,
    fontWeight = FontWeight.Normal,
    fontSize = 12.sp,
    lineHeight = 17.sp,
    letterSpacing = 0.sp,
)
