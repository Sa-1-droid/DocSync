import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import Sidebar from '../components/Sidebar';
import DocumentCard from '../components/DocumentCard';
import api from '../services/api';
import { Plus, Search, Grid, List } from 'lucide-react';

export default function Dashboard() {
  const [docs, setDocs] = useState<any[]>([]);
  const [folders, setFolders] = useState<any[]>([]);
  const [view, setView] = useState<'grid'|'list'>('grid');
  const [q, setQ] = useState('');
  const [folderId, setFolderId] = useState<number|null>(null);
  const nav = useNavigate();
  const load = async (query='') => { try { const { data } = await api.get('/documents/', { params: { ...(query?{search:query}:{}), ...(folderId?{folder:folderId}:{}) } }); setDocs(data); } catch { setDocs([]); } };
  const loadFolders = async () => { try { const { data } = await api.get('/folders/'); setFolders(data); } catch { setFolders([]); } };
  useEffect(() => { loadFolders(); }, []);
  useEffect(() => { load(q); }, [q, folderId]);
  const toggleStar = (id: number) => setDocs(docs.map(d => d.id===id ? {...d, starred:!d.starred} : d));
  return (
    <div className="flex min-h-screen bg-gray-50 dark:bg-gray-900">
      <Sidebar />
      <main className="flex-1 p-8">
        <div className="flex items-center justify-between mb-6">
          <h1 className="text-2xl font-bold">Welcome back</h1>
          <button onClick={async ()=>{ const { data } = await api.post("/documents/", { title: "Untitled document", content: "" }); nav(`/doc/${data.id}`); load(); }} className="bg-blue-600 text-white px-4 py-2 rounded-lg flex items-center gap-2"><Plus size={16}/> New Document</button>
        </div>
        <div className="flex items-center gap-3 mb-4">
          <div className="flex items-center gap-2 border rounded-lg px-3 py-2 bg-white dark:bg-gray-800 flex-1">
            <Search size={16} className="text-gray-400" />
            <input className="flex-1 outline-none bg-transparent" placeholder="Search documents" value={q} onChange={e=>setQ(e.target.value)} />
          </div>
          <button onClick={()=>setView('grid')} className={'p-2 rounded ' + (view==='grid'?'bg-gray-200 dark:bg-gray-700':'')}><Grid size={16}/></button>
          <button onClick={()=>setView('list')} className={'p-2 rounded ' + (view==='list'?'bg-gray-200 dark:bg-gray-700':'')}><List size={16}/></button>
        </div>
        <div className="flex gap-2 mb-4 flex-wrap">
          <button onClick={()=>setFolderId(null)} className={'px-3 py-1 rounded-full text-sm ' + (folderId===null?'bg-blue-600 text-white':'bg-gray-200 dark:bg-gray-700')}>All</button>
          {folders.map(f => <button key={f.id} onClick={()=>setFolderId(f.id)} className={'px-3 py-1 rounded-full text-sm ' + (folderId===f.id?'bg-blue-600 text-white':'bg-gray-200 dark:bg-gray-700')}>{f.name}</button>)}
          <button onClick={async ()=>{ const name=prompt('Folder name'); if(name){ await api.post('/folders/',{name}); loadFolders(); } }} className="px-3 py-1 rounded-full text-sm border">+ Folder</button>
        </div>
        <div className={view==='grid'?'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4':'flex flex-col gap-2'}>
          {docs.map(d => (
            <DocumentCard key={d.id} doc={d} onOpen={()=>nav(`/doc/${d.id}`)} onStar={()=>toggleStar(d.id)} />
          ))}
        </div>
        {docs.length===0 && <div className="text-center text-gray-500 mt-12">No documents found</div>}
      </main>
    </div>
  );
}


