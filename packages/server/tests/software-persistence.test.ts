import { expect, test } from 'bun:test';
import { javaImage } from '../lib/software/detection';
test('selects older Java versions for the current ptero-eggs image namespace', () => {
  expect(javaImage('ghcr.io/ptero-eggs/yolks:java_25', '1.20.1', 'forge')).toBe('ghcr.io/ptero-eggs/yolks:java_17');
  expect(javaImage('ghcr.io/ptero-eggs/yolks:java_25', '1.21.11', 'fabric')).toBe('ghcr.io/ptero-eggs/yolks:java_21');
});
