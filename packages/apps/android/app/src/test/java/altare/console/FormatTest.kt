package altare.console

import com.google.common.truth.Truth.assertThat
import org.junit.Test
import altare.console.ui.util.formatBytes
import altare.console.ui.util.formatCredits
import altare.console.ui.util.formatMegabytes
import altare.console.ui.util.formatPercent
import altare.console.ui.util.formatUptime
import altare.console.ui.util.formatUsd

class FormatTest {

    @Test
    fun bytes() {
        assertThat(formatBytes(0)).isEqualTo("0 B")
        assertThat(formatBytes(512)).isEqualTo("512 B")
        assertThat(formatBytes(1024)).isEqualTo("1.0 KB")
        assertThat(formatBytes(1_048_576)).isEqualTo("1.0 MB")
        assertThat(formatBytes(1_610_612_736)).isEqualTo("1.5 GB")
    }

    @Test
    fun megabytes() {
        assertThat(formatMegabytes(512)).isEqualTo("512 MB")
        assertThat(formatMegabytes(1024)).isEqualTo("1.0 GB")
        assertThat(formatMegabytes(2048)).isEqualTo("2.0 GB")
    }

    @Test
    fun percent() {
        assertThat(formatPercent(12.345, 1)).isEqualTo("12.3%")
        assertThat(formatPercent(50.0, 0)).isEqualTo("50%")
    }

    @Test
    fun credits() {
        assertThat(formatCredits(0)).isEqualTo("0")
        assertThat(formatCredits(100)).isEqualTo("1")
        assertThat(formatCredits(150)).isEqualTo("1.50")
        assertThat(formatCredits(123_456)).isEqualTo("1,234.56")
    }

    @Test
    fun usd() {
        assertThat(formatUsd(0)).isEqualTo("$0.00")
        assertThat(formatUsd(1099)).isEqualTo("$10.99")
        assertThat(formatUsd(250_000)).isEqualTo("$2,500.00")
    }

    @Test
    fun uptime() {
        assertThat(formatUptime(0)).isEqualTo("—")
        assertThat(formatUptime(65_000)).isEqualTo("1m 5s")
        assertThat(formatUptime(3_600_000)).contains("1h")
        assertThat(formatUptime(90_000_000)).contains("1d")
    }
}
