import SwiftUI

struct RootTabView: View {
    var body: some View {
        TabView {
            Tab("Servers", systemImage: "server.rack") {
                NavigationStack { ServersScreen() }
            }
            Tab("Wallet", systemImage: "creditcard") {
                NavigationStack { WalletScreen() }
            }
            Tab("Rewards", systemImage: "gift") {
                NavigationStack { RewardsScreen() }
            }
            Tab("Store", systemImage: "cart") {
                NavigationStack { StoreScreen() }
            }
            Tab("Account", systemImage: "person.crop.circle") {
                NavigationStack { AccountScreen() }
            }
        }
    }
}
