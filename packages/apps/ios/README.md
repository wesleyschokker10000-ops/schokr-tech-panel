# Nexus-Schokr Console — iOS

Native SwiftUI client for the Nexus-Schokr panel, mirroring `packages/apps/android`. Targets **iOS 26+** and uses **Liquid Glass** throughout.

## Stack

- SwiftUI, Swift 5 mode (Xcode 26 / iOS 26 SDK), `@Observable` + `NavigationStack` + `TabView`.
- Async/await `URLSession` API client; SSE live console via `URLSession.bytes`.
- Session token stored in the Keychain. Talks to `https://altare.gg` (matches the Android default).
- Project is generated with [XcodeGen](https://github.com/yonyz/XcodeGen) from `project.yml` (the `.xcodeproj` is gitignored).

## Build & run

```sh
brew install xcodegen          # one-time
cd packages/apps/ios
xcodegen generate              # creates Nexus-SchokrConsole.xcodeproj
open Nexus-SchokrConsole.xcodeproj   # then ⌘R, or:

xcodebuild -project Nexus-SchokrConsole.xcodeproj -scheme Nexus-SchokrConsole \
  -sdk iphonesimulator -destination 'platform=iOS Simulator,name=iPhone 17' \
  CODE_SIGNING_ALLOWED=NO build
```

Requires JDK-free Xcode 26 toolchain. Use a real release/signing identity + `archive` to ship to the App Store.

## Layout

```
Nexus-SchokrConsole/
  App/            Nexus-SchokrConsoleApp, AppModel (session/tenants/theme), RootTabView
  Core/           Models, APIClient, ConsoleStream (SSE), Keychain, Format
  DesignSystem/   Palette + Liquid Glass components (GlassCard, SectionCard, buttons, …)
  Features/
    Auth/         AuthView (login/register), DiscordGateView
    Servers/      ServersScreen (dashboard + resources) → ServerDetailScreen
                  (Console / Files+upload / Backups / Info+settings+startup+activity)
    Wallet/       WalletScreen (balance, transfer, pockets, transactions)
    Rewards/      RewardsScreen (daily claim, AFK earn loop, referral, leaderboard)
    Account/      AccountScreen (details, password, resources, theme, Discord, sign out), SessionsScreen
```

## Notes

- App icon is generated into `Assets.xcassets/AppIcon.appiconset` (black bg + Nexus-Schokr mark).
- Discord linking opens the website (the panel disables in-app Discord login); the gate offers a refresh.
- AFK rewards run a 30s heartbeat loop while the Rewards view model is alive.
- Console streams request their server scope and release the relay when cancelled. Upgrade the app alongside
  the API change that retires manual attach/detach; see [rollout notes](../../../docs/operations.md).
