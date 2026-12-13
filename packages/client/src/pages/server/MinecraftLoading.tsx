import { Skeleton, LoadingField } from '@/components/ui/Skeleton';
import { Card } from '@/components/ui/Card';
import { ServerPageCrumb } from './ServerPageCrumb';

function Bar({ className = '' }: { className?: string }) {
  return <Skeleton className={className} />;
}

/** Keep the real control height while its choices are being fetched. */
export const MinecraftLoadingField = LoadingField;

export function MinecraftLoadingCards({ rows = false, label }: { rows?: boolean; label: string }) {
  return (
    <div role="status" aria-busy="true" className="minecraft-loading space-y-4">
      <span className="sr-only">{label}</span>
      {!rows && <Bar className="h-4 w-48" />}
      <div className={rows ? 'space-y-3' : 'grid gap-3 lg:grid-cols-2'}>
        {Array.from({ length: rows ? 3 : 6 }, (_, index) => (
          <Card key={index} className="p-4">
            <div aria-hidden="true" className="flex items-start gap-3">
              <Bar className={rows ? 'size-10 shrink-0 rounded-lg' : 'size-12 shrink-0 rounded-lg'} />
              <div className="flex-1 space-y-2 pt-1">
                <Bar className="h-4 w-2/3" />
                <Bar className="h-3 w-1/3" />
                {rows && <Bar className="h-3 w-1/2" />}
              </div>
            </div>
            {!rows && (
              <div aria-hidden="true" className="mt-4 space-y-2">
                <Bar className="h-3.5 w-full" />
                <Bar className="h-3.5 w-4/5" />
                <div className="flex justify-between pt-3">
                  <Bar className="h-3 w-16" />
                  <Bar className="h-3 w-24" />
                </div>
              </div>
            )}
          </Card>
        ))}
      </div>
    </div>
  );
}

export function MinecraftPageLoading({ title }: { title: 'Software' | 'Plugins' | 'Mods' }) {
  return (
    <div className="minecraft-loading space-y-6" role="status" aria-busy="true">
      <span className="sr-only">Loading {title.toLowerCase()}…</span>
      <ServerPageCrumb group="server" section={title} />
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        <Bar className="mt-2 h-4 w-3/4 max-w-xl" />
      </div>
      {title === 'Software' ? (
        <>
          <Card className="space-y-3 p-5" aria-hidden="true">
            <Bar className="h-3 w-32" />
            <Bar className="h-6 w-48" />
            <Bar className="h-4 w-40" />
          </Card>
          <div aria-hidden="true" className="space-y-3">
            <Bar className="h-5 w-32" />
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {Array.from({ length: 6 }, (_, index) => (
                <Card key={index} className="space-y-3 p-4">
                  <Bar className="h-4 w-24" />
                  <Bar className="h-3.5 w-full" />
                  <Bar className="h-3.5 w-4/5" />
                </Card>
              ))}
            </div>
          </div>
          <Card className="space-y-4 p-5" aria-hidden="true">
            <Bar className="h-5 w-36" />
            <Bar className="h-4 w-3/4" />
            <div className="grid gap-4 sm:grid-cols-2">
              <Bar className="h-8 w-full" />
              <Bar className="h-8 w-full" />
            </div>
          </Card>
        </>
      ) : (
        <>
          <div aria-hidden="true" className="space-y-5">
            <Bar className="h-9 w-48" />
            <Bar className="h-8 w-full" />
            <div className="flex gap-3">
              <Bar className="h-8 w-28" />
              <Bar className="h-8 w-24" />
              <Bar className="h-8 w-20" />
            </div>
          </div>
          <MinecraftLoadingCards label={`Loading ${title.toLowerCase()} catalog…`} />
        </>
      )}
    </div>
  );
}
