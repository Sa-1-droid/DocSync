import { useEffect, useState, useMemo } from 'react';
import { useParams } from 'react-router-dom';
import { useEditor, EditorContent } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Underline from '@tiptap/extension-underline';
import Link from '@tiptap/extension-link';
import Collaboration from '@tiptap/extension-collaboration';
import * as Y from 'yjs';
import { WebsocketProvider } from 'y-websocket';
import api from '../services/api';
import VersionHistory from '../components/VersionHistory';

export default function Editor() {
  const { id } = useParams();
  const [title, setTitle] = useState('');
  const ydoc = useMemo(() => new Y.Doc(), []);
  const provider = useMemo(() => new WebsocketProvider('ws://localhost:8000/ws', `documents/${id}/?token=${localStorage.getItem('access')}`, ydoc), [id, ydoc]);
  const editor = useEditor({
    extensions: [StarterKit, Underline, Link, Collaboration.configure({ document: ydoc })],
    content: '',
  });
  useEffect(() => {
    api.get(`/documents/${id}/`).then(({ data }) => { setTitle(data.title); if (data.content) try { editor?.commands.setContent(data.content); } catch {} });
  }, [id, editor]);
  useEffect(() => { return () => provider.destroy(); }, [provider]);
  return (
    <div className="min-h-screen bg-gray-100 dark:bg-gray-900">
      <header className="bg-white dark:bg-gray-800 border-b px-4 py-3 flex items-center gap-3">
        <button onClick={()=>history.back()} className="p-2 hover:bg-gray-100 dark:hover:bg-gray-700 rounded">Back</button>
        <input className="font-semibold text-lg flex-1 bg-transparent outline-none" value={title} onChange={e=>setTitle(e.target.value)} />
      </header>
      <div className="max-w-3xl mx-auto my-6 bg-white dark:bg-gray-800 shadow rounded-xl p-10 min-h-[80vh]">
        <EditorContent editor={editor} className="prose max-w-none" />
      </div>
        <VersionHistory docId={id!} onRestore={(c)=>editor?.commands.setContent(c)} />
    </div>
  );
}

