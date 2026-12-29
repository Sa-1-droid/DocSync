import { Home, Star, Users, Folder, Plus, LogOut } from 'lucide-react';
import type { FolderItem } from '../types';

export type DashboardFilter = 'all' | 'starred' | 'shared';

export default function Sidebar({
  activeFilter,
  activeFolderId,
  folders,
  userEmail,
  onSelectFilter,
  onSelectFolder,
  onCreateFolder,
  onLogout,
}: {
  activeFilter: DashboardFilter;
  activeFolderId: number | null;
  folders: FolderItem[];
  userEmail: string;
  onSelectFilter: (filter: DashboardFilter) => void;
  onSelectFolder: (folderId: number | null) => void;
  onCreateFolder: () => void;
  onLogout: () => void;
}) {
  const navItems: { key: DashboardFilter; icon: typeof Home; label: string }[] = [
    { key: 'all', icon: Home, label: 'All documents' },
    { key: 'starred', icon: Star, label: 'Starred' },
    { key: 'shared', icon: Users, label: 'Shared with me' },
  ];

  return (
    <aside className="w-60 shrink-0 border-r border-neutral-200 bg-white p-4 flex flex-col gap-1 min-h-screen">
      <div className="font-semibold text-lg tracking-tight px-2 mb-4">DocSync</div>

      {navItems.map((it) => {
        const selected = activeFolderId === null && activeFilter === it.key;
        return (
          <button
            key={it.key}
            type="button"
            onClick={() => {
              onSelectFolder(null);
              onSelectFilter(it.key);
            }}
            className={
              'flex items-center gap-2.5 px-3 py-2 rounded text-sm text-left ' +
              (selected
                ? 'bg-black text-white font-medium'
                : 'text-neutral-700 hover:bg-neutral-100 hover:text-black')
            }
          >
            <it.icon size={16} />
            {it.label}
          </button>
        );
      })}

      <div className="mt-5 mb-1 px-3 text-[11px] font-semibold uppercase tracking-wider text-neutral-500">
        Folders
      </div>
      <div className="space-y-0.5 overflow-y-auto max-h-60">
        {folders.map((folder) => {
          const selected = activeFolderId === folder.id;
          return (
            <button
              key={folder.id}
              type="button"
              onClick={() => onSelectFolder(folder.id)}
              className={
                'w-full flex items-center gap-2.5 px-3 py-1.5 rounded text-sm text-left truncate ' +
                (selected
                  ? 'bg-black text-white font-medium'
                  : 'text-neutral-700 hover:bg-neutral-100 hover:text-black')
              }
            >
              <Folder size={15} className="shrink-0" />
              <span className="truncate">{folder.name}</span>
            </button>
          );
        })}
      </div>

      <button
        type="button"
        onClick={onCreateFolder}
        className="mt-2 flex items-center gap-2 px-3 py-1.5 rounded border border-dashed border-neutral-300 text-xs text-neutral-700 hover:border-black hover:text-black"
      >
        <Plus size={14} /> New folder
      </button>

      <div className="mt-auto pt-4 border-t border-neutral-200 space-y-2">
        <div className="text-xs text-neutral-600 truncate px-1" title={userEmail}>
          {userEmail}
        </div>
        <button
          type="button"
          onClick={onLogout}
          className="w-full flex items-center gap-2 px-3 py-1.5 rounded border border-neutral-300 text-xs text-black hover:border-black hover:bg-neutral-50"
        >
          <LogOut size={13} /> Sign out
        </button>
      </div>
    </aside>
  );
}
