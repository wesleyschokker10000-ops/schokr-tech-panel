import SwiftUI
import Observation

// MARK: - View model

@MainActor
@Observable
final class TeamModel {
    var members: [TenantMember] = []
    var roles: [TenantRole] = []

    var isLoading = false
    var loaded = false
    var error: APIError?

    /// Member ids that currently have a pending role-change or removal in flight.
    var busyMemberIds: Set<String> = []
    /// Surfaced via an alert for per-row actions (change role / remove).
    var actionError: String?

    func load(_ tenantId: String) async {
        guard !tenantId.isEmpty else { return }
        isLoading = true
        error = nil
        defer { isLoading = false; loaded = true }
        do {
            async let membersValue = APIClient.shared.members(tenantId)
            async let rolesValue = APIClient.shared.roles(tenantId)
            let (m, r) = try await (membersValue, rolesValue)
            members = m
            roles = r
        } catch let apiError as APIError {
            error = apiError
        } catch {
            self.error = APIError(status: -1, message: error.localizedDescription)
        }
    }

    func reset() {
        members = []
        roles = []
        loaded = false
        error = nil
        busyMemberIds = []
        actionError = nil
    }

    func assignRole(_ tenantId: String, userId: String, role: String) async {
        guard !tenantId.isEmpty else { return }
        busyMemberIds.insert(userId)
        actionError = nil
        defer { busyMemberIds.remove(userId) }
        do {
            try await APIClient.shared.assignMemberRole(tenantId, userId: userId, role: role)
            await load(tenantId)
        } catch let apiError as APIError {
            actionError = apiError.message
        } catch {
            actionError = "Couldn't change that member's role."
        }
    }

    func remove(_ tenantId: String, userId: String) async {
        guard !tenantId.isEmpty else { return }
        busyMemberIds.insert(userId)
        actionError = nil
        defer { busyMemberIds.remove(userId) }
        do {
            try await APIClient.shared.removeMember(tenantId, userId: userId)
            await load(tenantId)
        } catch let apiError as APIError {
            actionError = apiError.message
        } catch {
            actionError = "Couldn't remove that member."
        }
    }
}

// MARK: - Screen

struct TeamScreen: View {
    @Environment(AppModel.self) private var app
    @State private var model = TeamModel()
    @State private var showInvite = false
    @State private var pendingRemoval: TenantMember?

    private var tenantId: String { app.activeTenantId ?? "" }

    var body: some View {
        Group {
            if let error = model.error {
                if error.status == 403 {
                    ErrorStateView(
                        title: "Team Locked",
                        message: error.message,
                        systemImage: "lock.fill"
                    )
                } else {
                    ErrorStateView(
                        title: "Couldn't load team",
                        message: error.message,
                        systemImage: "exclamationmark.triangle",
                        retry: { Task { await model.load(tenantId) } }
                    )
                }
            } else if !model.loaded && model.isLoading {
                LoadingView()
            } else {
                content
            }
        }
        .appBackground()
        .navigationTitle("Team")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                Button {
                    showInvite = true
                } label: {
                    Image(systemName: "plus")
                }
                .disabled(tenantId.isEmpty)
            }
        }
        .task(id: tenantId) {
            if !model.loaded { await model.load(tenantId) }
        }
        .refreshable { await model.load(tenantId) }
        .onChange(of: app.activeTenantId) { _, _ in
            model.reset()
            Task { await model.load(tenantId) }
        }
        .sheet(isPresented: $showInvite) {
            InviteMemberSheet(tenantId: tenantId, roles: model.roles) {
                await model.load(tenantId)
            }
        }
        .alert(
            "Couldn't update team",
            isPresented: Binding(
                get: { model.actionError != nil },
                set: { if !$0 { model.actionError = nil } }
            )
        ) {
            Button("OK", role: .cancel) {}
        } message: {
            Text(model.actionError ?? "")
        }
        .confirmationDialog(
            "Remove member?",
            isPresented: Binding(
                get: { pendingRemoval != nil },
                set: { if !$0 { pendingRemoval = nil } }
            ),
            titleVisibility: .visible,
            presenting: pendingRemoval
        ) { member in
            Button("Remove \(member.displayName)", role: .destructive) {
                Task { await model.remove(tenantId, userId: member.userId) }
            }
            Button("Cancel", role: .cancel) {}
        } message: { member in
            Text("\(member.displayName) will lose access to this team.")
        }
    }

    private var content: some View {
        ScrollView {
            VStack(spacing: 16) {
                membersSection
                rolesSection
            }
            .padding(16)
        }
    }

    // MARK: Members

    private var membersSection: some View {
        SectionCard(title: "Members", systemImage: "person.2") {
            if model.members.isEmpty {
                ContentUnavailableView(
                    "No members yet",
                    systemImage: "person.crop.circle.badge.plus",
                    description: Text("Invite a teammate with the + button.")
                )
                .frame(maxWidth: .infinity)
            } else {
                VStack(spacing: 10) {
                    ForEach(model.members) { member in
                        MemberRow(
                            member: member,
                            roles: model.roles,
                            isBusy: model.busyMemberIds.contains(member.userId),
                            onChangeRole: { role in
                                Task { await model.assignRole(tenantId, userId: member.userId, role: role) }
                            },
                            onRemove: { pendingRemoval = member }
                        )
                    }
                }
            }
        }
    }

    // MARK: Roles

    private var rolesSection: some View {
        SectionCard(title: "Roles", systemImage: "key") {
            if model.roles.isEmpty {
                ContentUnavailableView(
                    "No custom roles",
                    systemImage: "key.slash",
                    description: Text("Custom roles created for this team appear here.")
                )
                .frame(maxWidth: .infinity)
            } else {
                VStack(spacing: 0) {
                    ForEach(model.roles) { role in
                        RoleRow(role: role)
                        if role.id != model.roles.last?.id {
                            Divider().opacity(0.4)
                        }
                    }
                }
            }
        }
    }
}

