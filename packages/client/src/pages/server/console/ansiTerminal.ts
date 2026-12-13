// A small, fast ANSI/VT terminal renderer for the server console.
//
// It consumes the raw output stream (not pre-split lines) so that live
// progress sequences (carriage returns, cursor moves, erase-in-line) update a
// single in-place line instead of stacking repeated rows. It understands the
// SGR attribute set used by most console applications, including 256-color and
// truecolor, background colors, and the common cursor/erase control sequences.

type Cell = { ch: string; st: TerminalAttrs };

export type TerminalAttrs = {
  fg?: string;
  bg?: string;
  bold: boolean;
  dim: boolean;
  italic: boolean;
  underline: boolean;
  blink: boolean;
  inverse: boolean;
  hidden: boolean;
  strike: boolean;
};

const emptyAttrs = (): TerminalAttrs => ({
  bold: false,
  dim: false,
  italic: false,
  underline: false,
  blink: false,
  inverse: false,
  hidden: false,
  strike: false,
});

const BASIC_FG = ['#1f1f1f', '#ff5555', '#50fa7b', '#f1fa8c', '#bd93f9', '#ff79c6', '#8be9fd', '#f8f8f2'];
const BRIGHT_FG = ['#75715e', '#ff6e6e', '#69ff94', '#ffffa5', '#d6acff', '#ff92df', '#a4ffff', '#ffffff'];
const BASIC_BG = ['#000000', '#5f0000', '#005f00', '#5f5f00', '#00005f', '#5f005f', '#005f5f', '#7a7a7a'];
const BRIGHT_BG = ['#808080', '#ff8080', '#80ff80', '#ffff80', '#8080ff', '#ff80ff', '#80ffff', '#ffffff'];

function color256(n: number): string {
  if (n < 16) return n < 8 ? BASIC_FG[n] : BRIGHT_FG[n - 8];
  if (n < 232) {
    const i = n - 16;
    const r = Math.floor(i / 36);
    const g = Math.floor((i % 36) / 6);
    const b = i % 6;
    const v = (x: number) => (x === 0 ? 0 : 55 + x * 40);
    return `rgb(${v(r)},${v(g)},${v(b)})`;
  }
  const g = 8 + (n - 232) * 10;
  return `rgb(${g},${g},${g})`;
}

const FONT = '"IBM Plex Mono", "SF Mono", Monaco, "Cascadia Code", "Roboto Mono", Consolas, "Courier New", monospace';

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function styleCss(attrs: TerminalAttrs): string {
  const styles: string[] = [];
  if (attrs.fg) styles.push(`color: ${attrs.fg}`);
  if (attrs.bg) styles.push(`background: ${attrs.bg}`);
  if (attrs.bold) styles.push('font-weight: 700');
  if (attrs.dim) styles.push('opacity: 0.62');
  if (attrs.italic) styles.push('font-style: italic');
  const decorations: string[] = [];
  if (attrs.underline) decorations.push('underline');
  if (attrs.strike) decorations.push('line-through');
  if (decorations.length > 0) styles.push(`text-decoration: ${decorations.join(' ')}`);
  if (attrs.hidden) styles.push('color: transparent');
  return styles.join('; ');
}

function effective(attrs: TerminalAttrs): TerminalAttrs {
  if (!attrs.inverse) return attrs;
  const inverse: TerminalAttrs = { ...attrs, fg: attrs.bg, bg: attrs.fg };
  return inverse;
}

// Derive the softer console accent from the same orange as primary buttons.
const CONSOLE_BRAND_COLOR = 'color-mix(in srgb, var(--color-brand) 80%, white)';
const DAEMON_BRANDING_PREFIX = /^(\s*)(\[(?:Pterodactyl|Nexus-Schokr) Daemon\]:?|container@(?:pterodactyl|altare)~)/i;

/** Brand display cells only: raw cursor positions and game output stay intact. */
function brandDaemonPrefix(cells: Cell[]): Cell[] {
  const prefix = cells
    .slice(0, 80)
    .map((cell) => cell.ch)
    .join('');
  const match = prefix.match(DAEMON_BRANDING_PREFIX);
  if (!match) return cells;
  const leading = match[1].length;
  const original = match[2];
  const replacement = original.toLowerCase().startsWith('container@')
    ? 'container@pterodactyl~'
    : `[Pterodactyl Daemon]${original.endsWith(':') ? ':' : ''}`;
  const styles = new Map<TerminalAttrs, TerminalAttrs>();
  const branded = Array.from(replacement, (ch, index): Cell => {
    const source = cells[leading + Math.min(index, original.length - 1)].st;
    let style = styles.get(source);
    if (!style) {
      style = { ...source, fg: CONSOLE_BRAND_COLOR };
      styles.set(source, style);
    }
    return { ch, st: style };
  });
  return [...cells.slice(0, leading), ...branded, ...cells.slice(match[0].length)];
}

