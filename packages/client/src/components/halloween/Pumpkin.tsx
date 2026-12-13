import type { SVGProps } from 'react';
export function Pumpkin(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 32 32" fill="none" aria-hidden="true" {...props}>
      <path d="M16 8c-2-4 0-6 3-6l-1 6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      <path d="M16 8C6 3 1 11 3 21c1 7 7 9 13 7 6 2 12 0 13-7C31 11 26 3 16 8Z" fill="currentColor" />
      <path
        d="M12 8C7 13 7 24 12 28M20 8c5 5 5 16 0 20"
        stroke="var(--pumpkin-carving, #171717)"
        strokeOpacity=".24"
        strokeWidth="1.2"
      />
      <path
        d="m8 17 5-5 1 6Zm16 0-5-5-1 6ZM9 21l4 1 1-2 3 3 2-2 4-1c-1 6-11 7-14 1Z"
        fill="var(--pumpkin-carving, #171717)"
      />
    </svg>
  );
}
