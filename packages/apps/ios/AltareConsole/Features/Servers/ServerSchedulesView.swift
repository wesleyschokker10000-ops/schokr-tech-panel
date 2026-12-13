import SwiftUI

struct ServerSchedulesView: View {
    let tenantId: String
    let serverId: String

    @State private var model: SchedulesModel
    @State private var showCreate = false
    @State private var pendingDelete: Schedule?

    init(tenantId: String, serverId: String) {
        self.tenantId = tenantId
        self.serverId = serverId
        _model = State(initialValue: SchedulesModel(tenantId: tenantId, serverId: serverId))
    }

    var body: some View {
        Group {
            if model.loading && model.schedules.isEmpty {
                LoadingView()
            } else if let error = model.error, model.schedules.isEmpty {
                ErrorStateView(title: "Couldn't load schedules", message: error, systemImage: "calendar.badge.exclamationmark") {
                    Task { await model.load() }
                }
            } else if model.schedules.isEmpty {
                ContentUnavailableView(
                    "No Schedules",
                    systemImage: "calendar",
                    description: Text("Create a schedule to run tasks automatically on a cron timer.")
                )
            } else {
                List {
                    ForEach(model.schedules) { schedule in
                        NavigationLink {
                            ScheduleDetailView(tenantId: tenantId, serverId: serverId, schedule: schedule)
                        } label: {
                            ScheduleRow(schedule: schedule)
                        }
                        .buttonStyle(.plain)
                            .listRowBackground(Color.clear)
                            .listRowSeparator(.hidden)
                            .swipeActions(edge: .trailing) {
                                Button(role: .destructive) {
                                    pendingDelete = schedule
                                } label: { Label("Delete", systemImage: "trash") }
                            }
                            .contextMenu {
                                Button(role: .destructive) {
                                    pendingDelete = schedule
                                } label: { Label("Delete", systemImage: "trash") }
                            }
                    }
                }
                .listStyle(.plain)
                .scrollContentBackground(.hidden)
            }
        }
        .appBackground()
        .navigationTitle("Schedules")
        .navigationBarTitleDisplayMode(.inline)
        .task { if model.schedules.isEmpty && model.error == nil { await model.load() } }
        .refreshable { await model.load() }
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                Button {
                    showCreate = true
                } label: {
                    Image(systemName: "plus")
                }
                .disabled(model.creating)
            }
        }
        .sheet(isPresented: $showCreate) {
            CreateScheduleSheet(model: model)
        }
        .confirmationDialog(
            "Delete Schedule?",
            isPresented: Binding(get: { pendingDelete != nil }, set: { if !$0 { pendingDelete = nil } }),
            titleVisibility: .visible,
            presenting: pendingDelete
        ) { schedule in
            Button("Delete", role: .destructive) {
                Task { await model.delete(schedule) }
                pendingDelete = nil
            }
            Button("Cancel", role: .cancel) { pendingDelete = nil }
        } message: { schedule in
            Text("\(schedule.name ?? "This schedule") and its \(schedule.tasks.count) task\(schedule.tasks.count == 1 ? "" : "s") will be removed.")
        }
        .alert("Error", isPresented: Binding(get: { model.actionError != nil }, set: { if !$0 { model.actionError = nil } })) {
            Button("OK", role: .cancel) { model.actionError = nil }
        } message: {
            Text(model.actionError ?? "")
        }
    }
}

// MARK: - Row

private struct ScheduleRow: View {
    let schedule: Schedule

    private var cronSummary: String {
        let cron = schedule.cron ?? CronExpression()
        return "\(cron.minute) \(cron.hour) \(cron.dayOfMonth) \(cron.month) \(cron.dayOfWeek)"
    }

    private var taskCountText: String {
        let count = schedule.tasks.count
        return "\(count) task\(count == 1 ? "" : "s")"
    }

    var body: some View {
        GlassCard {
            VStack(alignment: .leading, spacing: 10) {
                HStack(spacing: 8) {
                    Image(systemName: "calendar")
                        .foregroundStyle(Palette.accent)
                        .frame(width: 22)
                    Text(schedule.name ?? "Schedule")
                        .font(.headline)
                        .lineLimit(1)
                    Spacer()
                    StatusDot(status: schedule.isActive ? "running" : "offline")
                    Text(schedule.isActive ? "Active" : "Inactive")
                        .font(.caption)
                        .foregroundStyle(.secondary)
                }

                Text(cronSummary)
                    .font(.subheadline.monospaced())
                    .foregroundStyle(.secondary)
                    .lineLimit(1)

                HStack(spacing: 6) {
                    Image(systemName: "clock")
                    Text(Format.relative(schedule.nextRunAt))
                    Text("·")
                    Image(systemName: "list.bullet")
                    Text(taskCountText)
                }
                .font(.caption)
                .foregroundStyle(.secondary)
            }
        }
        .padding(.vertical, 4)
    }
}

