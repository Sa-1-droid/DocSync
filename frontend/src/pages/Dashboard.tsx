import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Plus, Search, Grid, List } from 'lucide-react';
import Sidebar, { type DashboardFilter } from '../components/Sidebar';
import DocumentCard from '../components/DocumentCard';
import { useAuth } from '../context/AuthContext';
import api, { extractApiError } from '../services/api';
import type { DocumentItem, FolderItem } from '../types';

export default function Dashboard() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  const [docs, setDocs] = useState<DocumentItem[]>([]);
  const [folders, setFolders] = useState<FolderItem[]>([]);
  const [view, setView] = useState<'grid' | 'list'>('grid');
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<DashboardFilter>('all');
  const [folderId, setFolderId] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadFolders = useCallback(async () => {
    try {
      const { data } = await api.get<FolderItem[]>('/folders/');
      setFolders(data);
    } catch (err) {
      setError(extractApiError(err, 'Could not load folders.'));
    }
  }, []);

  const loadDocs = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const params: Record<string, string | number> = {};
      if (query.trim()) params.search = query.trim();
      if (folderId !== null) params.folder = folderId;
      else if (filter === 'starred') params.starred = 'true';
      else if (filter === 'shared') params.shared = 'true';

      const { data } = await api.get<DocumentItem[]>('/documents/', { params });
      setDocs(data);
    } catch (err) {
      setError(extractApiError(err, 'Could not load documents.'));
      setDocs([]);
    } finally {
      setLoading(false);
    }
  }, [query, folderId, filter]);

  useEffect(() => {
    void loadFolders();
  }, [loadFolders]);

  useEffect(() => {
    void loadDocs();
  }, [loadDocs]);

  const handleCreateDocument = async () => {
    setError('');
    try {
      const payload: { title: string; content: string; folder?: number } = {
        title: 'Untitled document',
        content: '',
      };
      if (folderId !== null) payload.folder = folderId;
      const { data } = await api.post<DocumentItem>('/documents/', payload);
      navigate(`/doc/${data.id}`);
    } catch (err) {
      setError(extractApiError(err, 'Could not create document.'));
    }
  };

  const handleCreateFolder = async () => {
    const name = window.prompt('Folder name');
    if (!name || !name.trim()) return;
    setError('');
    try {
      await api.post('/folders/', { name: name.trim() });
      await loadFolders();
    } catch (err) {
      setError(extractApiError(err, 'Could not create folder.'));
    }
  };

  const handleToggleStar = async (doc: DocumentItem) => {
    setError('');
    try {
      const endpoint = doc.starred ? `/documents/${doc.id}/unstar/` : `/documents/${doc.id}/star/`;
      const { data } = await api.post<{ starred: boolean }>(endpoint);
      setDocs((prev) => {
        const updated = prev.map((d) => (d.id === doc.id ? { ...d, starred: data.starred } : d));
        if (folderId === null && filter === 'starred' && !data.starred) {
          return updated.filter((d) => d.id !== doc.id);
        }
        return updated;
      });
    } catch (err) {
      setError(extractApiError(err, 'Could not update star status.'));
    }
  };

  const handleRename = async (doc: DocumentItem) => {
    const nextTitle = window.prompt('Rename document', doc.title);
    if (!nextTitle || !nextTitle.trim() || nextTitle.trim() === doc.title) return;
    setError('');
    try {
      const { data } = await api.patch<DocumentItem>(`/documents/${doc.id}/`, { title: nextTitle.trim() });
      setDocs((prev) => prev.map((d) => (d.id === doc.id ? data : d)));
    } catch (err) {
      setError(extractApiError(err, 'Could not rename document.'));
    }
  };

  const handleDelete = async (doc: DocumentItem) => {
    if (!window.confirm(`Delete "${doc.title}"? This cannot be undone.`)) return;
    setError('');
    try {
      await api.delete(`/documents/${doc.id}/`);
      setDocs((prev) => prev.filter((d) => d.id !== doc.id));
    } catch (err) {
      setError(extractApiError(err, 'Could not delete document.'));
    }
  };

  const handleLogout = async () => {
    await logout();
    navigate('/login', { replace: true });
  };

  const activeFolder = folderId !== null ? folders.find((f) => f.id === folderId) : null;
  const heading = activeFolder
    ? activeFolder.name
    : filter === 'starred'
      ? 'Starred'
      : filter === 'shared'
        ? 'Shared with me'
        : 'All documents';

  return (
    <div className="flex min-h-screen bg-neutral-50 text-black">
      <Sidebar
        activeFilter={filter}
        activeFolderId={folderId}
        folders={folders}
        userEmail={user?.email || ''}
        onSelectFilter={(nextFilter) => setFilter(nextFilter)}
        onSelectFolder={(nextId) => setFolderId(nextId)}
        onCreateFolder={handleCreateFolder}
        onLogout={handleLogout}
      />

      <main className="flex-1 p-6 sm:p-8 max-w-6xl">
        <div className="flex items-center justify-between gap-4 mb-6">
          <h1 className="text-2xl font-semibold tracking-tight">{heading}</h1>
          <button
            type="button"
            onClick={handleCreateDocument}
            className="bg-black text-white px-4 py-2 rounded text-sm font-medium flex items-center gap-2 hover:bg-neutral-800"
          >
            <Plus size={15} /> New document
          </button>
        </div>

        {error && (
          <div className="mb-4 border border-black bg-neutral-100 text-black text-sm rounded px-3 py-2">
            {error}
          </div>
        )}

        <div className="flex items-center gap-2 mb-5">
          <div className="flex items-center gap-2 border border-neutral-300 rounded px-3 py-2 bg-white flex-1 focus-within:border-black">
            <Search size={15} className="text-neutral-500" />
            <input
              className="flex-1 outline-none bg-transparent text-sm"
              placeholder="Search documents..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          <button
            type="button"
            onClick={() => setView('grid')}
            aria-label="Grid view"
            className={
              'p-2 rounded border ' +
              (view === 'grid' ? 'border-black bg-black text-white' : 'border-neutral-300 bg-white text-neutral-700')
            }
          >
            <Grid size={15} />
          </button>
          <button
            type="button"
            onClick={() => setView('list')}
            aria-label="List view"
            className={
              'p-2 rounded border ' +
              (view === 'list' ? 'border-black bg-black text-white' : 'border-neutral-300 bg-white text-neutral-700')
            }
          >
            <List size={15} />
          </button>
        </div>

        <div className="flex gap-2 mb-5 flex-wrap">
          <button
            type="button"
            onClick={() => setFolderId(null)}
            className={
              'px-3 py-1 rounded-full text-xs border ' +
              (folderId === null
                ? 'bg-black text-white border-black'
                : 'bg-white text-neutral-700 border-neutral-300 hover:border-black')
            }
          >
            All
          </button>
          {folders.map((folder) => (
            <button
              key={folder.id}
              type="button"
              onClick={() => setFolderId(folder.id)}
              className={
                'px-3 py-1 rounded-full text-xs border ' +
                (folderId === folder.id
                  ? 'bg-black text-white border-black'
                  : 'bg-white text-neutral-700 border-neutral-300 hover:border-black')
              }
            >
              {folder.name}
            </button>
          ))}
        </div>

        {loading ? (
          <div className="text-center text-sm text-neutral-500 py-12">Loading documents...</div>
        ) : docs.length > 0 ? (
          <div
            className={
              view === 'grid'
                ? 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4'
                : 'flex flex-col gap-2'
            }
          >
            {docs.map((doc) => (
              <DocumentCard
                key={doc.id}
                doc={doc}
                view={view}
                onOpen={() => navigate(`/doc/${doc.id}`)}
                onStar={() => void handleToggleStar(doc)}
                onRename={doc.role === 'owner' ? () => void handleRename(doc) : undefined}
                onDelete={doc.role === 'owner' ? () => void handleDelete(doc) : undefined}
              />
            ))}
          </div>
        ) : (
          <div className="text-center text-sm text-neutral-500 py-12 border border-dashed border-neutral-300 rounded-lg bg-white">
            No documents found.
          </div>
        )}
      </main>
    </div>
  );
}
