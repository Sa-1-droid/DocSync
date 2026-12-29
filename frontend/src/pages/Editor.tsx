import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useEditor, EditorContent } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Underline from '@tiptap/extension-underline';
import TiptapLink from '@tiptap/extension-link';
import Collaboration from '@tiptap/extension-collaboration';
import * as Y from 'yjs';
import { Awareness } from 'y-protocols/awareness';
import { WebsocketProvider } from 'y-websocket';
import { ArrowLeft, History, Share2, Users } from 'lucide-react';
import { CollaborationCursorExtension } from '../editor/CollaborationCursorExtension';
import { useAuth } from '../context/AuthContext';
import api, { extractApiError, getAccessToken, getWsBaseUrl, refreshAccessToken } from '../services/api';
import VersionHistory from '../components/VersionHistory';
import ShareModal from '../components/ShareModal';
import type { DocRole, DocumentItem, ShareLinkStatus } from '../types';

const SAVE_DEBOUNCE_MS = 800;
const TITLE_DEBOUNCE_MS = 500;
const AUTO_SNAPSHOT_INTERVAL_MS = 35_000;
const HYDRATION_WAIT_MS = 400;

const CURSOR_PALETTE = [
  '#2563eb',
  '#dc2626',
  '#16a34a',
  '#9333ea',
  '#ea580c',
  '#0891b2',
  '#be123c',
  '#4f46e5',
];

