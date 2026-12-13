import SwiftUI

struct ScheduleDetailView: View {
    let tenantId: String
    let serverId: String
    let schedule: Schedule

    @State private var model: ScheduleDetailModel
    @State private var showAddTask = false
    @State private var pendingDelete: ScheduleTask?

    init(tenantId: String, serverId: String, schedule: Schedule) {
        self.tenantId = tenantId
        self.serverId = serverId
        self.schedule = schedule
        _model = State(initialValue: ScheduleDetailModel(tenantId: tenantId, serverId: serverId, schedule: schedule))
    }

    private var current: Schedule { model.schedule }

    var body: some View {
        Group {
            if model.loading && current.tasks.isEmpty {
                LoadingView()
            } else if let error = model.error, current.tasks.isEmpty {
                ErrorStateView(title: "Couldn't load schedule", message: error, systemImage: "calendar.badge.exclamationmark") {
                    Task { await model.load() }
                }
            } else {
                List {
                    Section {
                        ScheduleMetaCard(schedule: current)
                            .listRowBackground(Color.clear)
                            .listRowSeparator(.hidden)
                            .listRowInsets(EdgeInsets(top: 4, leading: 0, bottom: 8, trailing: 0))
                    }

                    Section {
                        if current.tasks.isEmpty {
                            ContentUnavailableView(
                                "No Tasks",
                                systemImage: "list.bullet",
                                description: Text("Add a task to run when this schedule fires.")
                            )
                            .listRowBackground(Color.clear)
                            .listRowSeparator(.hidden)
                        } else {
                            ForEach(sortedTasks) { task in
                                ScheduleTaskRow(task: task)
                                    .listRowBackground(Color.clear)
                                    .listRowSeparator(.hidden)
                                    .swipeActions(edge: .trailing) {
                                        Button(role: .destructive) {
                                            pendingDelete = task
                                        } label: { Label("Delete", systemImage: "trash") }
                                    }
                                    .contextMenu {
                                        Button(role: .destructive) {
                                            pendingDelete = task
                                        } label: { Label("Delete", systemImage: "trash") }
                                    }
                            }
                        }
                    } header: {
                        Text("Tasks")
                            .font(.subheadline.weight(.semibold))
                            .foregroundStyle(.secondary)
                    }
                }
                .listStyle(.plain)
                .scrollContentBackground(.hidden)
            }
        }
        .appBackground()
        .navigationTitle(current.name ?? "Schedule")
        .navigationBarTitleDisplayMode(.inline)
        .task { if current.tasks.isEmpty && model.error == nil { await model.load() } }
        .refreshable { await model.load() }
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                Button {
                    showAddTask = true
                } label: {
                    Image(systemName: "plus")
                }
                .disabled(model.adding)
            }
        }
        .sheet(isPresented: $showAddTask) {
            AddTaskSheet(model: model)
        }
        .confirmationDialog(
            "Delete Task?",
            isPresented: Binding(get: { pendingDelete != nil }, set: { if !$0 { pendingDelete = nil } }),
            titleVisibility: .visible,
            presenting: pendingDelete
        ) { task in
            Button("Delete", role: .destructive) {
                Task { await model.delete(task) }
                pendingDelete = nil
            }
            Button("Cancel", role: .cancel) { pendingDelete = nil }
        } message: { task in
            Text("The \(task.action ?? "task") task will be removed from this schedule.")
        }
        .alert("Error", isPresented: Binding(get: { model.actionError != nil }, set: { if !$0 { model.actionError = nil } })) {
            Button("OK", role: .cancel) { model.actionError = nil }
        } message: {
            Text(model.actionError ?? "")
        }
    }

    private var sortedTasks: [ScheduleTask] {
        current.tasks.sorted { lhs, rhs in
            let l = lhs.sequenceId ?? lhs.id
            let r = rhs.sequenceId ?? rhs.id
            return l < r
        }
    }
}

// MARK: - Meta card

private struct ScheduleMetaCard: View {
    let schedule: Schedule

    private var cronSummary: String {
        let cron = schedule.cron ?? CronExpression()
        return "\(cron.minute) \(cron.hour) \(cron.dayOfMonth) \(cron.month) \(cron.dayOfWeek)"
    }

    var body: some View {
        SectionCard(title: "Schedule", systemImage: "calendar") {
            VStack(alignment: .leading, spacing: 14) {
                HStack(spacing: 8) {
                    StatusDot(status: schedule.isActive ? "running" : "offline")
                    Text(schedule.isActive ? "Active" : "Inactive")
                        .font(.subheadline.weight(.medium))
                    if schedule.isProcessing {
                        Text("·").foregroundStyle(.secondary)
                        Text("Running now")
                            .font(.caption)
                            .foregroundStyle(.secondary)
                    }
                    Spacer()
                }

                metaRow(systemImage: "clock.arrow.circlepath", label: "Cron") {
                    Text(cronSummary)
                        .font(.subheadline.monospaced())
                        .lineLimit(1)
                        .minimumScaleFactor(0.7)
                }

                metaRow(systemImage: "clock", label: "Next run") {
                    Text(Format.relative(schedule.nextRunAt))
                        .font(.subheadline)
                }

                metaRow(systemImage: "clock.badge.checkmark", label: "Last run") {
                    Text(Format.relative(schedule.lastRunAt))
                        .font(.subheadline)
                }
            }
        }
    }

    private func metaRow(systemImage: String, label: String, @ViewBuilder value: () -> some View) -> some View {
        HStack(spacing: 12) {
            Label(label, systemImage: systemImage)
                .font(.subheadline)
                .foregroundStyle(.secondary)
            Spacer(minLength: 12)
            value()
                .foregroundStyle(.primary)
                .multilineTextAlignment(.trailing)
        }
    }
}