// MARK: - Member row

private struct MemberRow: View {
    let member: TenantMember
    let roles: [TenantRole]
    let isBusy: Bool
    let onChangeRole: (String) -> Void
    let onRemove: () -> Void

    private var isOwner: Bool { (member.role ?? "").lowercased() == "owner" }
    private var roleLabel: String { member.roleName ?? member.role ?? "Member" }

    var body: some View {
        GlassCard(cornerRadius: 16) {
            HStack(spacing: 12) {
                Avatar(url: member.avatarUrl, name: member.displayName, size: 40)
                VStack(alignment: .leading, spacing: 3) {
                    Text(member.displayName)
                        .font(.subheadline.weight(.semibold))
                        .lineLimit(1)
                    if let email = member.email, !email.isEmpty {
                        Text(email)
                            .font(.caption)
                            .foregroundStyle(.secondary)
                            .lineLimit(1)
                    }
                    Text(roleLabel.capitalized)
                        .font(.caption2.weight(.semibold))
                        .padding(.horizontal, 8)
                        .padding(.vertical, 2)
                        .foregroundStyle(Palette.accent)
                        .background(Palette.accent.opacity(0.14), in: Capsule())
                }
                Spacer(minLength: 8)
                if isBusy {
                    ProgressView().controlSize(.small)
                } else if !isOwner {
                    Menu {
                        Menu {
                            Button("Owner") { onChangeRole("owner") }
                            Button("User") { onChangeRole("user") }
                            if !roles.isEmpty {
                                Divider()
                                ForEach(roles) { role in
                                    Button(role.name) { onChangeRole("role:\(role.id)") }
                                }
                            }
                        } label: {
                            Label("Change role", systemImage: "person.badge.shield.checkmark")
                        }
                        Divider()
                        Button(role: .destructive) {
                            onRemove()
                        } label: {
                            Label("Remove", systemImage: "person.fill.xmark")
                        }
                    } label: {
                        Image(systemName: "ellipsis.circle")
                            .font(.title3)
                            .foregroundStyle(.secondary)
                    }
                }
            }
        }
    }
}

// MARK: - Role row

private struct RoleRow: View {
    let role: TenantRole

    var body: some View {
        HStack(spacing: 12) {
            Image(systemName: "key.fill")
                .font(.body)
                .foregroundStyle(Palette.accent)
                .frame(width: 32, height: 32)
                .background(Palette.accent.opacity(0.14), in: .rect(cornerRadius: 9))
            VStack(alignment: .leading, spacing: 2) {
                Text(role.name)
                    .font(.subheadline.weight(.medium))
                    .lineLimit(1)
                if let description = role.description, !description.isEmpty {
                    Text(description)
                        .font(.caption)
                        .foregroundStyle(.secondary)
                        .lineLimit(2)
                }
            }
            Spacer(minLength: 0)
        }
        .padding(.vertical, 10)
    }
}

// MARK: - Invite member sheet

private struct InviteMemberSheet: View {
    let tenantId: String
    let roles: [TenantRole]
    let onSuccess: () async -> Void

    @Environment(\.dismiss) private var dismiss
    @State private var email = ""
    @State private var roleSelection = RoleOption.default
    @State private var isSubmitting = false
    @State private var errorMessage: String?

    private enum RoleOption: Hashable {
        case `default`
        case user
        case custom(String)
    }

    private var trimmedEmail: String { email.trimmingCharacters(in: .whitespaces) }
    private var canSubmit: Bool { !trimmedEmail.isEmpty }

    private var selectedRole: String? {
        switch roleSelection {
        case .default: return nil
        case .user: return "user"
        case let .custom(id): return "role:\(id)"
        }
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 18) {
                    VStack(alignment: .leading, spacing: 8) {
                        Text("Email")
                            .font(.caption)
                            .foregroundStyle(.secondary)
                        TextField("teammate@example.com", text: $email)
                            .textInputAutocapitalization(.never)
                            .autocorrectionDisabled()
                            .keyboardType(.emailAddress)
                            .altareField()
                    }

                    VStack(alignment: .leading, spacing: 8) {
                        Text("Role")
                            .font(.caption)
                            .foregroundStyle(.secondary)
                        Picker("Role", selection: $roleSelection) {
                            Text("Default").tag(RoleOption.default)
                            Text("User").tag(RoleOption.user)
                            ForEach(roles) { role in
                                Text(role.name).tag(RoleOption.custom(role.id))
                            }
                        }
                        .pickerStyle(.menu)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .altareField()
                    }

                    if let errorMessage {
                        Label(errorMessage, systemImage: "exclamationmark.triangle")
                            .font(.subheadline)
                            .foregroundStyle(Palette.danger)
                    }

                    PrimaryButton(
                        title: "Send Invite",
                        systemImage: "paperplane.fill",
                        isLoading: isSubmitting,
                        enabled: canSubmit
                    ) {
                        submit()
                    }
                }
                .padding(16)
            }
            .appBackground()
            .navigationTitle("Invite Member")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel") { dismiss() }
                }
            }
        }
    }

    private func submit() {
        let address = trimmedEmail
        guard !address.isEmpty else {
            errorMessage = "Enter an email address."
            return
        }
        isSubmitting = true
        errorMessage = nil
        Task {
            defer { isSubmitting = false }
            do {
                try await APIClient.shared.addMember(tenantId, email: address, role: selectedRole)
                await onSuccess()
                dismiss()
            } catch let apiError as APIError {
                errorMessage = apiError.message
            } catch {
                errorMessage = error.localizedDescription
            }
        }
    }
}
