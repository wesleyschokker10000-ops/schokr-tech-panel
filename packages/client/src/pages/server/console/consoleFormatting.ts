// Raw ESC (0x1b) is intentional in the pattern: console output arrives with ANSI sequences.
// oxlint-disable-next-line no-control-regex
const ANSI_SEQUENCE_PATTERN = /\x1b\[[0-9;]*[A-Za-z]/g;

/** Removes ANSI escape sequences (colors, cursor moves) from a console line. */
export function stripAnsi(text: string): string {
  return text.replace(ANSI_SEQUENCE_PATTERN, '');
}
