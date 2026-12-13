import React from 'react';
import { Button } from '@/components/ui/Button';
import { DocumentIcon, FolderIcon } from '@heroicons/react/24/outline';
import type { LoadFilesFn, SearchItem } from './types';

export function SearchResultsPanel({
  searchQuery,
  setSearchQuery,
  filteredSearchResults,
  navigateToEditor,
  loadFiles,
}: {
  searchQuery: string;
  setSearchQuery: React.Dispatch<React.SetStateAction<string>>;
  filteredSearchResults: SearchItem[];
  navigateToEditor: (path: string) => void;
  loadFiles: LoadFilesFn;
}) {
  return (
    <div className="mt-0.5 rounded-md border border-neutral-200 dark:border-neutral-800 overflow-hidden dark:bg-neutral-900">
      <div className="bg-white dark:bg-neutral-900/50">
        <div className="flex items-center justify-between px-3 py-2 border-b border-neutral-200 dark:border-neutral-800">
          <div className="text-sm text-neutral-700 dark:text-neutral-300">
            Search results for "<span className="font-medium">{searchQuery}</span>" ({filteredSearchResults.length})
          </div>
          <div>
            <Button size="sm" variant="ghost" onClick={() => setSearchQuery('')}>
              Clear
            </Button>
          </div>
        </div>
        {filteredSearchResults.length === 0 ? (
          <div className="px-4 py-10 text-center text-sm text-neutral-500 dark:text-neutral-400">No matches</div>
        ) : (
          <ul className="divide-y divide-neutral-200 dark:divide-neutral-800">
            {filteredSearchResults.slice(0, 500).map((res) => (
              <li key={res.fullPath}>
                <button
                  type="button"
                  className="w-full flex items-center gap-3 px-3 py-2 text-left hover:bg-neutral-50 dark:hover:bg-neutral-800/50 transition-colors"
                  onClick={() => {
                    if (res.isFile) {
                      navigateToEditor(res.fullPath);
                    } else {
                      void loadFiles(res.fullPath);
                      setSearchQuery('');
                    }
                  }}
                >
                  <span className="text-neutral-400 select-none" style={{ paddingLeft: `${res.depth * 12}px` }}>
                    {res.isFile ? (
                      <DocumentIcon className="w-4 h-4" />
                    ) : (
                      <FolderIcon className="w-4 h-4 text-amber-500" />
                    )}
                  </span>
                  <span className="truncate text-sm text-neutral-900 dark:text-neutral-100">{res.name}</span>
                  <span className="ml-auto text-[11px] text-neutral-500 dark:text-neutral-400 truncate max-w-[50%]">
                    {res.fullPath}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
