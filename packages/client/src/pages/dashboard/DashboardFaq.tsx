import { useBonusRitual } from '@/components/halloween/useBonusRitual';
import { HiddenPumpkin } from '@/components/halloween/HiddenPumpkin';
import { ChevronDownIcon } from '@heroicons/react/24/outline';

const faqs = [
  {
    question: 'How do I create a server?',
    answer:
      'Choose Create server, then pick a game, location, and how much memory, disk, and CPU to give it. The server shows up in this list while it installs.',
  },
  {
    question: 'How do I start or stop a server?',
    answer:
      'Use the menu on a server row for start, restart, and stop. You can also open the server and use the controls on the console.',
  },
  {
    question: 'What are credits?',
    answer:
      'Credits are your team balance. Spend them in the store, send them to another team, or use them for extras such as snapshot slots. Buy credits from Billing, or earn them from rewards.',
  },
  {
    question: 'What is the difference between backups and snapshots?',
    answer:
      'Backups stay with the server. Snapshots are separate copies you can download or restore, and each server has a limited number of snapshot slots.',
  },
  {
    question: 'How do I add someone to my team?',
    answer: 'Open Team and invite them by email. Roles control what they can view and change on your servers.',
  },
  {
    question: 'Why has a credit purchase not appeared?',
    answer:
      'After you pay, confirmation can take up to five minutes. A pending purchase stays marked on Billing until it completes.',
  },
];

export function DashboardFaq() {
  const ritual = useBonusRitual('bonus-oracle');
  return (
    <section className="space-y-3">
      <h2 className="text-xl font-semibold text-neutral-900 dark:text-neutral-100">
        Getting started with Server Hosting
      </h2>
      <div className="relative isolate rounded-md shadow-xs bg-neutral-100 dark:bg-neutral-800/40">
        <div className="overflow-hidden">
          {faqs.map((item, index) => (
            <details
              key={item.question}
              className="group border-b border-neutral-200 last:border-b-0 dark:border-neutral-800"
            >
              <summary
                onClick={(event) => {
                  if (!(event.currentTarget.parentElement as HTMLDetailsElement).open) ritual(String(index));
                }}
                className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 text-sm font-medium text-neutral-900 marker:content-none dark:bg-transparent dark:text-neutral-100 [&::-webkit-details-marker]:hidden"
              >
                <span>{item.question}</span>
                <ChevronDownIcon className="h-4 w-4 shrink-0 text-neutral-500 transition-transform duration-200 group-open:rotate-180 dark:text-neutral-400" />
              </summary>
              <div className="bg-white px-4 py-3 text-sm text-neutral-600 dark:bg-neutral-900/50 dark:text-neutral-400">
                {item.answer}
                {index === faqs.length - 1 && <HiddenPumpkin id="hollow" className="ml-auto mt-2 flex" />}
              </div>
            </details>
          ))}
        </div>
      </div>
      <HiddenPumpkin id="bonus-oracle" className="ml-auto mt-2 flex" />
    </section>
  );
}
