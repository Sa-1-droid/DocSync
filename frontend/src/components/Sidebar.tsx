import { Home, Star, Clock, Folder, Trash2, Plus } from 'lucide-react';

export default function Sidebar() {
  const items = [
    { icon: Home, label: 'Home' },
    { icon: Star, label: 'Starred' },
    { icon: Clock, label: 'Recent' },
    { icon: Folder, label: 'Folders' },
    { icon: Trash2, label: 'Trash' },
  ];
  return (
    <aside className="w-60 border-r border-gray-200 dark:border-gray-700 p-4 flex flex-col gap-1">
      <div className="font-bold text-xl mb-4">DocSync</div>
      {items.map(it => (
        <button key={it.label} className="flex items-center gap-3 px-3 py-2 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-800 text-sm">
          <it.icon size={18} /> {it.label}
        </button>
      ))}
      <button className="mt-4 flex items-center gap-2 px-3 py-2 rounded-lg border border-dashed text-sm">
        <Plus size={16} /> New folder
      </button>
      <div className="mt-auto pt-4 border-t border-gray-200 dark:border-gray-700 text-sm text-gray-500">you@example.com</div>
    </aside>
  );
}
