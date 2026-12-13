/** Parse displayed credits exactly: no exponent notation, trailing junk, or fractional cents. */
export function parseCreditAmount(value: string): number | null {
  const text = value.trim();
  if (!/^\d+(?:[.,]\d{1,2})?$/.test(text)) return null;
  const [whole, fractional = ''] = text.split(/[.,]/);
  const cents = Number(whole) * 100 + Number(fractional.padEnd(2, '0'));
  return Number.isSafeInteger(cents) && cents <= 2_000_000_000 ? cents : null;
}
