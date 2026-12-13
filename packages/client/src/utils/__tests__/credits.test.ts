import { describe, expect, it } from 'vitest';
import { parseCreditAmount } from '../credits';

describe('exact displayed credit amounts', () => {
  it.each([
    ['1', 100],
    ['1.01', 101],
    ['1,01', 101],
    ['0.29', 29],
    [' 10.5 ', 1050],
    ['20000000', 2_000_000_000],
  ])('parses %s into exact integer cents', (value, cents) => {
    expect(parseCreditAmount(value)).toBe(cents);
  });
  it.each([
    '',
    '-1',
    'NaN',
    'Infinity',
    '1e3',
    '0.001',
    '1credit',
    '20.000.000',
    '20000000.01',
    '999999999999999999999',
  ])('rejects ambiguous amount %s', (value) => {
    expect(parseCreditAmount(value)).toBeNull();
  });
});