// MARK: - Task row

private struct ScheduleTaskRow: View {
    let task: ScheduleTask

    private var icon: String {
        switch (task.action ?? "").lowercased() {
        case "command": return "terminal"
        case "power": return "power"
        case "backup": return "externaldrive.badge.timemachine"
        default: return "bolt"
        }
    }

    private var title: String {
        (task.action ?? "task").capitalized
    }

    var body: some View {
        GlassCard {
            VStack(alignment: .leading, spacing: 10) {
                HStack(spacing: 8) {
                    Image(systemName: icon)
                        .foregroundStyle(Palette.accent)
                        .frame(width: 22)
                    Text(title)
                        .font(.headline)
                    Spacer()
                    Text("offset \(task.timeOffset ?? 0)s")
                        .font(.caption.monospacedDigit())
                        .foregroundStyle(.secondary)
                }

                if let payload = task.payload, !payload.isEmpty {
                    Text(payload)
                        .font(.subheadline.monospaced())
                        .foregroundStyle(.secondary)
                        .lineLimit(3)
                        .frame(maxWidth: .infinity, alignment: .leading)
                }
            }
        }
        .padding(.vertical, 4)
    }
}

// MARK: - Add task sheet

private struct AddTaskSheet: View {
    let model: ScheduleDetailModel

    @Environment(\.dismiss) private var dismiss

    @State private var action = "command"
    @State private var payload = ""
    @State private var timeOffset = 0

    private let actions = ["command", "power", "backup"]

    private var payloadLabel: String {
        switch action {
        case "command": return "Command"
        case "power": return "Power signal"
        default: return "Payload"
        }
    }

    private var payloadPlaceholder: String {
        switch action {
        case "command": return "say Restarting soon"
        case "power": return "restart"
        default: return "Optional"
        }
    }

    private var payloadRequired: Bool { action == "command" || action == "power" }

    private var canAdd: Bool {
        if payloadRequired && payload.trimmingCharacters(in: .whitespaces).isEmpty { return false }
        return !model.adding
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    SectionCard(title: "Action", systemImage: "bolt") {
                        Picker("Action", selection: $action) {
                            Text("Command").tag("command")
                            Text("Power").tag("power")
                            Text("Backup").tag("backup")
                        }
                        .pickerStyle(.segmented)
                    }

                    SectionCard(title: payloadLabel, systemImage: "text.alignleft") {
                        VStack(alignment: .leading, spacing: 8) {
                            TextField(payloadPlaceholder, text: $payload)
                                .autocorrectionDisabled()
                                .textInputAutocapitalization(.never)
                                .font(.body.monospaced())
                                .altareField()
                            Text(payloadHint)
                                .font(.caption)
                                .foregroundStyle(.secondary)
                                .frame(maxWidth: .infinity, alignment: .leading)
                        }
                    }

                    SectionCard(title: "Time Offset", systemImage: "timer") {
                        Stepper(value: $timeOffset, in: 0...900, step: 5) {
                            HStack {
                                Text("Delay")
                                Spacer()
                                Text("\(timeOffset)s")
                                    .font(.body.monospacedDigit())
                                    .foregroundStyle(.secondary)
                            }
                        }
                        Text("Seconds to wait after the previous task before running.")
                            .font(.caption)
                            .foregroundStyle(.secondary)
                            .frame(maxWidth: .infinity, alignment: .leading)
                    }

                    PrimaryButton(title: "Add", systemImage: "plus", isLoading: model.adding, enabled: canAdd) {
                        Task {
                            let ok = await model.addTask(
                                action: action,
                                payload: payload.trimmingCharacters(in: .whitespaces),
                                timeOffset: timeOffset
                            )
                            if ok { dismiss() }
                        }
                    }
                }
                .padding()
            }
            .appBackground()
            .navigationTitle("New Task")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .topBarLeading) {
                    Button("Cancel") { dismiss() }
                }
            }
        }
    }

    private var payloadHint: String {
        switch action {
        case "command": return "The console command to send to the server."
        case "power": return "One of: start, stop, restart, kill."
        default: return "Backup ignores the payload; leave blank."
        }
    }
}

// MARK: - Model

@MainActor
@Observable
final class ScheduleDetailModel {
    let tenantId: String
    let serverId: String

    var schedule: Schedule
    var loading = false
    var adding = false
    var error: String?
    var actionError: String?

    init(tenantId: String, serverId: String, schedule: Schedule) {
        self.tenantId = tenantId
        self.serverId = serverId
        self.schedule = schedule
    }

    func load() async {
        loading = true
        defer { loading = false }
        do {
            schedule = try await APIClient.shared.schedule(tenantId, serverId, schedule.id)
            error = nil
        } catch let e as APIError {
            error = e.message
        } catch {
            self.error = error.localizedDescription
        }
    }

    /// Returns true on success so the sheet can dismiss.
    func addTask(action: String, payload: String, timeOffset: Int) async -> Bool {
        adding = true
        defer { adding = false }
        do {
            let body = APIClient.TaskBody(action: action, payload: payload, time_offset: timeOffset)
            _ = try await APIClient.shared.createTask(tenantId, serverId, schedule.id, body)
            await load()
            return true
        } catch let e as APIError {
            actionError = e.message
            return false
        } catch {
            actionError = error.localizedDescription
            return false
        }
    }

    func delete(_ task: ScheduleTask) async {
        do {
            try await APIClient.shared.deleteTask(tenantId, serverId, schedule.id, task.id)
            await load()
        } catch let e as APIError {
            actionError = e.message
        } catch {
            actionError = error.localizedDescription
        }
    }
}
