import { describe, expect, it } from 'vitest';

import { resolvePathSection } from '@/hooks/usePathSection';

type TeamTab = 'members' | 'roles' | 'settings' | 'logs';

const teamMap: Record<TeamTab, null> = {
  members: null,
  roles: null,
  settings: null,
  logs: null,
};

describe('resolvePathSection', () => {
  describe('matching', () => {
    it('resolves the section whose key is the final path segment', () => {
      expect(resolvePathSection('/team/roles', teamMap, 'members')).toBe('roles');
    });

    it('resolves when the pathname is exactly /<key>', () => {
      expect(resolvePathSection('/settings', teamMap, 'members')).toBe('settings');
    });

    it('resolves deeply nested pathnames by suffix', () => {
      expect(resolvePathSection('/org/42/team/logs', teamMap, 'members')).toBe('logs');
    });

    it('resolves each key in the map', () => {
      for (const key of Object.keys(teamMap) as TeamTab[]) {
        expect(resolvePathSection(`/team/${key}`, teamMap, 'members')).toBe(key);
      }
    });
  });

  describe('fallback', () => {
    it('falls back when no key matches', () => {
      expect(resolvePathSection('/team/unknown', teamMap, 'members')).toBe('members');
    });

    it('falls back for the bare root pathname', () => {
      expect(resolvePathSection('/', teamMap, 'members')).toBe('members');
    });

    it('falls back for an empty pathname', () => {
      expect(resolvePathSection('', teamMap, 'members')).toBe('members');
    });

    it('falls back when the pathname matches a key without a leading slash boundary', () => {
      // '/myroles' ends with 'roles' but not '/roles'
      expect(resolvePathSection('/myroles', teamMap, 'members')).toBe('members');
    });

    it('falls back when only a partial segment overlaps a key', () => {
      // '/blogs' ends with 'logs' but not '/logs'
      expect(resolvePathSection('/blogs', teamMap, 'members')).toBe('members');
    });

    it('is case-sensitive and falls back on mismatched casing', () => {
      expect(resolvePathSection('/team/Roles', teamMap, 'members')).toBe('members');
    });

    it('respects whichever fallback is supplied', () => {
      expect(resolvePathSection('/nope', teamMap, 'logs')).toBe('logs');
    });
  });

  describe('documented edge behavior', () => {
    it('does not match when the pathname has a trailing slash (falls back)', () => {
      // pathname.endsWith('/roles') is false for '/team/roles/'; the
      // current implementation intentionally requires the key to be the
      // exact suffix, so a trailing slash resolves to the fallback.
      expect(resolvePathSection('/team/roles/', teamMap, 'members')).toBe('members');
    });

    it('returns the first matching key in insertion order when several keys suffix-match', () => {
      const overlapping = { 'a/b': 1, b: 2 } as const;
      // '/x/a/b' ends with both '/a/b' and '/b'; 'a/b' is declared first.
      expect(resolvePathSection('/x/a/b', overlapping, 'b')).toBe('a/b');
    });

    it('matches multi-segment keys as suffixes', () => {
      const map = { 'wallet/history': 'history', overview: 'overview' } as const;
      expect(resolvePathSection('/app/wallet/history', map, 'overview')).toBe('wallet/history');
    });
  });

  describe('typing', () => {
    it('returns a key of the supplied map usable for lookup (mirrors hook meta access)', () => {
      const map = {
        overview: { title: 'Overview' },
        history: { title: 'History' },
      };
      const section = resolvePathSection('/wallet/history', map, 'overview');
      const meta: { title: string } = map[section];
      expect(meta.title).toBe('History');
    });
  });
});