function renderCells(cells: Cell[]): string {
  let html = '';
  let current: TerminalAttrs | null = null;
  for (const cell of brandDaemonPrefix(cells)) {
    const eff = effective(cell.st);
    if (eff !== current) {
      if (current !== null) html += '</span>';
      html += `<span style="${styleCss(eff)}">`;
      current = eff;
    }
    html += escapeHtml(cell.ch);
  }
  if (current !== null) html += '</span>';
  return html;
}

const TS_LEVEL_PREFIX = /^(\d{2}:\d{2}:\d{2})\s+[^\]]+]\s*:\s*/;
const ALTARE_BRACKET_PREFIX = /^\[(?:Nexus-Schokr|Praktijk-Hub ICT)]:\s*/;
const CLIENT_BRACKET_PREFIX = /^\[client]\s*/i;

function toHms(d: Date): string {
  const pad = (n: number) => n.toString().padStart(2, '0');
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

function badge(text: string, background: string, color: string, weight = '700'): HTMLSpanElement {
  const el = document.createElement('span');
  el.textContent = text;
  el.style.background = background;
  el.style.color = color;
  el.style.borderRadius = '100px';
  el.style.padding = '0px 6px';
  el.style.lineHeight = '18px';
  el.style.fontWeight = weight;
  el.style.fontSize = '11px';
  el.style.display = 'inline-flex';
  el.style.fontFamily = FONT;
  el.style.alignItems = 'center';
  return el;
}

export class ConsoleTerminal {
  private container: HTMLDivElement;
  private maxLines: number;
  private line: Cell[] = [];
  private col = 0;
  private attrs: TerminalAttrs = emptyAttrs();
  private savedCol = 0;
  private savedAttrs: TerminalAttrs = emptyAttrs();
  private lineEl: HTMLDivElement | null = null;
  private attrCache = new Map<string, TerminalAttrs>();
  private echoTexts: { text: string; at: number }[] = [];
  private dirty = false;
  private raf: number | null = null;
  private disposed = false;

  constructor(container: HTMLDivElement, options?: { maxLines?: number }) {
    this.container = container;
    this.maxLines = options?.maxLines ?? 2000;
  }

  dispose(): void {
    this.disposed = true;
    if (this.raf !== null) cancelAnimationFrame(this.raf);
    this.raf = null;
    this.container.innerHTML = '';
    this.line = [];
    this.lineEl = null;
    this.col = 0;
    this.attrs = emptyAttrs();
  }

  clear(): void {
    this.container.innerHTML = '';
    this.line = [];
    this.lineEl = null;
    this.col = 0;
    this.attrs = emptyAttrs();
  }

  write(text: string): void {
    if (this.disposed || !text) return;
    const s = String(text);
    let i = 0;
    while (i < s.length) {
      if (s.charCodeAt(i) === 0x1b) {
        i = this.parseEscape(s, i);
        continue;
      }
      this.handleChar(s[i]);
      i++;
    }
    this.schedule();
  }

  private handleChar(ch: string): void {
    switch (ch) {
      case '\r':
        this.col = 0;
        return;
      case '\n':
        this.finalizeLine();
        return;
      case '\b':
        if (this.col > 0) {
          this.line.splice(this.col - 1, 1);
          this.col--;
        }
        return;
      case '\t': {
        const target = (Math.floor(this.col / 8) + 1) * 8;
        while (this.col < target) this.writeChar(' ');
        return;
      }
      default:
        if (ch.charCodeAt(0) < 0x20 || ch.charCodeAt(0) === 0x7f) return;
        this.writeChar(ch);
    }
  }

  private snapshotAttrs(): TerminalAttrs {
    const a = this.attrs;
    const key = `${a.fg ?? ''}|${a.bg ?? ''}|${a.bold}|${a.dim}|${a.italic}|${a.underline}|${a.blink}|${a.inverse}|${a.hidden}|${a.strike}`;
    let cached = this.attrCache.get(key);
    if (!cached) {
      cached = { ...a };
      this.attrCache.set(key, cached);
    }
    return cached;
  }

  private writeChar(ch: string): void {
    const attrs = this.snapshotAttrs();
    if (this.col < this.line.length) {
      this.line[this.col] = { ch, st: attrs };
      this.col++;
    } else {
      this.line.push({ ch, st: attrs });
      this.col++;
    }
  }

  private parseEscape(s: string, i: number): number {
    const next = s[i + 1];
    if (next === '[') return this.parseCsi(s, i + 1);
    if (next === ']') {
      // OSC: skip until BEL or ST (ESC \)
      let j = i + 2;
      while (j < s.length) {
        if (s.charCodeAt(j) === 0x07) return j + 1;
        if (s[j] === '\x1b' && s[j + 1] === '\\') return j + 2;
        j++;
      }
      return s.length;
    }
    if (next === '7') {
      this.savedCol = this.col;
      this.savedAttrs = { ...this.attrs };
      return i + 2;
    }
    if (next === '8') {
      this.col = Math.min(this.line.length, this.savedCol);
      this.attrs = { ...this.savedAttrs };
      return i + 2;
    }
    if (next === 'c') {
      this.clear();
      return i + 2;
    }
    if (next === '(' || next === ')') return i + 3;
    return i + 2;
  }

  private parseCsi(s: string, start: number): number {
    let i = start + 1;
    let numStr = '';
    const params: number[] = [];
    let final = '';
    while (i < s.length) {
      const code = s.charCodeAt(i);
      if (code >= 0x30 && code <= 0x3f) {
        if (code === 0x3b) {
          params.push(numStr === '' ? 0 : Number.parseInt(numStr, 10));
          numStr = '';
        } else if (code >= 0x30 && code <= 0x39) {
          numStr += s[i];
        }
      } else if (code >= 0x40 && code <= 0x7e) {
        final = s[i];
        i++;
        break;
      } else {
        break;
      }
      i++;
    }
    if (numStr !== '') params.push(Number.parseInt(numStr, 10));
    this.applyCsi(final, params);
    return i;
  }

  private applyCsi(final: string, params: number[]): void {
    switch (final) {
      case 'm':
        this.applySgr(params);
        break;
      case 'C':
        this.col = Math.min(this.line.length, this.col + (params[0] || 1));
        break;
      case 'D':
        this.col = Math.max(0, this.col - (params[0] || 1));
        break;
      case 'G':
      case 'd':
        this.col = Math.min(this.line.length, Math.max(0, (params[0] || 1) - 1));
        break;
      case 'K':
        this.eraseLine(params[0] || 0);
        break;
      case 'J':
        if ((params[0] || 0) === 2) this.clear();
        break;
      case 's':
        this.savedCol = this.col;
        this.savedAttrs = { ...this.attrs };
        break;
      case 'u':
        this.col = Math.min(this.line.length, this.savedCol);
        this.attrs = { ...this.savedAttrs };
        break;
      default:
        break;
    }
  }

  private eraseLine(mode: number): void {
    if (mode === 2) {
      this.line = [];
      this.col = 0;
    } else if (mode === 1) {
      this.line.splice(0, this.col);
      this.col = 0;
    } else {
      this.line.length = this.col;
    }
  }

  private applySgr(params: number[]): void {
    for (let i = 0; i < params.length; i++) {
      const p = params[i];
      switch (p) {
        case 0:
          this.attrs = emptyAttrs();
          break;
        case 1:
          this.attrs.bold = true;
          break;
        case 2:
          this.attrs.dim = true;
          break;
        case 3:
          this.attrs.italic = true;
          break;
        case 4:
          this.attrs.underline = true;
          break;
        case 5:
          this.attrs.blink = true;
          break;
        case 7:
          this.attrs.inverse = true;
          break;
        case 8:
          this.attrs.hidden = true;
          break;
        case 9:
          this.attrs.strike = true;
          break;
        case 21:
          this.attrs.underline = true;
          break;
        case 22:
          this.attrs.bold = false;
          this.attrs.dim = false;
          break;
        case 23:
          this.attrs.italic = false;
          break;
        case 24:
          this.attrs.underline = false;
          break;
        case 25:
          this.attrs.blink = false;
          break;
        case 27:
          this.attrs.inverse = false;
          break;
        case 28:
          this.attrs.hidden = false;
          break;
        case 29:
          this.attrs.strike = false;
          break;
        case 39:
          this.attrs.fg = undefined;
          break;
        case 49:
          this.attrs.bg = undefined;
          break;
        case 38:
        case 48: {
          const isBg = p === 48;
          const next = params[i + 1];
          if (next === 5) {
            const n = params[i + 2];
            const c = isBg ? color256(n) : color256(n);
            if (isBg) this.attrs.bg = c;
            else this.attrs.fg = c;
            i += 2;
          } else if (next === 2) {
            const r = params[i + 2];
            const g = params[i + 3];
            const b = params[i + 4];
            const c = `rgb(${r},${g},${b})`;
            if (isBg) this.attrs.bg = c;
            else this.attrs.fg = c;
            i += 4;
          }
          break;
        }
        default:
          if (p >= 30 && p <= 37) this.attrs.fg = BASIC_FG[p - 30];
          else if (p >= 90 && p <= 97) this.attrs.fg = BRIGHT_FG[p - 90];
          else if (p >= 40 && p <= 47) this.attrs.bg = BASIC_BG[p - 40];
          else if (p >= 100 && p <= 107) this.attrs.bg = BRIGHT_BG[p - 100];
      }
    }
  }

  private plainText(cells: Cell[]): string {
    let text = '';
    for (const cell of cells) text += cell.ch;
    return text;
  }

  addEcho(text: string): void {
    const now = Date.now();
    this.echoTexts = this.echoTexts.filter((entry) => now - entry.at < 10000);
    this.echoTexts.push({ text: String(text).trim().toLowerCase(), at: now });
    if (this.echoTexts.length > 20) this.echoTexts.shift();
  }

  private consumeEcho(plain: string): boolean {
    const p = plain.trim().toLowerCase();
    const idx = this.echoTexts.findIndex((entry) => entry.text === p);
    if (idx === -1) return false;
    this.echoTexts.splice(idx, 1);
    return true;
  }

  private stripPrefix(cells: Cell[], rx: RegExp): { cells: Cell[]; matched: boolean } {
    const plain = this.plainText(cells);
    const m = plain.match(rx);
    if (!m) return { cells, matched: false };
    const consumed = Math.min(m[0].length, cells.length);
    return { cells: cells.slice(consumed), matched: true };
  }

  private finalizeLine(): void {
    let content = this.line;
    const plain = this.plainText(content);
    const isEcho = this.consumeEcho(plain);
    let ts: string | null = null;
    let showNexus-Schokr = false;
    let showClient = false;

    const tsMatch = plain.match(TS_LEVEL_PREFIX);
    if (tsMatch) {
      ts = tsMatch[1];
      const stripped = this.stripPrefix(content, TS_LEVEL_PREFIX);
      content = stripped.cells;
    }
    const bracket = this.stripPrefix(content, ALTARE_BRACKET_PREFIX);
    if (bracket.matched) {
      showNexus-Schokr = true;
      content = bracket.cells;
    }
    const client = this.stripPrefix(content, CLIENT_BRACKET_PREFIX);
    if (client.matched) {
      showClient = true;
      content = client.cells;
    }

    const row = document.createElement('div');
    row.style.display = 'flex';
    row.style.alignItems = 'flex-start';
    row.style.gap = '6px';
    row.style.fontFamily = FONT;
    row.style.fontSize = '14px';
    row.style.marginBottom = '2px';
    row.style.whiteSpace = 'pre-wrap';

    if (content.length > 0 || ts || showNexus-Schokr || showClient) {
      const tsBadge = badge(ts ?? toHms(new Date()), '#262626', '#e5e7eb', '400');
      row.appendChild(tsBadge);
      if (showNexus-Schokr)
        row.appendChild(
          badge('Server', 'color-mix(in srgb, var(--color-brand) 14%, transparent)', CONSOLE_BRAND_COLOR),
        );
      if (showClient) row.appendChild(badge('client', '#404040', '#e5e7eb'));
      const contentEl = document.createElement('span');
      contentEl.innerHTML = renderCells(content);
      row.appendChild(contentEl);
      row.classList.add(isEcho ? 'console-row-from-input' : 'console-row-enter');
    }

    if (this.lineEl) this.container.insertBefore(row, this.lineEl);
    else this.container.appendChild(row);

    this.line = [];
    this.col = 0;
    if (this.lineEl) {
      this.lineEl.remove();
      this.lineEl = null;
    }
  }

  private ensureLineEl(): void {
    if (this.lineEl) return;
    const el = document.createElement('div');
    el.style.fontFamily = FONT;
    el.style.fontSize = '14px';
    el.style.marginBottom = '2px';
    el.style.whiteSpace = 'pre-wrap';
    this.container.appendChild(el);
    this.lineEl = el;
  }

  flushNow(): void {
    if (this.disposed) return;
    if (this.raf !== null) {
      cancelAnimationFrame(this.raf);
      this.raf = null;
    }
    this.flush();
  }

  private schedule(): void {
    if (this.disposed || this.dirty) return;
    this.dirty = true;
    this.raf = requestAnimationFrame(() => {
      this.raf = null;
      this.flush();
    });
  }

  private flush(): void {
    this.dirty = false;
    if (this.line.length > 0) {
      this.ensureLineEl();
      this.lineEl!.innerHTML = renderCells(this.line);
    } else if (this.lineEl) {
      this.lineEl.remove();
      this.lineEl = null;
    }
    this.container.scrollTop = this.container.scrollHeight;
    while (this.container.childElementCount > this.maxLines && this.container.firstElementChild) {
      this.container.removeChild(this.container.firstElementChild);
    }
  }
}
