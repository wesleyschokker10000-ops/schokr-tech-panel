import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ConsoleTerminal } from './ansiTerminal';
import { stripAnsi } from './consoleFormatting';

let container: HTMLDivElement;
let terminal: ConsoleTerminal;

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  terminal = new ConsoleTerminal(container);
});

afterEach(() => {
  terminal.dispose();
  document.body.innerHTML = '';
});

describe('ConsoleTerminal', () => {
  it('appends finalized lines as rows', () => {
    terminal.write('hello\nworld\n');
    terminal.flushNow();
    expect(container.querySelectorAll('.console-row-enter').length).toBe(2);
    expect(container.textContent).toContain('hello');
    expect(container.textContent).toContain('world');
  });

  it('updates a single line in place on carriage returns', () => {
    terminal.write('\r[##----] 50%');
    terminal.write('\r[####--] 75%');
    terminal.flushNow();
    expect(container.querySelectorAll('.console-row-enter').length).toBe(0);
    expect(container.textContent.replace(/\s+/g, ' ').trim()).toContain('[####--] 75%');
    expect(container.textContent).not.toContain('50%');
  });

  it('finishes a progress line on newline', () => {
    terminal.write('\r[####--] 75%\n');
    terminal.flushNow();
    expect(container.querySelectorAll('.console-row-enter').length).toBe(1);
    expect(container.textContent).toContain('75%');
  });

  it('applies foreground, background and 256-color SGR styles', () => {
    terminal.write('\x1b[31mred\x1b[41mon-white\x1b[38;5;196m256-red\x1b[0mplain\n');
    terminal.flushNow();
    const html = container.querySelector('.console-row-enter')!.innerHTML;
    expect(html).toContain('color: #ff5555');
    expect(html).toContain('background: #5f0000');
    expect(html).toContain('color: rgb(255,0,0)');
  });

  it('supports erase-in-line and cursor-left overwrite', () => {
    terminal.write('abcdef');
    terminal.write('\x1b[D\x1b[DX'); // move left twice, overwrite
    terminal.write('\x1b[K'); // erase to end of line
    terminal.write('\n');
    terminal.flushNow();
    expect(container.querySelectorAll('.console-row-enter').length).toBe(1);
    const text = container.textContent.replace(/\s+/g, '');
    expect(text).toContain('abcdX');
  });

  it('renders timestamp, Server and client badges', () => {
    terminal.write('[12:34:56 INFO] : [client] booting\n');
    terminal.write('container@altare~ server started\n');
    terminal.flushNow();
    const rows = Array.from(container.querySelectorAll('.console-row-enter'));
    expect(rows.length).toBe(2);
    expect(rows[0].textContent).toContain('12:34:56');
    expect(rows[0].textContent).toContain('client');
    expect(rows[1].textContent).toContain('container@pterodactyl~');
  });

  it('brands live Wings daemon and container prefixes with a lighter brand orange', () => {
    // Exact SGR sequence captured from a temporary production Wings server.
    terminal.write(
      '\x1b[33m\x1b[1m[Pterodactyl Daemon]:\x1b[39m Checking server disk space usage, this could take a few seconds...\x1b[0m\n',
    );
    terminal.write('\x1b[1m\x1b[33mcontainer@pterodactyl~ \x1b[0mjava -version\n');
    terminal.flushNow();
    const rows = container.querySelectorAll('.console-row-enter');
    expect(rows[0].textContent).toContain(
      '[Pterodactyl Daemon]: Checking server disk space usage, this could take a few seconds...',
    );
    expect(rows[1].textContent).toContain('container@pterodactyl~ java -version');
    expect(container.textContent).toContain('pterodactyl');
    expect(rows[0].innerHTML).toContain('color-mix(in srgb, var(--color-brand) 80%, white)');
    expect(rows[1].innerHTML).toContain('color-mix(in srgb, var(--color-brand) 80%, white)');
  });

  it('brands partial streamed prefixes without changing raw cursor handling or ordinary yellow output', () => {
    terminal.write('\x1b[33mcontainer@ptero');
    terminal.write('dactyl~ ');
    terminal.flushNow();
    expect(container.textContent).toBe('container@pterodactyl~ ');
    terminal.write('\r\x1b[2K\x1b[33mA yellow game warning about Pterodactyl\x1b[0m\n');
    terminal.flushNow();
    expect(container.textContent).toContain('A yellow game warning about Pterodactyl');
    expect(container.textContent).not.toContain('container@');
    expect(container.innerHTML).toContain('color: #f1fa8c');
    expect(container.innerHTML).not.toContain('color-mix');
  });

  it('preserves message colors, escapes HTML, and handles already branded daemon prefixes', () => {
    terminal.write('\x1b[33m[Nexus-Schokr Daemon]:\x1b[0m \x1b[31m<error>\x1b[0m\n');
    terminal.flushNow();
    expect(container.textContent).toContain('[Pterodactyl Daemon]: <error>');
    expect(container.querySelector('error')).toBeNull();
    expect(container.innerHTML).toContain('color: #ff5555');
    expect(container.innerHTML).toContain('color-mix');
  });

  it('animates an echoed command from the input', () => {
    terminal.addEcho('tps');
    terminal.write('tps\n');
    terminal.flushNow();
    expect(container.querySelector('.console-row-from-input')).toBeTruthy();
    expect(container.querySelector('.console-row-enter')).toBeNull();
  });

  it('caps the number of visible rows', () => {
    terminal = new ConsoleTerminal(container, { maxLines: 3 });
    for (let i = 0; i < 10; i++) terminal.write(`line${i}\n`);
    terminal.flushNow();
    expect(container.childElementCount).toBeLessThanOrEqual(3);
    expect(container.textContent).not.toContain('line0');
  });
});

describe('stripAnsi', () => {
  it('removes escape sequences', () => {
    expect(stripAnsi('\x1b[31mred\x1b[0m')).toBe('red');
  });
});
