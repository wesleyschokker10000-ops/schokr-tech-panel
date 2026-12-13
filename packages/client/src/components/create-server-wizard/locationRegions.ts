import flags from './countryFlags.json';

export const locationRegionOrder = ['North America', 'Europe', 'Asia Pacific', 'Other locations'] as const;
type LocationRegion = (typeof locationRegionOrder)[number];

const northAmerica = new Set('ca us mx gl bm pm'.split(' '));

// ISO country codes keep placement independent of translated location names.
const europe = new Set(
  'al ad at by be ba bg hr cy cz dk ee fi fr de gr hu is ie it xk lv li lt lu mt md mc me nl mk no pl pt ro ru sm rs sk si es se ch tr ua gb va'.split(
    ' ',
  ),
);
const asiaPacific = new Set(
  'af au bd bt bn kh cn hk in id jp kz kg la mo my mv mn mm np nz kp pk pg ph sg kr lk tw tj th tl tm uz vn'.split(' '),
);

export function locationRegion(slug: string): LocationRegion {
  const country = slug.split('-')[0].toLowerCase();
  const code = country === 'uk' ? 'gb' : country;
  if (northAmerica.has(code)) return 'North America';
  return europe.has(code) ? 'Europe' : asiaPacific.has(code) ? 'Asia Pacific' : 'Other locations';
}

// The local Nucleo collection covers future locations by their country prefix.
export function locationFlag(slug: string): string | undefined {
  const country = slug.split('-')[0].toLowerCase();
  const code = country === 'uk' ? 'gb' : country;
  return Object.hasOwn(flags, code) ? `/flags/nucleo/${code}.svg` : undefined;
}
