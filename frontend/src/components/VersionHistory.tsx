import { useEffect, useState } from 'react';
import api from '../services/api';

export default function VersionHistory({ docId, onRestore }: { docId: string; onRestore: (content: string) => void }) {
  const [versions, setVersions] = useState<any[]>([]);
  const [preview, setPreview] = useState<any>(null);
  const load = async () => { const { data } = await api.get(`/documents/${docId}/versions/`); setVersions(data); };
  useEffect(() => { load(); }, [docId]);
  const snapshot = async () => { await api.post(`/documents/${docId}/versions/`); load(); };
  const restore = async (vid: number) => {
    if (!confirm('Restore this version?')) return;
    await api.post(`/documents/${docId}/versions/${vid}/restore/`);
    const { data } = await api.get(`/documents/${docId}/`);
    onRestore(data.content);
    load();
  };
  return (
    <aside className="w-72 border-l bg-white dark:bg-gray-800 p-4 hidden lg:block">
      <div className="flex items-center justify-between mb-3">
        <h3 className="font-semibold">Version History</h3>
        <button onClick={snapshot} className="text-xs bg-blue-600 text-white px-2 py-1 rounded">Snapshot</button>
      </div>
      <div className="space-y-2">
        {versions.map(v => (
          <div key={v.id} className="border rounded-lg p-2">
            <div className="text-sm font-medium">{v.description || v.title}</div>
            <div className="text-xs text-gray-500">{v.created_by?.username || v.created_by?.email} · {new Date(v.created_at).toLocaleString()}</div>
            <div className="flex gap-2 mt-1">
              <button onClick={()=>setPreview(v)} className="text-xs text-blue-600">Preview</button>
              <button onClick={()=>restore(v.id)} className="text-xs text-green-600">Restore</button>
            </div>
          </div>
        ))}
      </div>
      {preview && (
        <div className="mt-4 border rounded-lg p-2">
          <div className="text-xs font-semibold mb-1">Preview</div>
          <div className="text-xs" dangerouslySetInnerHTML={{ __html: preview.content }} />
          <button onClick={()=>setPreview(null)} className="text-xs text-gray-500 mt-2">Close</button>
        </div>
      )}
    </aside>
  );
}

