import { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import { ValidatedForm, ValidatedInput, ValidatedTextarea } from './ValidatedInput';
import { creditAmountError, fileNameError } from '@/utils/formValidation';

let root: Root;
afterEach(async () => {
  await act(async () => root?.unmount());
  document.body.innerHTML = '';
});
async function mount(element: React.ReactNode) {
  const el = document.createElement('div');
  document.body.append(el);
  root = createRoot(el);
  await act(async () => root.render(element));
  return el;
}
async function fill(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
  await act(async () => {
    const proto = el.tagName === 'INPUT' ? HTMLInputElement.prototype : HTMLTextAreaElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
it('shows accessible errors, focuses the first invalid field and only submits after correction', async () => {
  const submit = vi.fn();
  function Form() {
    const [email, setEmail] = useState('');
    return (
      <ValidatedForm
        onSubmit={(event) => {
          event.preventDefault();
          submit(email);
        }}
      >
        <ValidatedInput
          id="email"
          required
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          aria-describedby="help"
        />
        <span id="help">Email</span>
        <button type="submit">Save</button>
      </ValidatedForm>
    );
  }
  const el = await mount(<Form />);
  const input = el.querySelector('input')!;
  expect(input.getAttribute('aria-invalid')).toBeNull();
  await act(async () => el.querySelector('form')!.requestSubmit());
  expect(submit).not.toHaveBeenCalled();
  expect(document.activeElement).toBe(input);
  expect(input.getAttribute('aria-invalid')).toBe('true');
  const errorId = input.getAttribute('aria-describedby')!.split(' ').at(-1)!;
  expect(document.getElementById(errorId)?.textContent).toBe('This field is required.');
  await fill(input, 'broken@');
  expect(el.textContent).toContain('Enter a valid email address.');
  await fill(input, 'person@example.com');
  expect(input.getAttribute('aria-invalid')).toBeNull();
  expect(input.getAttribute('aria-describedby')).toBe('help');
  await act(async () => el.querySelector('form')!.requestSubmit());
  expect(submit).toHaveBeenCalledWith('person@example.com');
});
it('revalidates live balance changes and external submit buttons without losing entered values', async () => {
  const submit = vi.fn();
  function Form({ balance }: { balance: number }) {
    const [amount, setAmount] = useState('10');
    return (
      <>
        <ValidatedForm
          id="transfer"
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
        >
          <ValidatedInput
            required
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            validate={(value) => creditAmountError(value, balance)}
          />
        </ValidatedForm>
        <button type="submit" form="transfer">
          Send
        </button>
      </>
    );
  }
  const el = await mount(<Form balance={1000} />);
  await act(async () => root.render(<Form balance={900} />));
  expect(el.querySelector('input')!.value).toBe('10');
  await act(async () => el.querySelector('button')!.click());
  expect(submit).not.toHaveBeenCalled();
  expect(el.textContent).toContain('This amount exceeds your available balance.');
  await fill(el.querySelector('input')!, '9');
  await act(async () => el.querySelector('button')!.click());
  expect(submit).toHaveBeenCalledOnce();
});
it('blocks whitespace-only commands and invalid filenames; disabled and read-only fields never show errors or block submission', async () => {
  const submit = vi.fn();
  function Form() {
    const [name, setName] = useState('../file');
    const [command, setCommand] = useState('   ');
    return (
      <ValidatedForm
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <ValidatedInput
          value={name}
          required
          validate={fileNameError}
          onChange={(event) => setName(event.target.value)}
        />
        <ValidatedTextarea value={command} required onChange={(event) => setCommand(event.target.value)} />
        <ValidatedInput required value="invalid" type="email" disabled />
        <ValidatedInput required value="" readOnly />
        <button type="submit">Save</button>
      </ValidatedForm>
    );
  }
  const el = await mount(<Form />);
  await act(async () => el.querySelector('form')!.requestSubmit());
  expect(submit).not.toHaveBeenCalled();
  await fill(el.querySelector('input')!, '.env');
  await fill(el.querySelector('textarea')!, 'say Hello');
  await act(async () => el.querySelector('form')!.requestSubmit());
  expect(submit).toHaveBeenCalledOnce();
  expect(el.querySelector('input[disabled]')?.getAttribute('aria-invalid')).toBeNull();
  expect(el.querySelector('input[readonly]')?.getAttribute('aria-invalid')).toBeNull();
});
