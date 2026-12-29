import { Pencil, Star, Trash2 } from 'lucide-react';
import type { DocumentItem } from '../types';

export default function DocumentCard({
  doc,
  view = 'grid',
  onOpen,
  onStar,
  onRename,
  onDelete,
}: {
  doc: DocumentItem;
  view?: 'grid' | 'list';
  onOpen: () => void;
  onStar: () => void;
  onRename?: () => void;
  onDelete?: () => void;
}) {
  const formattedDate = doc.updated_at ? new Date(doc.updated_at).toLocaleDateString() : '—';
  const roleLabel = doc.role === 'collab' ? 'collab' : doc.role || 'viewer';

  return (
    <div
      onClick={onOpen}
      className={
        'bg-white border border-neutral-200 rounded-lg p-4 hover:border-black cursor-pointer transition ' +
        (view === 'list' ? 'flex items-center justify-between gap-4' : 'flex flex-col justify-between gap-3')
      }
    >
      <div className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-2">
          <h3 className="font-medium text-sm truncate text-black">{doc.title}</h3>
          {view === 'grid' && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onStar();
              }}
              aria-label={doc.starred ? 'Unstar document' : 'Star document'}
              className="text-neutral-500 hover:text-black shrink-0"
            >
              <Star size={15} fill={doc.starred ? 'currentColor' : 'none'} className={doc.starred ? 'text-black' : ''} />
            </button>
          )}
        </div>
        <div className="text-xs text-neutral-500 mt-1">Updated {formattedDate}</div>
      </div>

      <div className="flex items-center justify-between gap-2 shrink-0">
        <span className="text-[10px] uppercase tracking-wider px-2 py-0.5 border border-neutral-300 rounded text-neutral-700">
          {roleLabel}
        </span>

        <div className="flex items-center gap-2">
          {view === 'list' && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onStar();
              }}
              aria-label={doc.starred ? 'Unstar document' : 'Star document'}
              className="text-neutral-500 hover:text-black"
            >
              <Star size={15} fill={doc.starred ? 'currentColor' : 'none'} className={doc.starred ? 'text-black' : ''} />
            </button>
          )}
          {doc.role === 'owner' && onRename && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onRename();
              }}
              aria-label="Rename document"
              className="text-neutral-400 hover:text-black"
            >
              <Pencil size={13} />
            </button>
          )}
          {doc.role === 'owner' && onDelete && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onDelete();
              }}
              aria-label="Delete document"
              className="text-neutral-400 hover:text-black"
            >
              <Trash2 size={14} />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
