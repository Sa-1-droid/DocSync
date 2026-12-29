import { useCallback, useEffect, useState } from 'react';
import { History, X } from 'lucide-react';
import api, { extractApiError } from '../services/api';
import type { DocRole, DocumentItem, DocumentVersionItem } from '../types';

function buildPreviewSrcDoc(html: string): string {
  // Rendered inside a sandbox="" iframe so scripts and external handlers cannot execute.
  return `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>
  body { font-family: system-ui, -apple-system, sans-serif; color: #111; background: #fff; margin: 12px; font-size: 13px; line-height: 1.5; word-wrap: break-word; }
  h1, h2, h3 { margin: 0.75em 0 0.35em; font-weight: 600; }
  p { margin: 0.4em 0; }
  pre, code { background: #f5f5f5; padding: 2px 4px; border-radius: 3px; font-family: monospace; font-size: 12px; }
  pre { padding: 8px; overflow-x: auto; }
  blockquote { border-left: 2px solid #999; margin: 0.5em 0; padding-left: 8px; color: #444; }
  ul, ol { padding-left: 20px; }
</style>
</head>
<body>${html || '<p style="color:#777"><em>Empty document</em></p>'}</body>
</html>`;
}

export default function VersionHistory({
  docId,
  role,
  refreshToken,
  onBeforeSnapshot,
  onRestore,
  onClose,
}: {
  docId: number;
  role: DocRole;
  refreshToken?: number;
  onBeforeSnapshot: () => Promise<{ title: string; content: string }>;
  onRestore: (doc: DocumentItem) => void;
  onClose?: () => void;
}) {
  const [versions, setVersions] = useState<DocumentVersionItem[]>([]);
  const [preview, setPreview] = useState<DocumentVersionItem | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const canSnapshot = role === 'owner' || role === 'collab' || role === 'editor';
  const canRestore = role === 'owner';

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const { data } = await api.get<DocumentVersionItem[]>(`/documents/${docId}/versions/`);
      setVersions(data);
    } catch (err) {
      setError(extractApiError(err, 'Could not load version history.'));
    } finally {
      setLoading(false);
    }
  }, [docId]);

  useEffect(() => {
    load();
  }, [load, refreshToken]);

  const handleSnapshot = async () => {
    if (!canSnapshot) return;
    setBusy(true);
    setError('');
    try {
      const flushed = await onBeforeSnapshot();
      await api.post(`/documents/${docId}/versions/`, {
        title: flushed.title,
        content: flushed.content,
        is_auto: false,
        label: 'Manual snapshot',
      });
      await load();
    } catch (err) {
      setError(extractApiError(err, 'Could not create snapshot.'));
    } finally {
      setBusy(false);
    }
  };

  const handleRestore = async (version: DocumentVersionItem) => {
    if (!canRestore) return;
    if (!window.confirm(`Restore "${version.label || version.title}" from ${new Date(version.created_at).toLocaleString()}?`)) {
      return;
    }
    setBusy(true);
    setError('');
    try {
      const { data } = await api.post<DocumentItem>(`/documents/${docId}/versions/${version.id}/restore/`);
      onRestore(data);
      setPreview(null);
      await load();
    } catch (err) {
      setError(extractApiError(err, 'Could not restore version.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <aside className="w-80 shrink-0 border-l border-neutral-200 bg-white flex flex-col max-h-[calc(100vh-53px)]">
      <div className="px-4 py-3 border-b border-neutral-200 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <History size={15} />
          <h3 className="text-sm font-semibold">Version history</h3>
        </div>
        <div className="flex items-center gap-1.5">
          {canSnapshot && (
            <button
              type="button"
              disabled={busy}
              onClick={handleSnapshot}
              className="text-xs bg-black text-white px-2.5 py-1 rounded hover:bg-neutral-800 disabled:opacity-50"
            >
              Snapshot
            </button>
          )}
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="p-1 text-neutral-500 hover:text-black rounded"
              aria-label="Close history"
            >
              <X size={15} />
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="mx-3 mt-3 border border-black bg-neutral-100 text-black text-xs rounded px-2.5 py-2">
          {error}
        </div>
      )}

      <div className="flex-1 overflow-y-auto p-3 space-y-2">
        {loading && versions.length === 0 && (
          <div className="text-xs text-neutral-500 text-center py-6">Loading versions...</div>
        )}
        {!loading && versions.length === 0 && (
          <div className="text-xs text-neutral-500 text-center py-6">No versions saved yet.</div>
        )}
        {versions.map((v) => (
          <div
            key={v.id}
            className={
              'border rounded-lg p-2.5 text-sm ' +
              (preview?.id === v.id ? 'border-black bg-neutral-50' : 'border-neutral-200')
            }
          >
            <div className="flex items-center justify-between gap-2">
              <div className="text-xs font-medium truncate">{v.label || v.title}</div>
              {v.is_auto && (
                <span className="text-[10px] px-1.5 py-0.5 border border-neutral-300 rounded text-neutral-600 shrink-0">
                  Auto
                </span>
              )}
            </div>
            <div className="text-[11px] text-neutral-600 truncate mt-0.5">{v.title}</div>
            <div className="text-[11px] text-neutral-500 mt-0.5">
              {v.created_by?.username || v.created_by?.email || 'Unknown'} ·{' '}
              {new Date(v.created_at).toLocaleString()}
            </div>
            <div className="flex gap-3 mt-2">
              <button
                type="button"
                onClick={() => setPreview(v)}
                className="text-xs text-black underline underline-offset-2 hover:text-neutral-600"
              >
                Preview
              </button>
              {canRestore && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleRestore(v)}
                  className="text-xs text-black font-medium underline underline-offset-2 hover:text-neutral-600 disabled:opacity-50"
                >
                  Restore
                </button>
              )}
            </div>
          </div>
        ))}
      </div>

      {preview && (
        <div className="border-t border-neutral-200 p-3 bg-neutral-50 space-y-2">
          <div className="flex items-center justify-between">
            <div className="text-xs font-semibold truncate">Preview: {preview.title}</div>
            <button
              type="button"
              onClick={() => setPreview(null)}
              className="text-xs text-neutral-600 hover:text-black underline"
            >
              Close
            </button>
          </div>
          <iframe
            title={`Version preview ${preview.id}`}
            sandbox=""
            srcDoc={buildPreviewSrcDoc(preview.content)}
            className="w-full h-48 border border-neutral-300 rounded bg-white"
          />
          {canRestore && (
            <button
              type="button"
              disabled={busy}
              onClick={() => handleRestore(preview)}
              className="w-full text-xs bg-black text-white py-1.5 rounded hover:bg-neutral-800 disabled:opacity-50"
            >
              Restore this version
            </button>
          )}
        </div>
      )}
    </aside>
  );
}
