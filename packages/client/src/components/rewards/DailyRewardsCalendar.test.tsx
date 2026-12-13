// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it } from 'vitest';
import { DailyRewardsCalendar } from './DailyRewardsCalendar';
import { setLanguage } from '@/i18n';

afterEach(() => {
  setLanguage('en');
  document.body.innerHTML = '';
  localStorage.clear();
});
it('updates calendar months and weekday names when the selected language changes', async () => {
  setLanguage('en');
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  const now = new Date();
  try {
    await act(async () => {
      root.render(
        <DailyRewardsCalendar
          daily={{
            canClaim: true,
            currentStreak: 0,
            nextStreak: 1,
            baseRewardCents: 50,
            streakBonusCents: 0,
            totalRewardCents: 50,
          }}
          claiming={false}
          onClaim={() => {}}
          isOwner
        />,
      );
    });
    expect(container.textContent).toContain(now.toLocaleDateString('en', { month: 'long', year: 'numeric' }));
    await act(async () => {
      setLanguage('de');
    });
    expect(container.textContent).toContain(now.toLocaleDateString('de', { month: 'long', year: 'numeric' }));
    expect(container.textContent).toContain(new Date(2020, 0, 6).toLocaleDateString('de', { weekday: 'short' }));
  } finally {
    await act(async () => {
      root.unmount();
    });
  }
});
