import { ValidatedForm, ValidatedInput as Input } from '@/components/ui/ValidatedInput';
import { fileNameError } from '@/utils/formValidation';
import React from 'react';
import Modal, { ModalFooter } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import type { FileEntry } from './types';
import { getNameFromPath } from './utils';
export function FileModals({
  createFolderOpen,
  setCreateFolderOpen,
  creatingFolder,
  folderName,
  setFolderName,
  handleCreateFolder,
  createFileOpen,
  setCreateFileOpen,
  creatingFile,
  fileName,
  setFileName,
  handleCreateFile,
  renameState,
  setRenameState,
  renaming,
  renameMode,
  renameValue,
  setRenameValue,
  handleRename,
  deleteState,
  setDeleteState,
  deleting,
  handleDelete,
  massDeleteOpen,
  setMassDeleteOpen,
  massDeleting,
  handleMassDelete,
  selectedPaths,
  copyWarn,
  setCopyWarn,
}: {
  createFolderOpen: boolean;
  setCreateFolderOpen: React.Dispatch<React.SetStateAction<boolean>>;
  creatingFolder: boolean;
  folderName: string;
  setFolderName: React.Dispatch<React.SetStateAction<string>>;
  handleCreateFolder: (e: React.FormEvent) => Promise<void>;
  createFileOpen: boolean;
  setCreateFileOpen: React.Dispatch<React.SetStateAction<boolean>>;
  creatingFile: boolean;
  fileName: string;
  setFileName: React.Dispatch<React.SetStateAction<string>>;
  handleCreateFile: (e: React.FormEvent) => Promise<void>;
  renameState: {
    path: string;
    entry: FileEntry;
  } | null;
  setRenameState: React.Dispatch<
    React.SetStateAction<{
      path: string;
      entry: FileEntry;
    } | null>
  >;
  renaming: boolean;
  renameMode: 'rename' | 'move';
  renameValue: string;
  setRenameValue: React.Dispatch<React.SetStateAction<string>>;
  handleRename: (e: React.FormEvent) => Promise<void>;
  deleteState: {
    path: string;
    entry: FileEntry;
  } | null;
  setDeleteState: React.Dispatch<
    React.SetStateAction<{
      path: string;
      entry: FileEntry;
    } | null>
  >;
  deleting: boolean;
  handleDelete: (e: React.FormEvent) => Promise<void>;
  massDeleteOpen: boolean;
  setMassDeleteOpen: React.Dispatch<React.SetStateAction<boolean>>;
  massDeleting: boolean;
  handleMassDelete: () => Promise<void>;
  selectedPaths: Set<string>;
  copyWarn: {
    open: boolean;
    folders: number;
    files: number;
  };
  setCopyWarn: React.Dispatch<
    React.SetStateAction<{
      open: boolean;
      folders: number;
      files: number;
    }>
  >;
}) {
  return (
    <>
      {/* Create folder */}
      <Modal
        open={createFolderOpen}
        onClose={() => (creatingFolder ? null : setCreateFolderOpen(false))}
        title="Create folder"
        subtitle="Enter a name for the new folder"
        footer={
          <ModalFooter>
            <Button
              type="button"
              variant="ghost"
              size="md"
              onClick={() => (creatingFolder ? null : setCreateFolderOpen(false))}
              data-dialog-cancel="true"
            >
              Cancel
            </Button>
            <Button type="submit" size="md" isLoading={creatingFolder} disabled={!folderName.trim()}>
              Create
            </Button>
          </ModalFooter>
        }
        form={<ValidatedForm onSubmit={handleCreateFolder} />}
      >
        <div className="space-y-4">
          <div className="space-y-2">
            <label htmlFor="new-folder-name" className="text-xs font-medium text-neutral-700 dark:text-neutral-200">
              Folder name
            </label>
            <Input
              id="new-folder-name"
              required
              validate={fileNameError}
              value={folderName}
              onChange={(e) => setFolderName(e.target.value)}
              placeholder="e.g. logs"
              autoFocus
              disabled={creatingFolder}
            />
          </div>
        </div>
      </Modal>

      {/* Create file */}
      <Modal
        open={createFileOpen}
        onClose={() => (creatingFile ? null : setCreateFileOpen(false))}
        title="New file"
        subtitle="Provide a file name"
        footer={
          <ModalFooter>
            <Button
              type="button"
              variant="ghost"
              size="md"
              onClick={() => (creatingFile ? null : setCreateFileOpen(false))}
              data-dialog-cancel="true"
            >
              Cancel
            </Button>
            <Button type="submit" size="md" isLoading={creatingFile} disabled={!fileName.trim()}>
              Create
            </Button>
          </ModalFooter>
        }
        form={<ValidatedForm onSubmit={handleCreateFile} />}
      >
        <div className="space-y-4">
          <div className="space-y-2">
            <label htmlFor="new-file-name" className="text-xs font-medium text-neutral-700 dark:text-neutral-200">
              File name
            </label>
            <Input
              id="new-file-name"
              required
              validate={fileNameError}
              value={fileName}
              onChange={(e) => setFileName(e.target.value)}
              placeholder="e.g. server.properties"
              autoFocus
              disabled={creatingFile}
            />
          </div>
        </div>
      </Modal>

      {/* Rename / Move */}
      <Modal
        open={!!renameState}
        onClose={() => (renaming ? null : setRenameState(null))}
        title={renameMode === 'move' ? 'Move' : `Rename ${renameState?.entry.isFile ? 'file' : 'folder'}`}
        subtitle={renameMode === 'move' ? 'Enter a full path like /folder/newname' : 'Enter a new name'}
        footer={
          <ModalFooter>
            <Button
              type="button"
              variant="ghost"
              size="md"
              onClick={() => (renaming ? null : setRenameState(null))}
              data-dialog-cancel="true"
            >
              Cancel
            </Button>
            <Button type="submit" size="md" isLoading={renaming} disabled={!renameValue.trim()}>
              Rename
            </Button>
          </ModalFooter>
        }
        form={<ValidatedForm onSubmit={handleRename} />}
      >
        <div className="space-y-4">
          <div className="space-y-2">
            <label htmlFor="rename-file-name" className="text-xs font-medium text-neutral-700 dark:text-neutral-200">
              {renameMode === 'move' ? 'Destination path' : 'New name'}
            </label>
            <Input
              id="rename-file-name"
              required
              validate={(value) => fileNameError(value, renameMode === 'move')}
              value={renameValue}
              onChange={(e) => setRenameValue(e.target.value)}
              autoFocus
              disabled={renaming}
            />
          </div>
        </div>
      </Modal>

      {/* Delete confirm */}
      <Modal
        open={!!deleteState}
        onClose={() => (deleting ? null : setDeleteState(null))}
        title="Delete"
        subtitle="This action is irreversible"
        footer={
          <ModalFooter>
            <Button
              type="button"
              variant="ghost"
              size="md"
              onClick={() => (deleting ? null : setDeleteState(null))}
              data-dialog-cancel="true"
            >
              Cancel
            </Button>
            <Button type="submit" size="md" variant="destructive" isLoading={deleting}>
              Delete
            </Button>
          </ModalFooter>
        }
        form={<ValidatedForm onSubmit={handleDelete} />}
      >
        <div className="space-y-4">
          <p className="text-sm text-neutral-600 dark:text-neutral-300">
            Are you sure you want to delete{' '}
            <span className="font-semibold">{deleteState ? getNameFromPath(deleteState.path) : ''}</span>?
          </p>
        </div>
      </Modal>

      {/* Mass delete confirm */}
      <Modal
        open={massDeleteOpen}
        onClose={() => (massDeleting ? null : setMassDeleteOpen(false))}
        title="Delete selected"
        subtitle="This action is irreversible"
        footer={
          <ModalFooter>
            <Button
              type="button"
              variant="ghost"
              size="md"
              onClick={() => (massDeleting ? null : setMassDeleteOpen(false))}
              data-dialog-cancel="true"
            >
              Cancel
            </Button>
            <Button type="button" size="md" variant="destructive" isLoading={massDeleting} onClick={handleMassDelete}>
              Delete
            </Button>
          </ModalFooter>
        }
      >
        <div className="space-y-4">
          <p className="text-sm text-neutral-600 dark:text-neutral-300">
            Are you sure you want to delete <span className="font-semibold">{selectedPaths.size}</span> selected item
            {selectedPaths.size === 1 ? '' : 's'}?
          </p>
        </div>
      </Modal>

      {/* Copy warning (folders not allowed) */}
      <Modal
        open={copyWarn.open}
        onClose={() =>
          setCopyWarn((p) => ({
            ...p,
            open: false,
          }))
        }
        title="Folders cannot be copied"
        subtitle="Only files are added to the clipboard"
        footer={
          <ModalFooter>
            <Button
              type="button"
              size="md"
              onClick={() =>
                setCopyWarn((p) => ({
                  ...p,
                  open: false,
                }))
              }
            >
              OK
            </Button>
          </ModalFooter>
        }
      >
        <div className="space-y-4">
          <div className="text-sm text-neutral-600 dark:text-neutral-300">
            You selected <span className="font-semibold">{copyWarn.folders}</span> folder
            {copyWarn.folders === 1 ? '' : 's'}. Folders cannot be copied or duplicated. We added{' '}
            <span className="font-semibold">{copyWarn.files}</span> file{copyWarn.files === 1 ? '' : 's'} to the
            clipboard.
          </div>
        </div>
      </Modal>
    </>
  );
}
