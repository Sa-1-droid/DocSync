import type { Document } from '../types';
import Avatar from './Avatar';
import { Star } from 'lucide-react';

export default function DocumentCard({ doc, onOpen, onStar }: { doc: Document; onOpen: ()=>void; onStar: ()=>void }) {
  return (
    <div onClick={onOpen} className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 p-4 hover:shadow-md cursor-pointer transition">
      <div className="flex items-start justify-between">
        <h3 className="font-medium truncate">{doc.title}</h3>
        <button onClick={(e)=>{e.stopPropagation();onStar();}} className={doc.starred?'text-yellow-500':'text-gray-400'}>
          <Star size={16} fill={doc.starred?'currentColor':'none'} />
        </button>
      </div>
      <p className="text-xs text-gray-500 mt-1">{new Date(doc.updatedAt).toLocaleDateString()}</p>
      <div className="flex items-center gap-1 mt-3">
        <Avatar user={doc.owner} size={20} />
        {(doc.collaborators||[]).slice(0,3).map(c => <Avatar key={c.id} user={c} size={20} />)}
      </div>
    </div>
  );
}


