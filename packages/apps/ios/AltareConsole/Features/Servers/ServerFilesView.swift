import SwiftUI
import UniformTypeIdentifiers

struct ServerFilesView: View {
    let tenantId: String
    let serverId: String

    @State private var model: FilesModel

    // Sheets / dialogs
    @State private var editorTarget: FilesModel.EditTarget?
    @State private var showNewFolder = false
    @State private var newFolderName = ""
    @State private var renameTarget: FileEntry?
    @State private var renameText = ""
    @State private var showImporter = false

    init(tenantId: String, serverId: String) {
        self.tenantId = tenantId
        self.serverId = serverId
        _model = State(initialValue: FilesModel(tenantId: tenantId, serverId: serverId))
    }

    var body: some View {
        VStack(spacing: 0) {
            pathBar
            content
        }
        .task { if model.entries.isEmpty && model.error == nil { await model.load() } }
        .refreshable { await model.load() }
        .sheet(item: $editorTarget) { target in
            FileEditorSheet(tenantId: tenantId, serverId: serverId, path: target.path, name: target.name) {
                Task { await model.load() }
            }
        }
        .fileImporter(isPresented: $showImporter, allowedContentTypes: [.item], allowsMultipleSelection: false) { result in
            handleImport(result)
        }
        .alert("New Folder", isPresented: $showNewFolder) {
            TextField("Folder name", text: $newFolderName)
            Button("Cancel", role: .cancel) { newFolderName = "" }
            Button("Create") {
                let name = newFolderName.trimmingCharacters(in: .whitespaces)
                newFolderName = ""
                guard !name.isEmpty else { return }
                Task { await model.createDirectory(name: name) }
            }
        }
        .alert("Rename", isPresented: Binding(get: { renameTarget != nil }, set: { if !$0 { renameTarget = nil } })) {
            TextField("Name", text: $renameText)
            Button("Cancel", role: .cancel) { renameTarget = nil }
            Button("Rename") {
                let to = renameText.trimmingCharacters(in: .whitespaces)
                let entry = renameTarget
                renameTarget = nil
                guard let entry, !to.isEmpty, to != entry.name else { return }
                Task { await model.rename(entry, to: to) }
            }
        }
        .alert("Error", isPresented: Binding(get: { model.actionError != nil }, set: { if !$0 { model.actionError = nil } })) {
            Button("OK", role: .cancel) { model.actionError = nil }
        } message: {
            Text(model.actionError ?? "")
        }
        .toolbar {
            ToolbarItemGroup(placement: .topBarTrailing) {
                if model.uploading {
                    ProgressView().controlSize(.small)
                }
                Menu {
                    Button { showImporter = true } label: { Label("Upload File", systemImage: "arrow.up.doc") }
                    Button { showNewFolder = true } label: { Label("New Folder", systemImage: "folder.badge.plus") }
                } label: {
                    Image(systemName: "plus")
                }
                .disabled(model.uploading)
            }
        }
    }

    // MARK: - Path bar

    private var pathBar: some View {
        HStack(spacing: 10) {
            Button {
                Task { await model.goUp() }
            } label: {
                Image(systemName: "arrow.up.left.circle")
            }
            .buttonStyle(.glass)
            .disabled(model.path == "/")

            Text(model.path)
                .font(.system(.footnote, design: .monospaced))
                .foregroundStyle(.secondary)
                .lineLimit(1)
                .truncationMode(.head)
                .frame(maxWidth: .infinity, alignment: .leading)
        }
        .padding(.horizontal)
        .padding(.vertical, 8)
    }

    // MARK: - Content

