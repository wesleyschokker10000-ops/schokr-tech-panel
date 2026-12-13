import { Button } from '@/components/ui/Button';
import { useEffect, useState } from 'react';
import Modal, { ModalFooter } from '@/components/ui/Modal';
import { LANGS, setLanguage, getLanguage, type Lang } from '@/i18n';

/** Open an explicit language picker while first visits follow browser preferences automatically. */
export function LanguageModal() {
  const [open, setOpen] = useState(false);
  const [sel, setSel] = useState<Lang>(getLanguage);
  useEffect(() => {
    const onOpen = () => {
      setSel(getLanguage());
      setOpen(true);
    };
    window.addEventListener('app:i18n-open', onOpen);
    return () => {
      window.removeEventListener('app:i18n-open', onOpen);
    };
  }, []);
  const pick = (code: Lang) => {
    setLanguage(code);
    setOpen(false);
  };
  return (
    <Modal
      open={open}
      onClose={() => {
        setLanguage(sel || 'en'); // closing accepts the current selection (won't re-prompt)
        setOpen(false);
      }}
      title="What language would you prefer?"
      subtitle="Select whichever one you are most comfortable with."
      className="max-w-lg"
      footer={
        <ModalFooter>
          <Button type="button" variant="ghost" data-dialog-cancel="true" onClick={() => setOpen(false)}>
            Cancel
          </Button>
        </ModalFooter>
      }
    >
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3" data-no-i18n>
        {LANGS.map((l) => (
          <button
            key={l.code}
            type="button"
            onClick={() => pick(l.code)}
            className={
              'flex flex-col items-start rounded-md border px-3.5 py-2.5 text-left transition ' +
              (l.code === sel
                ? 'border-neutral-900 bg-neutral-100 dark:border-white dark:bg-neutral-800'
                : 'border-neutral-200 hover:bg-neutral-100 dark:border-neutral-800 dark:hover:bg-neutral-800')
            }
          >
            <span className="text-sm font-medium text-neutral-900 dark:text-neutral-100">{l.native}</span>
            <span className="text-xs text-neutral-400">{l.english}</span>
          </button>
        ))}
      </div>
    </Modal>
  );
}
