const PLUS_INTRO_KEY = 'ph_plus_intro_seen';

export function plusIntroSeen(): boolean {
  try {
    return localStorage.getItem(PLUS_INTRO_KEY) === '1';
  } catch {
    return true;
  }
}

export function markPlusIntroSeen(): void {
  try {
    localStorage.setItem(PLUS_INTRO_KEY, '1');
  } catch {}
}

export function resetPlusIntro(): void {
  try {
    localStorage.removeItem(PLUS_INTRO_KEY);
  } catch {}
}