    @ViewBuilder
    private var content: some View {
        if model.loading && model.entries.isEmpty {
            LoadingView()
        } else if let error = model.error, model.entries.isEmpty {
            ErrorStateView(title: "Couldn't load files", message: error, systemImage: "folder.badge.questionmark") {
                Task { await model.load() }
            }
        } else if model.entries.isEmpty {
            ContentUnavailableView("Empty Folder", systemImage: "folder", description: Text("No files in this directory."))
        } else {
            List {
                ForEach(model.entries) { entry in
                    Button {
                        tap(entry)
                    } label: {
                        FileRow(entry: entry)
                    }
                    .buttonStyle(.plain)
                    .swipeActions(edge: .trailing, allowsFullSwipe: false) {
                        Button(role: .destructive) {
                            Task { await model.delete(entry) }
                        } label: { Label("Delete", systemImage: "trash") }
                        Button {
                            renameText = entry.name
                            renameTarget = entry
                        } label: { Label("Rename", systemImage: "pencil") }
                        .tint(Palette.accent)
                    }
                }
            }
            .listStyle(.plain)
            .scrollContentBackground(.hidden)
        }
    }

    private func tap(_ entry: FileEntry) {
        if !entry.isFile {
            Task { await model.enter(entry) }
        } else if model.isEditable(entry) {
            editorTarget = FilesModel.EditTarget(path: model.fullPath(entry.name), name: entry.name)
        }
    }

    private func handleImport(_ result: Result<[URL], Error>) {
        switch result {
        case .success(let urls):
            guard let url = urls.first else { return }
            Task { await model.upload(from: url) }
        case .failure(let error):
            model.actionError = error.localizedDescription
        }
    }
}

// MARK: - Row

private struct FileRow: View {
    let entry: FileEntry
    var body: some View {
        HStack(spacing: 12) {
            Image(systemName: icon)
                .foregroundStyle(entry.isFile ? Color.secondary : Palette.accent)
                .frame(width: 24)
            VStack(alignment: .leading, spacing: 2) {
                Text(entry.name).font(.body).lineLimit(1)
                HStack(spacing: 6) {
                    if entry.isFile {
                        Text(Format.bytes(entry.size))
                    }
                    if let mod = entry.modifiedAt {
                        Text(Format.relative(mod))
                    }
                }
                .font(.caption)
                .foregroundStyle(.secondary)
            }
            Spacer()
            if !entry.isFile {
                Image(systemName: "chevron.right").font(.caption).foregroundStyle(.tertiary)
            }
        }
        .padding(.vertical, 4)
        .contentShape(Rectangle())
    }

    private var icon: String {
        if entry.isSymlink { return "arrow.triangle.turn.up.right.diamond" }
        if !entry.isFile { return "folder.fill" }
        return "doc.text"
    }
}

// MARK: - Model

@MainActor
@Observable
final class FilesModel {
    struct EditTarget: Identifiable {
        let path: String
        let name: String
        var id: String { path }
    }

    let tenantId: String
    let serverId: String

    var path: String = "/"
    var entries: [FileEntry] = []
    var loading = false
    var uploading = false
    var error: String?
    var actionError: String?

    init(tenantId: String, serverId: String) {
        self.tenantId = tenantId
        self.serverId = serverId
    }

    func fullPath(_ name: String) -> String {
        if path == "/" { return "/\(name)" }
        return "\(path)/\(name)"
    }

    func isEditable(_ entry: FileEntry) -> Bool {
        guard entry.isFile, !entry.isSymlink else { return false }
        if let mime = entry.mime {
            if mime.hasPrefix("text/") { return true }
            if mime.contains("json") || mime.contains("xml") || mime.contains("yaml") || mime.contains("javascript") || mime.contains("x-sh") { return true }
            return false
        }
        // No mime → only offer if reasonably small.
        return entry.size <= 512 * 1024
    }

    func load() async {
        loading = true
        defer { loading = false }
        do {
            let list = try await APIClient.shared.files(tenantId, serverId, path: path)
            entries = list.items.sorted { lhs, rhs in
                if lhs.isFile != rhs.isFile { return !lhs.isFile && rhs.isFile }
                return lhs.name.localizedCaseInsensitiveCompare(rhs.name) == .orderedAscending
            }
            error = nil
        } catch let e as APIError {
            error = e.message
        } catch {
            self.error = error.localizedDescription
        }
    }

    func enter(_ entry: FileEntry) async {
        guard !entry.isFile else { return }
        path = fullPath(entry.name)
        entries = []
        await load()
    }

