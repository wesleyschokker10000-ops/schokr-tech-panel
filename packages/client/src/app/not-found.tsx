import { useBonusRitual } from '@/components/halloween/useBonusRitual';
import { HiddenPumpkin } from '@/components/halloween/HiddenPumpkin';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/Button';
import { ArrowLeftIcon } from '@heroicons/react/24/outline';

const four = [
  '##    ##',
  '##    ##',
  '##    ##',
  '##    ##',
  '########',
  '      ##',
  '      ##',
  '      ##',
  '      ##',
];
const zero = [
  ' ###### ',
  '##    ##',
  '##    ##',
  '##    ##',
  '##    ##',
  '##    ##',
  '##    ##',
  '##    ##',
  ' ###### ',
];
const letters = Array.from('Ok, one moment'.replace(/[^a-z]/gi, ''));
const mask = four
  .map((row, index) =>
    [row, zero[index], row]
      .join('   ')
      .split('')
      .map((character) => character.repeat(2))
      .join(''),
  )
  .join('\n');

function scramble(previous?: string) {
  // Shuffle the complete phrase's letter bag, including its repeated letters.
  const bag = [...letters];
  for (let index = bag.length - 1; index > 0; index--) {
    const target = Math.floor(Math.random() * (index + 1));
    [bag[index], bag[target]] = [bag[target], bag[index]];
  }
  let next = 0;
  return Array.from(mask, (character, index) => {
    if (character !== '#') return character;
    if (previous && Math.random() > 0.24) return previous[index];
    return bag[next++ % bag.length];
  }).join('');
}

export default function NotFound() {
  const ritual = useBonusRitual('bonus-lost');
  const navigate = useNavigate();
  const [ascii, setAscii] = useState(() => scramble());

  useEffect(() => {
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    let timer: ReturnType<typeof setInterval> | undefined;
    const syncAnimation = () => {
      clearInterval(timer);
      if (!motion.matches && !document.hidden) {
        timer = setInterval(() => setAscii((previous) => scramble(previous)), 160);
      }
    };
    syncAnimation();
    motion.addEventListener('change', syncAnimation);
    document.addEventListener('visibilitychange', syncAnimation);
    return () => {
      clearInterval(timer);
      motion.removeEventListener('change', syncAnimation);
      document.removeEventListener('visibilitychange', syncAnimation);
    };
  }, []);
  return (
    <div className="flex flex-1 items-center justify-center px-5 py-16 sm:py-24">
      <section aria-labelledby="not-found-title" className="w-full max-w-2xl text-center">
        <div className="relative mx-auto w-fit max-w-full">
          <button
            type="button"
            aria-label="404 artwork"
            onClick={() => ritual('knock')}
            className="block text-neutral-500 focus-visible:outline-2 focus-visible:outline-brand"
          >
            <pre
              aria-hidden="true"
              data-no-i18n
              translate="no"
              className="m-0 font-mono text-[clamp(7px,2.2vw,14px)] leading-[1.6] tracking-normal"
            >
              {ascii}
            </pre>
          </button>
          <div className="absolute -bottom-5 right-0">
            <HiddenPumpkin id="ember" />
            <HiddenPumpkin id="bonus-lost" />
          </div>
        </div>
        <h1
          id="not-found-title"
          className="mt-14 text-2xl font-semibold tracking-tight text-neutral-900 dark:text-neutral-100"
        >
          Page not found
        </h1>
        <p className="mx-auto mt-2 max-w-sm text-sm leading-relaxed text-neutral-500 dark:text-neutral-400">
          We couldn’t find this page. Check the address, or head back home.
        </p>
        <div className="mt-6 flex flex-wrap items-center justify-center gap-2">
          <Button type="button" leftIcon={<ArrowLeftIcon className="h-4 w-4" />} onClick={() => void navigate('/')}>
            Back home
          </Button>
          <Button
            type="button"
            variant="ghost"
            onClick={() => {
              if (window.history.state?.idx > 0) void navigate(-1);
              else void navigate('/');
            }}
          >
            Go back
          </Button>
        </div>
      </section>
    </div>
  );
}
