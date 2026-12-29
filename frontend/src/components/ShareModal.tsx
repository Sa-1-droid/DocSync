import { useEffect, useState } from 'react';
import Modal from './Modal';
import api from '../services/api';

export default function ShareModal({ open, onClose, docId }: { open: boolean; onClose: ()=>void; docId: string }) {
  const [email, setEmail] = useState('');
  const [role, setRole] = useState('viewer');
  const [collabs, setCollabs] = useState<any[]>([]);
  const load = async () => { const { data } = await api.get(`/documents/${docId}/permissions/`); setCollabs(data); };
  useEffect(() => { if (open) load(); }, [open]);
  const add = async () => {
    await api.post(`/documents/${docId}/permissions/`, { email, role });
    setEmail(''); load();
  };
  const change = async (id: number, r: string) => { await api.patch(`/documents/${docId}/permissions/${id}/`, { role: r }); load(); };
  const remove = async (id: number) => { await api.delete(`/documents/${docId}/permissions/${id}/`); load(); };
  const copy = () => navigator.clipboard.writeText(window.location.href);
  return (
    <Modal open={open} onClose={onClose} title="Share document">
      <div className="flex gap-2 mb-4">
        <input className="flex-1 border rounded p-2" placeholder="Email" value={email} onChange={e=>setEmail(e.target.value)} />
        <select className="border rounded p-2" value={role} onChange={e=>setRole(e.target.value)}>
          <option value="viewer">Viewer</option>
          <option value="editor">Editor</option>
        </select>
        <button onClick={add} className="bg-blue-600 text-white px-3 rounded">Add</button>
      </div>
      <div className="space-y-2 mb-4">
        {collabs.map(c => (
          <div key={c.id} className="flex items-center justify-between border rounded p-2">
            <div>{c.user?.email || c.user?.username}</div>
            <div className="flex gap-2 items-center">
              <select value={c.role} onChange={e=>change(c.id, e.target.value)} className="border rounded p-1">
                <option value="viewer">Viewer</option>
                <option value="editor">Editor</option>
                <option value="owner">Owner</option>
              </select>
              <button onClick={()=>remove(c.id)} className="text-red-500 text-sm">Remove</button>
            </div>
          </div>
        ))}
      </div>
      <button onClick={copy} className="text-sm text-blue-600">Copy link</button>
    </Modal>
  );
}

