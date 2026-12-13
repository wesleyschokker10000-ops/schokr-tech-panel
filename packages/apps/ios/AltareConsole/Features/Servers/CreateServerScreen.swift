import SwiftUI

@MainActor
@Observable
final class CreateServerModel {
    var name = ""
    var eggs: [EggInfo] = []
    var locations: [LocationInfo] = []
    var remaining = ResourceLimits()
    var selectedEggId: Int?
    var selectedLocation: String?
    var memoryMb = 1024
    var diskMb = 5120
    var cpuPercent = 100

    var loading = true
    var submitting = false
    var error: String?

    var canSubmit: Bool {
        !name.trimmingCharacters(in: .whitespaces).isEmpty
            && selectedEggId != nil
            && selectedLocation != nil
            && memoryMb > 0 && memoryMb <= remaining.memoryMb
            && diskMb > 0 && diskMb <= remaining.diskMb
            && cpuPercent > 0 && cpuPercent <= remaining.cpuPercent
            && remaining.serverSlots > 0
    }

    func load(_ tid: String) async {
        loading = true
        defer { loading = false }
        do {
            async let e = APIClient.shared.eggs()
            async let l = APIClient.shared.locations()
            async let r = APIClient.shared.resources(tid)
            let (eggs, locations, res) = try await (e, l, r)
            self.eggs = eggs
            self.locations = locations
            remaining = res.remaining
            selectedEggId = eggs.first?.eggId
            selectedLocation = locations.first.flatMap { $0.slug ?? $0.id }
            memoryMb = min(memoryMb, max(0, res.remaining.memoryMb))
            diskMb = min(diskMb, max(0, res.remaining.diskMb))
            cpuPercent = min(cpuPercent, max(0, res.remaining.cpuPercent))
        } catch let err as APIError {
            error = err.message
        } catch {
            self.error = "Couldn't load server options."
        }
    }

    func submit(_ tid: String) async -> Bool {
        guard canSubmit, let eggId = selectedEggId, let location = selectedLocation else { return false }
        submitting = true
        defer { submitting = false }
        do {
            _ = try await APIClient.shared.createServer(
                tid,
                name: name.trimmingCharacters(in: .whitespaces),
                eggId: eggId,
                memoryMb: memoryMb,
                diskMb: diskMb,
                cpuPercent: cpuPercent,
                location: location
            )
            return true
        } catch let err as APIError {
            error = err.message
            return false
        } catch {
            self.error = "Couldn't create the server."
            return false
        }
    }
}

struct CreateServerScreen: View {
    let tenantId: String
    var onCreated: () -> Void
    @Environment(\.dismiss) private var dismiss
    @State private var model = CreateServerModel()

    var body: some View {
        NavigationStack {
            Group {
                if model.loading {
                    LoadingView()
                } else {
                    form
                }
            }
            .appBackground()
            .navigationTitle("New server")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel") { dismiss() }
                }
            }
            .task { await model.load(tenantId) }
            .alert("Couldn't create server", isPresented: Binding(get: { model.error != nil }, set: { if !$0 { model.error = nil } })) {
                Button("OK") { model.error = nil }
            } message: { Text(model.error ?? "") }
        }
    }

    private var form: some View {
        ScrollView {
            VStack(spacing: 16) {
                SectionCard(title: "Details", systemImage: "square.dashed") {
                    TextField("Server name", text: $model.name).altareField()
                    pickerRow("Egg", systemImage: "shippingbox") {
                        Picker("Egg", selection: $model.selectedEggId) {
                            ForEach(model.eggs) { egg in
                                Text(egg.name ?? "Egg \(egg.eggId)").tag(Optional(egg.eggId))
                            }
                        }
                        .pickerStyle(.menu)
                        .labelsHidden()
                    }
                    pickerRow("Location", systemImage: "globe") {
                        Picker("Location", selection: $model.selectedLocation) {
                            ForEach(model.locations) { loc in
                                Text(loc.name ?? loc.slug ?? loc.id).tag(Optional(loc.slug ?? loc.id))
                            }
                        }
                        .pickerStyle(.menu)
                        .labelsHidden()
                    }
                }

                SectionCard(title: "Resources", systemImage: "gauge.with.dots.needle.67percent") {
                    stepper("Memory", value: $model.memoryMb, step: 256, limit: model.remaining.memoryMb, render: Format.megabytes)
                    stepper("Disk", value: $model.diskMb, step: 512, limit: model.remaining.diskMb, render: Format.megabytes)
                    stepper("CPU", value: $model.cpuPercent, step: 10, limit: model.remaining.cpuPercent, render: { "\($0)%" })
                    if model.remaining.serverSlots <= 0 {
                        Label("No server slots remaining — buy more in the store on the web.", systemImage: "exclamationmark.triangle")
                            .font(.caption).foregroundStyle(.secondary)
                    }
                }

                PrimaryButton(title: "Create server", systemImage: "plus", isLoading: model.submitting, enabled: model.canSubmit) {
                    Task { if await model.submit(tenantId) { onCreated(); dismiss() } }
                }
            }
            .padding()
        }
    }

    @ViewBuilder
    private func pickerRow<Content: View>(_ label: String, systemImage: String, @ViewBuilder content: () -> Content) -> some View {
        HStack {
            Label(label, systemImage: systemImage).font(.subheadline)
            Spacer()
            content()
        }
    }

    @ViewBuilder
    private func stepper(_ label: String, value: Binding<Int>, step: Int, limit: Int, render: @escaping (Int) -> String) -> some View {
        Stepper(value: value, in: 0...max(step, limit), step: step) {
            HStack {
                Text(label).font(.subheadline)
                Spacer()
                Text("\(render(value.wrappedValue)) / \(render(limit))")
                    .font(.caption.monospacedDigit())
                    .foregroundStyle(value.wrappedValue > limit ? Palette.danger : .secondary)
            }
        }
    }
}
