import { useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Card } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { Header, LoadState, Pager, Search, tableClass } from './shared';
export function useDirectorySearch() {
  const [search, setSearch] = useState('');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  useEffect(() => {
    const timer = setTimeout(() => {
      setQ(search);
      setPage(1);
    }, 250);
    return () => clearTimeout(timer);
  }, [search]);
  return { search, setSearch, q, page, setPage };
}
export function OwnerLink({ id, name }: { id: string; name: string }) {
  return (
    <Link
      className="text-neutral-700 hover:underline dark:text-neutral-300"
      to={`/admin/users?user=${encodeURIComponent(id)}`}
    >
      {name}
    </Link>
  );
}
export function Directory<T>({
  title,
  description,
  search,
  setSearch,
  placeholder,
  filters,
  loading,
  error,
  refresh,
  items,
  total,
  page,
  setPage,
  columns,
  note,
}: {
  title: string;
  description: string;
  search: string;
  setSearch: (v: string) => void;
  placeholder: string;
  filters?: ReactNode;
  loading: boolean;
  error: string;
  refresh: () => void;
  items: T[] | undefined;
  total: number;
  page: number;
  setPage: (p: number) => void;
  columns: { label: string; render: (row: T) => ReactNode }[];
  note?: ReactNode;
}) {
  return (
    <div className="space-y-6">
      <Header title={title} description={description} loading={loading} onRefresh={refresh} />
      <div className="flex flex-wrap items-center gap-3">
        <Search value={search} onChange={setSearch} placeholder={placeholder} />
        {filters}
      </div>
      <LoadState loading={!items && loading} error={error} retry={refresh} />
      {items &&
        (items.length ? (
          <Card className="overflow-hidden border border-neutral-200 dark:border! dark:border-neutral-800">
            <div className="overflow-x-auto">
              <table className={tableClass}>
                <thead>
                  <tr>
                    {columns.map((c) => (
                      <th key={c.label}>{c.label}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {items.map((row, i) => (
                    <tr key={(row as { id?: string }).id ?? i}>
                      {columns.map((c) => (
                        <td key={c.label}>{c.render(row)}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pager page={page} total={total} loading={loading} onChange={setPage} />
          </Card>
        ) : (
          <EmptyState title="No results" description="Try another search or filter." />
        ))}
      {note && <p className="max-w-3xl text-xs leading-relaxed text-neutral-500">{note}</p>}
    </div>
  );
}
