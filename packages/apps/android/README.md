# Altare for Android

A native Android client for the Altare / Heliactyl game-server hosting panel. Built with **Kotlin + Jetpack
A native Android client for the Nexus-Schokr / Schokr-Panel game-server hosting panel. Built with **Kotlin + Jetpack
Compose + Material 3** (dark-first, with Material You dynamic color on Android 12+). It talks to the same
Bun/Hono API as the web client.

> Part of the Schokr-Panel monorepo at `packages/apps/android`. It is a standalone Gradle project (it does not
> use Bun/`bun install`); build it with the Android toolchain as described below.

## Features

Full parity with the web panel, tuned for mobile:

- **Auth** — sign in / register against `altare.gg` by default (or a custom self-hosted panel); Bearer-token
  sessions; account editing, password change, active-session management.
- **Teams (tenants)** — switch the active team from the top bar; team members + roles management.
- **Servers** — live server list with real-time status; create / delete servers.
- **Live console** — streamed over SSE (the panel's server-side relay), with command input, power controls
  (start / stop / restart / kill), and live CPU / memory / uptime stats.
- **Server management** — file browser + text editor, backups, startup variables, activity log, settings
  (rename, reinstall, SFTP/node info).
- **Economy** — wallet balance + transactions + transfers, the resource store (buy RAM/disk/CPU/slots with
  credits), Stripe top-ups (opens checkout in the browser), and rewards (daily claim, AFK, referrals,
  leaderboard).

## Architecture

```
data/
  model/        kotlinx.serialization data classes (mirror the API DTOs)
  remote/       Retrofit Nexus-SchokrApi, ApiProvider (OkHttp + dynamic base URL), ConsoleStream (okhttp-sse), ApiResult
  prefs/        DataStore-backed AppPreferences (panel URL, token, active tenant, theme)
  session/      SessionManager (in-memory session + URL normalization; the OkHttp interceptor reads it)
  repository/   Auth / Tenant / Server / Console / Economy repositories (return ApiResult<T>)
di/             AppContainer — hand-rolled dependency graph (no Hilt/annotation processors)
ui/             Compose screens + ViewModels (app events plus a scoped console stream per server screen)
```

Auth is **Bearer-token** based: login returns `{ token }`, stored in DataStore and sent as
`Authorization: Bearer …` on every request. The live console uses the panel's SSE relay
(`GET /api/core/updates/subscribe?token=…&tenants=…&servers=…`): collecting a server-scoped stream acquires its
relay reference, and cancelling collection releases it. It streams typed events
(`console_output`, `console_connection`, `server_stats`, `server_status`, …) and sends commands / power via
`POST /api/core/control/servers/:id/{command,power}`.

See [`docs/API_REFERENCE.md`](docs/API_REFERENCE.md) for the full API contract this client was built against.

## Requirements

- **JDK 17**, selected with `JAVA_HOME` or local Gradle settings.
- **Android SDK** with platform `android-35`, `build-tools;35.0.0`, and `platform-tools` (adb). The path is in
  `local.properties` (`sdk.dir`).
- minSdk 26 (Android 8.0) · targetSdk/compileSdk 35.

If you're setting up a fresh Mac:

```bash
brew install openjdk@17                       # JDK 17 (no sudo; cask Temurin needs sudo, formula doesn't)
brew install --cask android-commandlinetools  # provides sdkmanager
export ANDROID_HOME=/opt/homebrew/share/android-commandlinetools
export JAVA_HOME=/opt/homebrew/opt/openjdk@17/libexec/openjdk.jdk/Contents/Home
yes | sdkmanager --licenses
sdkmanager "platform-tools" "platforms;android-35" "build-tools;35.0.0"
```

## Build

```bash
cd packages/apps/android

# Debug APK (installable, no real keystore needed)
./gradlew assembleDebug
#   → app/build/outputs/apk/debug/app-debug.apk

# Optimized release APK (R8/minify, signed with the debug key for sideloading)
./gradlew assembleRelease
#   → app/build/outputs/apk/release/app-release.apk

# Unit tests
./gradlew testDebugUnitTest
```

`gradle.properties` already points Gradle at JDK 17, so a plain `./gradlew …` works. On another machine,
either edit `org.gradle.java.home` or run with `JAVA_HOME=<path-to-jdk-17> ./gradlew …`.

## Install on your phone

1. **Sideload the APK**: copy `app-debug.apk` to your device and open it (allow "install unknown apps").
2. **Or via adb**: enable _Settings → About phone → tap Build number ×7 → Developer options → USB debugging_,
   plug in over USB, then:
   ```bash
   $ANDROID_HOME/platform-tools/adb install -r app/build/outputs/apk/debug/app-debug.apk
   ```

On first launch, just **sign in** — the app targets the official panel at **`https://altare.gg`** by default.
To point at a self-hosted panel, tap **"Use a custom server"** and enter its URL (plain-`http` LAN URLs are
allowed). The default origin is the `DEFAULT_BASE_URL` constant in `data/session/SessionManager.kt` (change it
to e.g. `https://api.altare.gg` if the API lives on a separate subdomain).

## Notes

- The debug build id is `sh.altare.console.debug` so it can be installed alongside a release build.
- The app stores only the panel URL, session token, and active-team id locally (DataStore); these are excluded
  from cloud backup.
