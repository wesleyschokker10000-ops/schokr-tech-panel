import { useLocation } from 'react-router-dom';

export function resolvePathSection<M extends Record<string, unknown>>(
  pathname: string,
  map: M,
  fallback: keyof M,
): keyof M {
  return (Object.keys(map) as Array<keyof M & string>).find((key) => pathname.endsWith(`/${key}`)) ?? fallback;
}

export function usePathSection<M extends Record<string, unknown>>(map: M, fallback: keyof M) {
  const { pathname } = useLocation();
  const section = resolvePathSection(pathname, map, fallback);
  return { section, meta: map[section] };
}
