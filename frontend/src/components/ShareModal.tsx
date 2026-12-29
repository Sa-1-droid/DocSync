import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Copy, Check, Link2, RefreshCw, Ban, Users } from 'lucide-react';
import Modal from './Modal';
import api, { extractApiError } from '../services/api';
import type { PermissionItem, ShareLinkGenerated, ShareLinkRole, ShareLinkStatus } from '../types';

type DirectRole = 'viewer' | 'editor';

export default function ShareModal({
  open,
  onClose,
  docId,
  onStatusChange,
}: {
  open: boolean;
  onClose: () => void;
  docId: number;
  onStatusChange?: (status: ShareLinkStatus) => void;
}) {
  const [status, setStatus] = useState<ShareLinkStatus>({
    collab: { active: false, created_at: null },
    viewer: { active: false, created_at: null },
    editor: { active: false, created_at: null },
  });
  const [generatedUrls, setGeneratedUrls] = useState<Partial<Record<ShareLinkRole, string>>>({});
  const [copiedRole, setCopiedRole] = useState<ShareLinkRole | null>(null);
  const [busyRole, setBusyRole] = useState<ShareLinkRole | null>(null);

  const [collabs, setCollabs] = useState<PermissionItem[]>([]);
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<DirectRole>('viewer');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(false);

  const updateStatus = useCallback(
    (next: ShareLinkStatus) => {
      setStatus(next);
      onStatusChange?.(next);
    },
    [onStatusChange],
  );

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [statusRes, permsRes] = await Promise.all([
        api.get<ShareLinkStatus>(`/share-links/documents/${docId}/status/`),
        api.get<PermissionItem[]>(`/documents/${docId}/permissions/`),
      ]);
      updateStatus(statusRes.data);
      setCollabs(permsRes.data);
    } catch (err) {
      setError(extractApiError(err, 'Could not load sharing settings.'));
    } finally {
      setLoading(false);
    }
  }, [docId, updateStatus]);

  useEffect(() => {
    if (open) {
      setNotice('');
      setError('');
      void loadAll();
    }
  }, [open, loadAll]);

  const roleLabel = (linkRole: ShareLinkRole) =>
    linkRole === 'collab' ? 'Real-Time Collaborative' : linkRole === 'viewer' ? 'Read-Only' : 'Edit-Access';

  const handleGenerate = async (linkRole: ShareLinkRole) => {
    setBusyRole(linkRole);
    setError('');
    setNotice('');
    try {
      const { data } = await api.post<ShareLinkGenerated>(
        `/share-links/documents/${docId}/generate/`,
        { role: linkRole },
      );
      const fullUrl = `${window.location.origin}${data.path}`;
      setGeneratedUrls((prev) => ({ ...prev, [linkRole]: fullUrl }));
      const next: ShareLinkStatus = {
        ...status,
        [linkRole]: { active: true, created_at: data.created_at },
      };
      updateStatus(next);
      setNotice(`${roleLabel(linkRole)} link generated. Copy it now.`);
    } catch (err) {
      setError(extractApiError(err, `Failed to generate ${linkRole} link.`));
    } finally {
      setBusyRole(null);
    }
  };

  const handleRevoke = async (linkRole: ShareLinkRole) => {
    setBusyRole(linkRole);
    setError('');
    setNotice('');
    try {
      await api.post(`/share-links/documents/${docId}/revoke/`, { role: linkRole });
      setGeneratedUrls((prev) => {
        const next = { ...prev };
        delete next[linkRole];
        return next;
      });
      const next: ShareLinkStatus = {
        ...status,
        [linkRole]: { active: false, created_at: null },
      };
      updateStatus(next);
      setNotice(`${roleLabel(linkRole)} link revoked. Previous link-based access has been removed.`);
    } catch (err) {
      setError(extractApiError(err, `Failed to revoke ${linkRole} link.`));
    } finally {
      setBusyRole(null);
    }
  };

  const handleCopy = async (linkRole: ShareLinkRole) => {
    const url = generatedUrls[linkRole];
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedRole(linkRole);
      setTimeout(() => setCopiedRole((curr) => (curr === linkRole ? null : curr)), 2000);
    } catch {
      setError('Could not copy to clipboard. Select and copy the link manually.');
    }
  };

  const addCollab = async (e: FormEvent) => {
    e.preventDefault();
    if (!email.trim()) return;
    setError('');
    setNotice('');
    try {
      await api.post(`/documents/${docId}/permissions/`, { email: email.trim(), role });
      setEmail('');
      const permsRes = await api.get<PermissionItem[]>(`/documents/${docId}/permissions/`);
      setCollabs(permsRes.data);
    } catch (err) {
      setError(extractApiError(err, 'Could not add user permission.'));
    }
  };

  const changeRole = async (permId: number, newRole: DirectRole) => {
    setError('');
    try {
      await api.patch(`/documents/${docId}/permissions/${permId}/`, { role: newRole });
      setCollabs((prev) => prev.map((c) => (c.id === permId ? { ...c, role: newRole } : c)));
    } catch (err) {
      setError(extractApiError(err, 'Could not update role.'));
    }
  };

  const removeCollab = async (permId: number) => {
    setError('');
    try {
      await api.delete(`/documents/${docId}/permissions/${permId}/`);
      setCollabs((prev) => prev.filter((c) => c.id !== permId));
    } catch (err) {
      setError(extractApiError(err, 'Could not remove access.'));
    }
  };

  const renderLinkCard = (linkRole: ShareLinkRole, label: string, description: string, isCollab = false) => {
    const slot = status[linkRole];
    const generated = generatedUrls[linkRole];
    const isBusy = busyRole === linkRole;

    return (
      <div
        className={
          'border rounded-lg p-3.5 space-y-2.5 ' +
          (isCollab ? 'border-black bg-neutral-50' : 'border-neutral-200 bg-white')
        }
      >
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="flex items-center gap-2">
              {isCollab ? <Users size={14} className="text-black" /> : <Link2 size={14} className="text-neutral-700" />}
              <span className="text-sm font-medium">{label}</span>
              <span
                className={
                  'text-[11px] px-2 py-0.5 rounded border ' +
                  (slot.active
                    ? 'border-black bg-black text-white'
                    : 'border-neutral-300 bg-neutral-100 text-neutral-600')
                }
              >
                {slot.active ? 'Active' : 'Inactive'}
              </span>
            </div>
            <p className="text-xs text-neutral-500 mt-0.5">{description}</p>
          </div>
        </div>

        {generated && (
          <div className="flex gap-2">
            <input
              readOnly
              value={generated}
              onFocus={(e) => e.target.select()}
              className="flex-1 text-xs border border-neutral-300 rounded px-2.5 py-1.5 bg-white font-mono"
            />
            <button
              type="button"
              onClick={() => void handleCopy(linkRole)}
              className="flex items-center gap-1 px-2.5 py-1.5 text-xs border border-black rounded bg-white hover:bg-neutral-100"
            >
              {copiedRole === linkRole ? <Check size={13} /> : <Copy size={13} />}
              {copiedRole === linkRole ? 'Copied' : 'Copy'}
            </button>
          </div>
        )}

        {slot.active && !generated && (
          <p className="text-[11px] text-neutral-500">
            Stored securely as a SHA-256 hash. Regenerate to get a new copyable link (revokes the previous one).
          </p>
        )}

        <div className="flex flex-wrap gap-2">
          {!slot.active ? (
            <button
              type="button"
              disabled={isBusy}
              onClick={() => void handleGenerate(linkRole)}
              className="text-xs bg-black text-white px-3 py-1.5 rounded hover:bg-neutral-800 disabled:opacity-50"
            >
              {isBusy ? 'Generating...' : 'Generate link'}
            </button>
          ) : (
            <>
              <button
                type="button"
                disabled={isBusy}
                onClick={() => void handleGenerate(linkRole)}
                className="flex items-center gap-1 text-xs border border-neutral-300 bg-white px-2.5 py-1.5 rounded hover:border-black disabled:opacity-50"
              >
                <RefreshCw size={12} />
                {isBusy ? 'Working...' : 'Regenerate'}
              </button>
              <button
                type="button"
                disabled={isBusy}
                onClick={() => void handleRevoke(linkRole)}
                className="flex items-center gap-1 text-xs border border-neutral-300 bg-white px-2.5 py-1.5 rounded hover:bg-neutral-100 hover:border-black disabled:opacity-50"
              >
                <Ban size={12} />
                Revoke
              </button>
            </>
          )}
        </div>
      </div>
    );
  };

  return (
    <Modal open={open} onClose={onClose} title="Share document">
      {error && (
        <div className="mb-3 border border-black bg-neutral-100 text-black text-xs rounded px-3 py-2">
          {error}
        </div>
      )}
      {notice && (
        <div className="mb-3 border border-neutral-300 bg-neutral-50 text-neutral-800 text-xs rounded px-3 py-2">
          {notice}
        </div>
      )}

      {loading ? (
        <div className="py-6 text-center text-sm text-neutral-500">Loading sharing settings...</div>
      ) : (
        <div className="space-y-6">
          <div className="space-y-2.5">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-black">
              Collaborative Sharing
            </h3>
            {renderLinkCard(
              'collab',
              'Real-Time Collaborative Link',
              'Requires login. Enables simultaneous Yjs editing with live cursors, selections, and collaborator presence. Cannot rename, delete, share, or restore versions.',
              true,
            )}
          </div>

          <div className="border-t border-neutral-200 pt-4 space-y-2.5">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-neutral-500">
              Permission-Based Sharing
            </h3>
            {renderLinkCard(
              'viewer',
              'Read-Only Link',
              'Requires login. Allows reading only. Blocks editing, Yjs updates, renaming, snapshots, and restoring.',
            )}
            {renderLinkCard(
              'editor',
              'Edit-Access Link',
              'Requires login. Allows editing and Yjs sync. Cannot rename, delete, manage sharing, or restore versions.',
            )}
          </div>

          <div className="border-t border-neutral-200 pt-4 space-y-3">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-neutral-500">
              Direct Access
            </h3>
            <form onSubmit={addCollab} className="flex gap-2">
              <input
                className="flex-1 border border-neutral-300 rounded px-2.5 py-1.5 text-sm focus:outline-none focus:border-black"
                placeholder="Existing user email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
              <select
                className="border border-neutral-300 rounded px-2 py-1.5 text-sm bg-white"
                value={role}
                onChange={(e) => setRole(e.target.value as DirectRole)}
              >
                <option value="viewer">Viewer</option>
                <option value="editor">Editor</option>
              </select>
              <button
                type="submit"
                className="bg-black text-white px-3 py-1.5 rounded text-sm hover:bg-neutral-800"
              >
                Add
              </button>
            </form>

            <div className="space-y-2">
              {collabs.map((c) => {
                const isOwnerRow = c.role === 'owner';
                return (
                  <div
                    key={c.id}
                    className="flex items-center justify-between border border-neutral-200 rounded px-3 py-2 text-sm"
                  >
                    <div className="truncate mr-2">{c.user?.email || c.user?.username}</div>
                    {isOwnerRow ? (
                      <span className="text-xs px-2 py-0.5 border border-neutral-300 rounded text-neutral-600">
                        Owner
                      </span>
                    ) : (
                      <div className="flex gap-2 items-center shrink-0">
                        <select
                          value={c.role}
                          onChange={(e) => void changeRole(c.id, e.target.value as DirectRole)}
                          className="border border-neutral-300 rounded px-1.5 py-0.5 text-xs bg-white"
                        >
                          <option value="viewer">Viewer</option>
                          <option value="editor">Editor</option>
                        </select>
                        <button
                          type="button"
                          onClick={() => void removeCollab(c.id)}
                          className="text-xs text-neutral-600 hover:text-black underline"
                        >
                          Remove
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </Modal>
  );
}
