import SwiftUI

struct AuthView: View {
    @Environment(AppModel.self) private var app

    private enum Mode { case login, register }
    @State private var mode: Mode = .login
    @State private var identifier = ""
    @State private var email = ""
    @State private var username = ""
    @State private var password = ""
    @State private var referral = ""
    @State private var submitting = false
    @State private var error: String?
    @FocusState private var focused: Field?

    private enum Field { case identifier, email, username, password, referral }

    var body: some View {
        ZStack {
            AppBackground()
            ScrollView {
                VStack(spacing: 18) {
                    Spacer(minLength: 40)
                    BrandMark(size: 44)
                    VStack(spacing: 6) {
                        Text(mode == .login ? "Log in to Nexus-Schokr" : "Create your Nexus-Schokr account")
                            .font(.title2.weight(.semibold))
                            .multilineTextAlignment(.center)
                        Text(mode == .login ? "Welcome back. Enter your details to continue." : "Get started in a few seconds.")
                            .font(.subheadline)
                            .foregroundStyle(.secondary)
                            .multilineTextAlignment(.center)
                    }

                    GlassCard {
                        VStack(spacing: 14) {
                            if mode == .login {
                                field("Email or username", text: $identifier, field: .identifier, content: .username)
                                secureField("Password", text: $password, field: .password, content: .password)
                            } else {
                                field("Email", text: $email, field: .email, content: .emailAddress, keyboard: .emailAddress)
                                field("Username", text: $username, field: .username, content: .username)
                                secureField("Password", text: $password, field: .password, content: .newPassword)
                                field("Referral code (optional)", text: $referral, field: .referral, content: nil)
                            }
                            PrimaryButton(
                                title: mode == .login ? "Log in" : "Create account",
                                isLoading: submitting,
                                action: submit
                            )
                            .padding(.top, 4)
                        }
                    }

                    Button {
                        withAnimation(.smooth) { mode = mode == .login ? .register : .login; error = nil }
                    } label: {
                        Text(mode == .login ? "Don't have an account?  Create one" : "Already have an account?  Log in")
                            .font(.subheadline)
                            .foregroundStyle(.secondary)
                    }
                    Spacer(minLength: 20)
                }
                .padding(.horizontal, 22)
                .frame(maxWidth: 480)
                .frame(maxWidth: .infinity)
            }
        }
        .alert("Couldn't continue", isPresented: .constant(error != nil)) {
            Button("OK") { error = nil }
        } message: {
            Text(error ?? "")
        }
    }

    @ViewBuilder
    private func field(_ title: String, text: Binding<String>, field: Field, content: UITextContentType?, keyboard: UIKeyboardType = .default) -> some View {
        TextField(title, text: text)
            .textContentType(content)
            .keyboardType(keyboard)
            .textInputAutocapitalization(.never)
            .autocorrectionDisabled()
            .focused($focused, equals: field)
            .altareField()
    }

    @ViewBuilder
    private func secureField(_ title: String, text: Binding<String>, field: Field, content: UITextContentType?) -> some View {
        SecureField(title, text: text)
            .textContentType(content)
            .focused($focused, equals: field)
            .altareField()
    }

    private func submit() {
        focused = nil
        Task {
            submitting = true
            defer { submitting = false }
            do {
                if mode == .login {
                    guard identifier.trimmingCharacters(in: .whitespaces).count >= 3 else {
                        error = "Enter a valid email or username."; return
                    }
                    guard password.count >= 8 else { error = "Password must be at least 8 characters."; return }
                    try await app.login(identifier: identifier.trimmingCharacters(in: .whitespaces), password: password)
                } else {
                    guard email.contains("@") else { error = "Enter a valid email address."; return }
                    guard username.trimmingCharacters(in: .whitespaces).count >= 3 else { error = "Username must be at least 3 characters."; return }
                    guard password.count >= 8 else { error = "Password must be at least 8 characters."; return }
                    try await app.register(
                        email: email.trimmingCharacters(in: .whitespaces),
                        username: username.trimmingCharacters(in: .whitespaces),
                        password: password,
                        referralCode: referral.isEmpty ? nil : referral
                    )
                }
            } catch {
                self.error = (error as? APIError)?.message ?? error.localizedDescription
            }
        }
    }
}
