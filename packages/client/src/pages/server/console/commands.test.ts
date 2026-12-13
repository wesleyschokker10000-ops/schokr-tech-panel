import { describe, expect, it } from 'vitest';
import { normalizeConsoleCommand } from './commands';
describe('console case handling', () => {
  it('accepts Caps Lock on Minecraft verbs while preserving case-sensitive arguments', () => {
    expect(normalizeConsoleCommand(' TPS ', true)).toBe('tps');
    expect(normalizeConsoleCommand('SAY Hello Steve', true)).toBe('say Hello Steve');
    expect(normalizeConsoleCommand('/MINECRAFT:TP PlayerA PlayerB', true)).toBe('/minecraft:tp PlayerA PlayerB');
  });
  it('preserves commands for case-sensitive software', () => {
    expect(normalizeConsoleCommand('  MyScript --Key TOKEN  ', false)).toBe('MyScript --Key TOKEN');
  });
});
