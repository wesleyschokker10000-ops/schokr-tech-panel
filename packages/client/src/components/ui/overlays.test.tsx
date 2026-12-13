import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Modal } from './Modal';
import { SideSheet } from './SideSheet';
import { DropdownScrollArea } from './DropdownScrollArea';

let root: Root;
let container: HTMLDivElement;
beforeEach(() => {
  vi.useFakeTimers();
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('holds the exit state until removal and cancels stale exits on rapid reopen', async () => {
  const render = (open: boolean) =>
    act(async () =>
      root.render(
        <Modal open={open} onClose={() => {}} title="Transfer">
          Form
        </Modal>,
      ),
    );
  await render(true);
  await render(false);
  expect(document.querySelector('[role="dialog"]')?.className).toContain('animate-modal-out');
  await act(async () => vi.advanceTimersByTime(160));
  expect(document.querySelector('[role="dialog"]')?.className).toContain('animate-modal-out');
  await render(true);
  await act(async () => vi.advanceTimersByTime(300));
  expect(document.querySelector('[role="dialog"]')?.className).toContain('animate-modal-in');
  await render(false);
  await act(async () => vi.advanceTimersByTime(200));
  expect(document.querySelector('[role="dialog"]')).toBeNull();
});

it('keeps the page locked through sheet exit and restores focus without scrolling', async () => {
  const trigger = document.createElement('button');
  document.body.append(trigger);
  trigger.focus();
  const focus = vi.spyOn(trigger, 'focus');
  const render = (open: boolean, disabled = false) =>
    act(async () =>
      root.render(
        <SideSheet open={open} closeDisabled={disabled} onClose={() => {}} title="Create">
          Form
        </SideSheet>,
      ),
    );
  await render(true);
  await render(true, true);
  expect(focus).not.toHaveBeenCalled();
  await render(false);
  expect(document.body.style.overflow).toBe('hidden');
  await act(async () => vi.advanceTimersByTime(260));
  expect(document.body.style.overflow).toBe('');
  expect(focus).toHaveBeenCalledWith({ preventScroll: true });
  trigger.remove();
});

it('offers directional scrolling only while there are hidden options', async () => {
  let notifyResize: () => void = () => {};
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(callback: () => void) {
        notifyResize = callback;
      }
      observe() {}
      disconnect() {}
    },
  );
  await act(async () =>
    root.render(
      <DropdownScrollArea maxHeight={180}>
        <button>Last option</button>
      </DropdownScrollArea>,
    ),
  );
  const viewport = container.querySelector('.dropdown-scroll-viewport') as HTMLDivElement;
  Object.defineProperties(viewport, { clientHeight: { value: 180 }, scrollHeight: { value: 600 } });
  const scrollBy = vi.fn();
  viewport.scrollBy = scrollBy;
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  await act(async () => notifyResize());
  const down = container.querySelector('[data-direction="down"]') as HTMLButtonElement;
  expect(down).not.toBeNull();
  expect(container.querySelector('[data-direction="up"]')).toBeNull();
  await act(async () => down.click());
  expect(scrollBy).toHaveBeenCalledWith({ top: viewport.clientHeight * 0.7, behavior: 'smooth' });
  viewport.scrollTop = 420;
  await act(async () => viewport.dispatchEvent(new Event('scroll')));
  expect(container.querySelector('[data-direction="down"]')).toBeNull();
  expect(container.querySelector('[data-direction="up"]')).not.toBeNull();
});

it('keeps dialog actions outside the content surface while preserving validated form submission', async () => {
  const { ModalFooter } = await import('./Modal');
  const { ValidatedForm } = await import('./ValidatedInput');
  const submit = vi.fn((event: React.FormEvent) => event.preventDefault());
  await act(async () =>
    root.render(
      <Modal
        open
        onClose={() => {}}
        title="Create folder"
        subtitle="Enter a folder name"
        form={<ValidatedForm onSubmit={submit} />}
        footer={
          <ModalFooter>
            <button type="button" data-dialog-cancel="true">
              Cancel
            </button>
            <button type="submit">Create</button>
          </ModalFooter>
        }
      >
        <label>
          Folder name
          <input required name="folder" />
        </label>
      </Modal>,
    ),
  );
  const dialog = document.querySelector('[role="dialog"]')!;
  const surface = dialog.querySelector('[data-modal-surface]')!;
  const footer = dialog.querySelector('[data-modal-footer]')!;
  expect(surface.contains(footer)).toBe(false);
  expect(surface.querySelector('h2')?.textContent).toBe('Create folder');
  expect(dialog.querySelector('form')?.contains(footer)).toBe(true);
  const create = footer.querySelector<HTMLButtonElement>('[type="submit"]')!;
  await act(async () => create.click());
  expect(submit).not.toHaveBeenCalled();
  surface.querySelector<HTMLInputElement>('input')!.value = 'logs';
  await act(async () => create.click());
  expect(submit).toHaveBeenCalledOnce();
});

it('hides the corner close button for step-based sheets without blocking the footer close', async () => {
  await act(async () =>
    root.render(
      <SideSheet open hideClose onClose={() => {}} title="Create team">
        Step content
      </SideSheet>,
    ),
  );
  expect(document.querySelector('section > button[aria-label="Close Create team"]')).toBeNull();
  expect(document.body.textContent).toContain('Close');
  await act(async () =>
    root.render(
      <SideSheet open onClose={() => {}} title="Create team">
        Step content
      </SideSheet>,
    ),
  );
  expect(document.querySelector('section > button[aria-label="Close Create team"]')).not.toBeNull();
});