function stableCursorColor(userId: number): string {
  return CURSOR_PALETTE[Math.abs(userId) % CURSOR_PALETTE.length];
}

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function base64ToUint8(b64: string): Uint8Array {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function isDocContentEmpty(ydoc: Y.Doc): boolean {
  const fragment = ydoc.getXmlFragment('default');
  if (fragment.length === 0) return true;
  if (fragment.length === 1) {
    const first = fragment.get(0);
    if (first instanceof Y.XmlElement && first.nodeName === 'paragraph' && first.length === 0) {
      return true;
    }
  }
  return false;
}

interface PresenceUser {
  id: number;
  name: string;
  color: string;
  isSelf: boolean;
}

function DocumentEditorWorkspace({ initialDoc }: { initialDoc: DocumentItem }) {
  const navigate = useNavigate();
  const { user } = useAuth();
  const role: DocRole = initialDoc.role || 'viewer';
  const isOwner = role === 'owner';
  const canEdit = role === 'owner' || role === 'collab' || role === 'editor';
  const canRename = isOwner;

  const [collabLinkActive, setCollabLinkActive] = useState(initialDoc.collab_link_active);
  const collabMode = role === 'collab' || (isOwner && collabLinkActive);

  const [title, setTitle] = useState(initialDoc.title);
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [connStatus, setConnStatus] = useState<'connecting' | 'connected' | 'disconnected'>('connecting');
  const [accessRevoked, setAccessRevoked] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(true);
  const [historyRefresh, setHistoryRefresh] = useState(0);
  const [presenceUsers, setPresenceUsers] = useState<PresenceUser[]>([]);

  const localCursorUser = useMemo(
    () => ({
      id: user?.id ?? 0,
      name: user?.username || user?.email?.split('@')[0] || 'User',
      color: stableCursorColor(user?.id ?? 0),
    }),
    [user?.id, user?.username, user?.email],
  );

  // One Y.Doc and Awareness per document mount, initialized with saved CRDT state if available.
  const [{ ydoc, awareness }] = useState(() => {
    const doc = new Y.Doc();
    if (initialDoc.yjs_state) {
      try {
        Y.applyUpdate(doc, base64ToUint8(initialDoc.yjs_state), 'db-hydration');
      } catch {
        // Fallback to HTML hydration if saved binary state is unreadable.
      }
    }
    const aw = new Awareness(doc);
    return { ydoc: doc, awareness: aw };
  });

  const providerRef = useRef<WebsocketProvider | null>(null);
  const suppressSaveRef = useRef(false);
  const hydratedRef = useRef(Boolean(initialDoc.yjs_state));
  const remoteReceivedRef = useRef(false);
  const dirtySinceSnapshotRef = useRef(false);
  const lastSavedContentRef = useRef(initialDoc.content || '');
  const lastSavedTitleRef = useRef(initialDoc.title);
  const latestTitleRef = useRef(initialDoc.title);
  const revisionRef = useRef(initialDoc.revision || 0);
  const contentSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const titleSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  latestTitleRef.current = title;

  const editor = useEditor(
    {
      extensions: [
        StarterKit.configure({
          undoRedo: false,
          underline: false,
          link: false,
        }),
        Underline,
        TiptapLink.configure({ openOnClick: !canEdit }),
        Collaboration.configure({ document: ydoc }),
        CollaborationCursorExtension.configure({
          awareness,
          user: localCursorUser,
          enabled: collabMode,
        }),
      ],
      editable: canEdit && !accessRevoked,
    },
    [ydoc, awareness, collabMode, localCursorUser],
  );

  const editorRef = useRef(editor);
  editorRef.current = editor;

  useEffect(() => {
    if (editor) {
      editor.setEditable(canEdit && !accessRevoked);
    }
  }, [editor, canEdit, accessRevoked]);

  const encodeCurrentYjsState = useCallback(() => {
    try {
      return uint8ToBase64(Y.encodeStateAsUpdate(ydoc));
    } catch {
      return undefined;
    }
  }, [ydoc]);

  const flushContentSave = useCallback(
    async (force = false) => {
      if (!canEdit || accessRevoked || !editorRef.current) return lastSavedContentRef.current;
      if (contentSaveTimerRef.current) {
        clearTimeout(contentSaveTimerRef.current);
        contentSaveTimerRef.current = null;
      }
      const html = editorRef.current.getHTML();
      if (!force && html === lastSavedContentRef.current) return html;
      setSaveState('saving');
      try {
        const yjsState = encodeCurrentYjsState();
        const { data } = await api.patch<DocumentItem>(`/documents/${initialDoc.id}/`, {
          content: html,
          yjs_state: yjsState,
          base_revision: revisionRef.current,
        });
        lastSavedContentRef.current = html;
        revisionRef.current = data.revision;
        dirtySinceSnapshotRef.current = true;
        setSaveState('saved');
      } catch (err: unknown) {
        setSaveState('error');
        if (typeof err === 'object' && err && 'response' in err) {
          const status = (err as { response?: { status?: number } }).response?.status;
          if (status === 403 || status === 404) {
            setAccessRevoked(true);
          }
        }
      }
      return html;
    },
    [canEdit, accessRevoked, initialDoc.id, encodeCurrentYjsState],
  );

  const flushTitleSave = useCallback(
    async (nextTitle?: string) => {
      if (!canRename || accessRevoked) return lastSavedTitleRef.current;
      if (titleSaveTimerRef.current) {
        clearTimeout(titleSaveTimerRef.current);
        titleSaveTimerRef.current = null;
      }
      const value = (nextTitle ?? latestTitleRef.current).trim() || 'Untitled document';
      if (value === lastSavedTitleRef.current) return value;
      setSaveState('saving');
      try {
        const { data } = await api.patch<DocumentItem>(`/documents/${initialDoc.id}/`, { title: value });
        lastSavedTitleRef.current = value;
        revisionRef.current = data.revision;
        dirtySinceSnapshotRef.current = true;
        setSaveState('saved');
      } catch {
        setSaveState('error');
      }
      return value;
    },
    [canRename, accessRevoked, initialDoc.id],
  );

  const scheduleContentSave = useCallback(() => {
    if (!canEdit || accessRevoked) return;
    if (contentSaveTimerRef.current) clearTimeout(contentSaveTimerRef.current);
    contentSaveTimerRef.current = setTimeout(() => {
      void flushContentSave();
    }, SAVE_DEBOUNCE_MS);
  }, [canEdit, accessRevoked, flushContentSave]);

  // Track awareness presence list (collaborative mode only)
  useEffect(() => {
    if (!collabMode || accessRevoked) {
      awareness.setLocalState(null);
      setPresenceUsers([]);
      return;
    }

    awareness.setLocalStateField('user', localCursorUser);

    const syncPresence = () => {
      const byUserId = new Map<number, PresenceUser>();
      awareness.getStates().forEach((state, clientId) => {
        const u = (state as { user?: { id?: number; name?: string; color?: string } } | null)?.user;
        if (!u || typeof u.name !== 'string') return;
        const id = typeof u.id === 'number' ? u.id : -clientId;
        const isSelf = clientId === awareness.clientID || (user?.id !== undefined && id === user.id);
        if (!byUserId.has(id) || isSelf) {
          byUserId.set(id, {
            id,
            name: u.name,
            color: u.color || '#2563eb',
            isSelf,
          });
        }
      });
      const list = Array.from(byUserId.values()).sort((a, b) => Number(b.isSelf) - Number(a.isSelf));
      setPresenceUsers(list);
    };

    syncPresence();
    awareness.on('change', syncPresence);
    return () => {
      awareness.off('change', syncPresence);
    };
  }, [awareness, collabMode, accessRevoked, localCursorUser, user?.id]);

  // Connect WebSocket provider and handle safe hydration + updates
  useEffect(() => {
    let active = true;
    const provider = new WebsocketProvider(
      getWsBaseUrl(),
      `documents/${initialDoc.id}/`,
      ydoc,
      {
        awareness,
        disableBc: true,
        params: { token: getAccessToken() || '' },
        shouldReconnect: (event: CloseEvent) => event.code !== 4403 && event.code !== 4401,
      },
    );
    providerRef.current = provider;

    const handleStatus = ({ status }: { status: 'connecting' | 'connected' | 'disconnected' }) => {
      if (active) setConnStatus(status);
    };
    provider.on('status', handleStatus);

    let refreshAttempted = false;
    provider.on('connection-close', (event: CloseEvent | null) => {
      if (!active || !event) return;
      if (event.code === 4403) {
        setAccessRevoked(true);
        setConnStatus('disconnected');
        provider.disconnect();
        return;
      }
      if (event.code === 4401 && !refreshAttempted) {
        refreshAttempted = true;
        refreshAccessToken().then((newToken) => {
          if (!active) return;
          if (newToken) {
            provider.params = { token: newToken };
            provider.connect();
          } else {
            setAccessRevoked(true);
          }
        });
      }
    });

    const handleYUpdate = (_update: Uint8Array, origin: unknown) => {
      if (origin === provider || origin === 'db-hydration') {
        if (origin === provider) remoteReceivedRef.current = true;
        return;
      }
      if (!canEdit || suppressSaveRef.current || !hydratedRef.current) return;
      scheduleContentSave();
    };

    ydoc.on('update', handleYUpdate);

    // Only fall back to DB HTML hydration when no CRDT yjs_state existed and no peer sync arrived.
    let hydrateTimer: ReturnType<typeof setTimeout> | null = null;
    if (!hydratedRef.current) {
      hydrateTimer = setTimeout(() => {
        if (!active || hydratedRef.current) return;
        hydratedRef.current = true;
        const currentEditor = editorRef.current;
        if (!currentEditor || remoteReceivedRef.current || !isDocContentEmpty(ydoc)) {
          return;
        }
        if (initialDoc.content) {
          suppressSaveRef.current = true;
          try {
            currentEditor.commands.setContent(initialDoc.content, { emitUpdate: false });
          } finally {
            setTimeout(() => {
              suppressSaveRef.current = false;
            }, 0);
          }
        }
      }, HYDRATION_WAIT_MS);
    }

    return () => {
      active = false;
      if (hydrateTimer) clearTimeout(hydrateTimer);
      ydoc.off('update', handleYUpdate);
      provider.off('status', handleStatus);
      if (contentSaveTimerRef.current) clearTimeout(contentSaveTimerRef.current);
      if (titleSaveTimerRef.current) clearTimeout(titleSaveTimerRef.current);
      awareness.setLocalState(null);
      provider.destroy();
      providerRef.current = null;
    };
  }, [ydoc, awareness, initialDoc.id, initialDoc.content, canEdit, scheduleContentSave]);

  // Automatic throttled snapshots (only when dirty and user can edit; never driven by awareness)
  useEffect(() => {
    if (!canEdit || accessRevoked) return;
    const interval = setInterval(async () => {
      if (!dirtySinceSnapshotRef.current || !editorRef.current) return;
      dirtySinceSnapshotRef.current = false;
      try {
        await api.post(`/documents/${initialDoc.id}/versions/`, {
          title: lastSavedTitleRef.current,
          content: editorRef.current.getHTML(),
          yjs_state: encodeCurrentYjsState(),
          is_auto: true,
        });
        setHistoryRefresh((n) => n + 1);
      } catch {
        dirtySinceSnapshotRef.current = true;
      }
    }, AUTO_SNAPSHOT_INTERVAL_MS);

    return () => clearInterval(interval);
  }, [canEdit, accessRevoked, initialDoc.id, encodeCurrentYjsState]);

  const handleTitleChange = (value: string) => {
    if (!canRename || accessRevoked) return;
    setTitle(value);
    if (titleSaveTimerRef.current) clearTimeout(titleSaveTimerRef.current);
    titleSaveTimerRef.current = setTimeout(() => {
      void flushTitleSave(value);
    }, TITLE_DEBOUNCE_MS);
  };

  const handleBeforeSnapshot = useCallback(async () => {
    const flushedTitle = await flushTitleSave();
    const flushedContent = await flushContentSave();
    dirtySinceSnapshotRef.current = false;
    return { title: flushedTitle, content: flushedContent };
  }, [flushTitleSave, flushContentSave]);

  const handleRestore = useCallback(
    (restoredDoc: DocumentItem) => {
      if (contentSaveTimerRef.current) clearTimeout(contentSaveTimerRef.current);
      if (titleSaveTimerRef.current) clearTimeout(titleSaveTimerRef.current);
      suppressSaveRef.current = true;
      setTitle(restoredDoc.title);
      lastSavedTitleRef.current = restoredDoc.title;
      lastSavedContentRef.current = restoredDoc.content || '';
      revisionRef.current = restoredDoc.revision;
      dirtySinceSnapshotRef.current = false;
      try {
        // Default emitUpdate=true broadcasts restored content to all connected Yjs collaborators.
        editorRef.current?.commands.setContent(restoredDoc.content || '');
      } finally {
        setTimeout(() => {
          suppressSaveRef.current = false;
          // Persist the fresh CRDT snapshot matching the restored HTML.
          void flushContentSave(true);
        }, 60);
      }
      setSaveState('saved');
    },
    [flushContentSave],
  );

  const handleShareStatusChange = useCallback((next: ShareLinkStatus) => {
    setCollabLinkActive(next.collab.active);
  }, []);

  const roleBadgeLabel = role === 'collab' ? 'Collaborative' : role;

  return (
    <div className="min-h-screen flex flex-col bg-neutral-50 text-black">
      <header className="bg-white border-b border-neutral-200 px-4 py-2.5 flex items-center gap-3 sticky top-0 z-20">
        <button
          type="button"
          onClick={() => navigate('/')}
          className="flex items-center gap-1.5 px-2 py-1 text-sm text-neutral-700 hover:text-black hover:bg-neutral-100 rounded"
        >
          <ArrowLeft size={16} />
          <span className="hidden sm:inline">Docs</span>
        </button>

        <input
          className={
            'font-semibold text-base flex-1 min-w-0 bg-transparent outline-none px-2 py-1 rounded border border-transparent ' +
            (canRename && !accessRevoked ? 'focus:border-neutral-300' : 'cursor-default text-neutral-800')
          }
          value={title}
          readOnly={!canRename || accessRevoked}
          onChange={(e) => handleTitleChange(e.target.value)}
          onBlur={() => void flushTitleSave()}
          placeholder="Untitled document"
          title={canRename ? 'Document title' : 'Only the owner can rename this document'}
        />

        <span className="text-[11px] uppercase tracking-wider px-2 py-0.5 border border-neutral-300 rounded text-neutral-700 shrink-0">
          {roleBadgeLabel}
        </span>

        {canEdit && !accessRevoked && (
          <span className="text-xs text-neutral-500 hidden md:inline shrink-0 w-16 text-right">
            {saveState === 'saving'
              ? 'Saving...'
              : saveState === 'saved'
                ? 'Saved'
                : saveState === 'error'
                  ? 'Save error'
                  : ''}
          </span>
        )}

        {isOwner && !accessRevoked && (
          <button
            type="button"
            onClick={() => setShareOpen(true)}
            className="flex items-center gap-1.5 bg-black text-white px-3 py-1.5 rounded text-xs font-medium hover:bg-neutral-800 shrink-0"
          >
            <Share2 size={13} />
            Share
          </button>
        )}

        <button
          type="button"
          onClick={() => setHistoryOpen((v) => !v)}
          className={
            'flex items-center gap-1.5 px-2.5 py-1.5 rounded text-xs border shrink-0 ' +
            (historyOpen
              ? 'border-black bg-neutral-100 text-black'
              : 'border-neutral-300 bg-white text-neutral-700 hover:border-black')
          }
        >
          <History size={13} />
          <span className="hidden sm:inline">History</span>
        </button>
      </header>

      {collabMode && !accessRevoked && (
        <div className="bg-white border-b border-neutral-200 px-4 py-1.5 flex items-center justify-between gap-4 text-xs">
          <div className="flex items-center gap-2 flex-wrap">
            <Users size={13} className="text-neutral-600" />
            <span className="text-neutral-500 font-medium">Collaborators:</span>
            {presenceUsers.length === 0 ? (
              <span className="text-neutral-500">Connecting...</span>
            ) : (
              presenceUsers.map((p) => (
                <span
                  key={p.id}
                  className="inline-flex items-center gap-1.5 px-2 py-0.5 border border-neutral-200 rounded-full bg-neutral-50"
                >
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{ backgroundColor: p.color }}
                  />
                  <span className="font-medium text-black">
                    {p.name}
                    {p.isSelf ? ' (you)' : ''}
                  </span>
                </span>
              ))
            )}
          </div>
          <span className="text-[11px] text-neutral-500 shrink-0">
            {connStatus === 'connected' ? 'Live' : connStatus === 'connecting' ? 'Connecting...' : 'Offline'}
          </span>
        </div>
      )}

      {accessRevoked && (
        <div className="bg-black text-white text-sm px-4 py-2.5 flex items-center justify-between">
          <span>Your access to this document has been revoked.</span>
          <Link to="/" className="underline underline-offset-2 text-xs">
            Return to dashboard
          </Link>
        </div>
      )}

      <div className="flex-1 flex min-h-0">
        <main className="flex-1 overflow-y-auto p-4 sm:p-6">
          <div className="max-w-3xl mx-auto bg-white border border-neutral-200 rounded-lg min-h-[75vh] flex flex-col">
            {canEdit && !accessRevoked && editor && (
              <div className="border-b border-neutral-200 px-3 py-2 flex flex-wrap gap-1 bg-neutral-50 rounded-t-lg">
                {[
                  { label: 'B', active: editor.isActive('bold'), onClick: () => editor.chain().focus().toggleBold().run() },
                  { label: 'I', active: editor.isActive('italic'), onClick: () => editor.chain().focus().toggleItalic().run() },
                  { label: 'U', active: editor.isActive('underline'), onClick: () => editor.chain().focus().toggleUnderline().run() },
                  { label: 'H2', active: editor.isActive('heading', { level: 2 }), onClick: () => editor.chain().focus().toggleHeading({ level: 2 }).run() },
                  { label: 'List', active: editor.isActive('bulletList'), onClick: () => editor.chain().focus().toggleBulletList().run() },
                  { label: 'Code', active: editor.isActive('codeBlock'), onClick: () => editor.chain().focus().toggleCodeBlock().run() },
                  { label: 'Undo', active: false, onClick: () => editor.chain().focus().undo().run() },
                  { label: 'Redo', active: false, onClick: () => editor.chain().focus().redo().run() },
                ].map((btn) => (
                  <button
                    key={btn.label}
                    type="button"
                    onClick={btn.onClick}
                    className={
                      'px-2 py-1 text-xs rounded border ' +
                      (btn.active
                        ? 'bg-black text-white border-black'
                        : 'bg-white text-black border-neutral-300 hover:border-black')
                    }
                  >
                    {btn.label}
                  </button>
                ))}
              </div>
            )}

            <div className="p-6 sm:p-10 flex-1">
              <EditorContent
                editor={editor}
                className="min-h-[60vh] focus:outline-none [&_.ProseMirror]:outline-none [&_.ProseMirror]:min-h-[60vh] [&_.ProseMirror_h1]:text-2xl [&_.ProseMirror_h1]:font-bold [&_.ProseMirror_h1]:my-3 [&_.ProseMirror_h2]:text-xl [&_.ProseMirror_h2]:font-semibold [&_.ProseMirror_h2]:my-2.5 [&_.ProseMirror_p]:my-2 [&_.ProseMirror_ul]:list-disc [&_.ProseMirror_ul]:pl-6 [&_.ProseMirror_ol]:list-decimal [&_.ProseMirror_ol]:pl-6 [&_.ProseMirror_pre]:bg-neutral-100 [&_.ProseMirror_pre]:p-3 [&_.ProseMirror_pre]:rounded [&_.ProseMirror_blockquote]:border-l-2 [&_.ProseMirror_blockquote]:border-neutral-400 [&_.ProseMirror_blockquote]:pl-3 [&_.ProseMirror_blockquote]:text-neutral-600"
              />
            </div>
          </div>
        </main>

        {historyOpen && !accessRevoked && (
          <VersionHistory
            docId={initialDoc.id}
            role={role}
            refreshToken={historyRefresh}
            onBeforeSnapshot={handleBeforeSnapshot}
            onRestore={handleRestore}
            onClose={() => setHistoryOpen(false)}
          />
        )}
      </div>

      {isOwner && (
        <ShareModal
          open={shareOpen}
          onClose={() => setShareOpen(false)}
          docId={initialDoc.id}
          onStatusChange={handleShareStatusChange}
        />
      )}
    </div>
  );
}

export default function Editor() {
  const { id } = useParams<{ id: string }>();
  const [doc, setDoc] = useState<DocumentItem | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!id) {
      setError('Invalid document ID.');
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError('');
    setDoc(null);

    api
      .get<DocumentItem>(`/documents/${id}/`)
      .then(({ data }) => {
        if (!cancelled) setDoc(data);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(extractApiError(err, 'Document not found or you do not have access.'));
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [id]);

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-neutral-50 text-black">
        <div className="text-sm text-neutral-600">Loading document...</div>
      </div>
    );
  }

  if (error || !doc) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-neutral-50 text-black px-4">
        <div className="bg-white border border-neutral-200 rounded-lg max-w-md w-full p-8 text-center">
          <h1 className="text-lg font-semibold mb-2">Unable to open document</h1>
          <p className="text-sm text-neutral-600 mb-6">{error || 'Document unavailable.'}</p>
          <Link
            to="/"
            className="inline-block bg-black text-white px-4 py-2 rounded text-sm font-medium hover:bg-neutral-800"
          >
            Back to dashboard
          </Link>
        </div>
      </div>
    );
  }

  return <DocumentEditorWorkspace key={doc.id} initialDoc={doc} />;
}