    func goUp() async {
        guard path != "/" else { return }
        var comps = path.split(separator: "/").map(String.init)
        if !comps.isEmpty { comps.removeLast() }
        path = comps.isEmpty ? "/" : "/" + comps.joined(separator: "/")
        entries = []
        await load()
    }

    func createDirectory(name: String) async {
        do {
            try await APIClient.shared.createDirectory(tenantId, serverId, path: path, name: name)
            await load()
        } catch let e as APIError {
            actionError = e.message
        } catch {
            actionError = error.localizedDescription
        }
    }

    func delete(_ entry: FileEntry) async {
        do {
            try await APIClient.shared.deleteFiles(tenantId, serverId, paths: [fullPath(entry.name)])
            await load()
        } catch let e as APIError {
            actionError = e.message
        } catch {
            actionError = error.localizedDescription
        }
    }

    func rename(_ entry: FileEntry, to: String) async {
        do {
            try await APIClient.shared.renameFile(tenantId, serverId, from: fullPath(entry.name), to: fullPath(to))
            await load()
        } catch let e as APIError {
            actionError = e.message
        } catch {
            actionError = error.localizedDescription
        }
    }

    func upload(from url: URL) async {
        uploading = true
        defer { uploading = false }
        let needsScope = url.startAccessingSecurityScopedResource()
        defer { if needsScope { url.stopAccessingSecurityScopedResource() } }
        do {
            let data = try Data(contentsOf: url)
            let name = url.lastPathComponent
            let mime = mimeType(for: url)
            let presigned = try await APIClient.shared.uploadURL(tenantId, serverId, directory: path)
            try await APIClient.shared.uploadData(to: presigned, fileName: name, data: data, mime: mime)
            // Presigned uploads land at root; relocate into the current directory if needed.
            if path != "/" {
                try? await APIClient.shared.renameFile(tenantId, serverId, from: "/\(name)", to: "\(path)/\(name)")
            }
            await load()
        } catch let e as APIError {
            actionError = e.message
        } catch {
            actionError = error.localizedDescription
        }
    }

    private func mimeType(for url: URL) -> String {
        if let type = UTType(filenameExtension: url.pathExtension), let mime = type.preferredMIMEType {
            return mime
        }
        return "application/octet-stream"
    }
}

// MARK: - Editor sheet

private struct FileEditorSheet: View {
    let tenantId: String
    let serverId: String
    let path: String
    let name: String
    let onSaved: () -> Void

    @Environment(\.dismiss) private var dismiss
    @State private var content = ""
    @State private var loading = true
    @State private var saving = false
    @State private var error: String?

    var body: some View {
        NavigationStack {
            Group {
                if loading {
                    LoadingView()
                } else if let error {
                    ErrorStateView(title: "Couldn't open file", message: error, systemImage: "doc.badge.ellipsis") {
                        Task { await load() }
                    }
                } else {
                    TextEditor(text: $content)
                        .font(.system(.footnote, design: .monospaced))
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                        .scrollContentBackground(.hidden)
                        .padding(8)
                        .glassEffect(.regular, in: .rect(cornerRadius: 16))
                        .padding()
                }
            }
            .appBackground()
            .navigationTitle(name)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Close") { dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Save") { Task { await save() } }
                        .disabled(loading || saving)
                }
            }
            .overlay {
                if saving { Color.black.opacity(0.05).ignoresSafeArea(); ProgressView() }
            }
        }
        .task { await load() }
    }

    private func load() async {
        loading = true
        defer { loading = false }
        do {
            let res = try await APIClient.shared.fileContents(tenantId, serverId, path: path)
            content = res.content
            error = nil
        } catch let e as APIError {
            error = e.message
        } catch {
            self.error = error.localizedDescription
        }
    }

    private func save() async {
        saving = true
        defer { saving = false }
        do {
            try await APIClient.shared.writeFile(tenantId, serverId, path: path, content: content)
            onSaved()
            dismiss()
        } catch let e as APIError {
            error = e.message
        } catch {
            self.error = error.localizedDescription
        }
    }
}
