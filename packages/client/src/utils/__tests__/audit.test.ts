import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { formatTimestamp, formatActionLabel, summarizeMetadata } from '../audit';

const NOW = new Date('2026-06-10T12:00:00.000Z');

const secondsAgo = (s: number) => new Date(NOW.getTime() - s * 1000);
const minutesAgo = (m: number) => secondsAgo(m * 60);
const hoursAgo = (h: number) => minutesAgo(h * 60);
const daysAgo = (d: number) => hoursAgo(d * 24);

describe('formatTimestamp', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('returns "just now" for timestamps under 45 seconds old', () => {
    expect(formatTimestamp(secondsAgo(0))).toBe('just now');
    expect(formatTimestamp(secondsAgo(44))).toBe('just now');
  });

  it('returns "1 min ago" between 45 and 89 seconds', () => {
    expect(formatTimestamp(secondsAgo(45))).toBe('1 min ago');
    expect(formatTimestamp(secondsAgo(89))).toBe('1 min ago');
  });

  it('returns minute granularity below one hour', () => {
    expect(formatTimestamp(secondsAgo(90))).toBe('1 min ago');
    expect(formatTimestamp(minutesAgo(2))).toBe('2 mins ago');
    expect(formatTimestamp(minutesAgo(59))).toBe('59 mins ago');
  });

  it('returns hour granularity below one day', () => {
    expect(formatTimestamp(minutesAgo(60))).toBe('1 hour ago');
    expect(formatTimestamp(hoursAgo(2))).toBe('2 hours ago');
    expect(formatTimestamp(hoursAgo(23))).toBe('23 hours ago');
  });

  it('returns day granularity below one week', () => {
    expect(formatTimestamp(hoursAgo(24))).toBe('1 day ago');
    expect(formatTimestamp(daysAgo(2))).toBe('2 days ago');
    expect(formatTimestamp(daysAgo(6))).toBe('6 days ago');
  });

  it('falls back to toLocaleString for timestamps a week or more old', () => {
    const old = daysAgo(7);
    expect(formatTimestamp(old)).toBe(old.toLocaleString());
    const ancient = daysAgo(400);
    expect(formatTimestamp(ancient)).toBe(ancient.toLocaleString());
  });

  it('accepts ISO strings as well as Date objects', () => {
    expect(formatTimestamp(secondsAgo(10).toISOString())).toBe('just now');
    expect(formatTimestamp(minutesAgo(5).toISOString())).toBe('5 mins ago');
  });

  it('returns the original string when it cannot be parsed', () => {
    expect(formatTimestamp('not-a-date')).toBe('not-a-date');
  });

  it('stringifies an invalid Date object', () => {
    expect(formatTimestamp(new Date(Number.NaN))).toBe('Invalid Date');
  });

  it('treats future timestamps as "just now"', () => {
    expect(formatTimestamp(secondsAgo(-3600))).toBe('just now');
  });
});

describe('formatActionLabel', () => {
  it('maps known actions to friendly labels', () => {
    expect(formatActionLabel('auth:success')).toBe('Signed in');
    expect(formatActionLabel('auth:fail')).toBe('Sign-in failed');
    expect(formatActionLabel('auth:logout')).toBe('Signed out');
    expect(formatActionLabel('auth:register')).toBe('Account created');
    expect(formatActionLabel('account:update')).toBe('Account updated');
    expect(formatActionLabel('session:revoke')).toBe('Session revoked');
    expect(formatActionLabel('session:issue')).toBe('Session issued');
  });

  it('replaces the colon with a separator for unknown actions', () => {
    expect(formatActionLabel('server:create')).toBe('Server · Create');
  });

  it('formats every segment of a nested action', () => {
    expect(formatActionLabel('a:b:c')).toBe('A · B · C');
  });

  it('capitalizes actions without a colon', () => {
    expect(formatActionLabel('login')).toBe('Login');
  });

  it('returns an empty string unchanged', () => {
    expect(formatActionLabel('')).toBe('');
  });
});

describe('summarizeMetadata', () => {
  it('returns null for undefined or null metadata', () => {
    expect(summarizeMetadata()).toBeNull();
    expect(summarizeMetadata(undefined)).toBeNull();
    expect(summarizeMetadata(null)).toBeNull();
  });

  it('returns null for an empty object', () => {
    expect(summarizeMetadata({})).toBeNull();
  });

  it('formats a single string entry', () => {
    expect(summarizeMetadata({ ip: '1.2.3.4' })).toBe('ip: 1.2.3.4');
  });

  it('joins multiple entries with a middle dot separator', () => {
    expect(summarizeMetadata({ ip: '1.2.3.4', agent: 'firefox' })).toBe('ip: 1.2.3.4 · agent: firefox');
  });

  it('stringifies primitive values', () => {
    expect(summarizeMetadata({ count: 3, ok: true })).toBe('count: 3 · ok: true');
  });

  it('JSON-stringifies object values', () => {
    expect(summarizeMetadata({ meta: { a: 1 } })).toBe('meta: {"a":1}');
  });

  it('JSON-stringifies array values', () => {
    expect(summarizeMetadata({ tags: ['a', 'b'] })).toBe('tags: ["a","b"]');
  });

  it('renders null values as "null" (typeof null is object)', () => {
    expect(summarizeMetadata({ gone: null })).toBe('gone: null');
  });

  it('renders undefined values as "undefined"', () => {
    expect(summarizeMetadata({ missing: undefined })).toBe('missing: undefined');
  });
});