// MARK: - Create sheet

private struct CreateScheduleSheet: View {
    let model: SchedulesModel

    @Environment(\.dismiss) private var dismiss

    @State private var name = ""
    @State private var minute = "*"
    @State private var hour = "*"
    @State private var dayOfMonth = "*"
    @State private var month = "*"
    @State private var dayOfWeek = "*"
    @State private var isActive = true

    private var canCreate: Bool {
        !name.trimmingCharacters(in: .whitespaces).isEmpty && !model.creating
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    SectionCard(title: "Schedule", systemImage: "calendar.badge.plus") {
                        TextField("Name", text: $name)
                            .textInputAutocapitalization(.words)
                            .autocorrectionDisabled()
                            .altareField()
                    }

                    SectionCard(title: "Cron", systemImage: "clock.arrow.circlepath") {
                        VStack(spacing: 12) {
                            cronField("Minute", systemImage: "number", text: $minute)
                            cronField("Hour", systemImage: "clock", text: $hour)
                            cronField("Day of Month", systemImage: "calendar.day.timeline.left", text: $dayOfMonth)
                            cronField("Month", systemImage: "calendar", text: $month)
                            cronField("Day of Week", systemImage: "calendar.badge.clock", text: $dayOfWeek)
                            Text("Use cron syntax. \"*\" matches every value.")
                                .font(.caption)
                                .foregroundStyle(.secondary)
                                .frame(maxWidth: .infinity, alignment: .leading)
                        }
                    }

                    SectionCard {
                        Toggle("Active", isOn: $isActive)
                            .tint(Palette.accent)
                    }

                    PrimaryButton(title: "Create", systemImage: "plus", isLoading: model.creating, enabled: canCreate) {
                        Task {
                            let ok = await model.create(
                                name: name.trimmingCharacters(in: .whitespaces),
                                minute: cronValue(minute),
                                hour: cronValue(hour),
                                dayOfMonth: cronValue(dayOfMonth),
                                month: cronValue(month),
                                dayOfWeek: cronValue(dayOfWeek),
                                isActive: isActive
                            )
                            if ok { dismiss() }
                        }
                    }
                }
                .padding()
            }
            .appBackground()
            .navigationTitle("New Schedule")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .topBarLeading) {
                    Button("Cancel") { dismiss() }
                }
            }
        }
    }

    private func cronValue(_ raw: String) -> String {
        let trimmed = raw.trimmingCharacters(in: .whitespaces)
        return trimmed.isEmpty ? "*" : trimmed
    }

    private func cronField(_ label: String, systemImage: String, text: Binding<String>) -> some View {
        HStack(spacing: 12) {
            Label(label, systemImage: systemImage)
                .font(.subheadline)
                .foregroundStyle(.secondary)
                .frame(maxWidth: .infinity, alignment: .leading)
            TextField("*", text: text)
                .multilineTextAlignment(.center)
                .autocorrectionDisabled()
                .textInputAutocapitalization(.never)
                .font(.body.monospaced())
                .frame(width: 96)
                .altareField()
        }
    }
}

// MARK: - Model

@MainActor
@Observable
final class SchedulesModel {
    let tenantId: String
    let serverId: String

    var schedules: [Schedule] = []
    var loading = false
    var creating = false
    var error: String?
    var actionError: String?

    init(tenantId: String, serverId: String) {
        self.tenantId = tenantId
        self.serverId = serverId
    }

    func load() async {
        loading = true
        defer { loading = false }
        do {
            schedules = try await APIClient.shared.schedules(tenantId, serverId)
            error = nil
        } catch let e as APIError {
            error = e.message
        } catch {
            self.error = error.localizedDescription
        }
    }

    /// Returns true on success so the sheet can dismiss.
    func create(
        name: String,
        minute: String,
        hour: String,
        dayOfMonth: String,
        month: String,
        dayOfWeek: String,
        isActive: Bool
    ) async -> Bool {
        creating = true
        defer { creating = false }
        do {
            let body = APIClient.ScheduleBody(
                name: name,
                minute: minute,
                hour: hour,
                day_of_month: dayOfMonth,
                month: month,
                day_of_week: dayOfWeek,
                is_active: isActive
            )
            _ = try await APIClient.shared.createSchedule(tenantId, serverId, body)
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

    func delete(_ schedule: Schedule) async {
        do {
            try await APIClient.shared.deleteSchedule(tenantId, serverId, schedule.id)
            await load()
        } catch let e as APIError {
            actionError = e.message
        } catch {
            actionError = error.localizedDescription
        }
    }
}
