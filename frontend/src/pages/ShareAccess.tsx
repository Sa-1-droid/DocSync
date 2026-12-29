import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import api, { extractApiError } from '../services/api';
import type { ShareLinkResolved } from '../types';

export default function ShareAccess() {
  const { token } = useParams<{ token: string }>();
  const navigate = useNavigate();
  const [error, setError] = useState('');

  useEffect(() => {
    if (!token) {
      setError('Invalid share link.');
      return;
    }

    let cancelled = false;
    api
      .post<ShareLinkResolved>('/share-links/resolve/', { token })
      .then(({ data }) => {
        if (!cancelled) {
          navigate(`/doc/${data.document_id}`, { replace: true });
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(extractApiError(err, 'This share link is invalid or has been revoked.'));
        }
      });

    return () => {
      cancelled = true;
    };
  }, [token, navigate]);

  return (
    <div className="min-h-screen flex items-center justify-center bg-neutral-50 text-black px-4">
      <div className="bg-white border border-neutral-200 rounded-lg w-full max-w-md p-8 text-center">
        <div className="text-xs font-semibold uppercase tracking-widest text-neutral-500 mb-3">DocSync</div>
        {error ? (
          <>
            <h1 className="text-xl font-semibold mb-2">Link unavailable</h1>
            <p className="text-sm text-neutral-600 mb-6">{error}</p>
            <Link
              to="/"
              className="inline-block bg-black text-white px-4 py-2 rounded text-sm font-medium hover:bg-neutral-800"
            >
              Go to dashboard
            </Link>
          </>
        ) : (
          <>
            <h1 className="text-lg font-medium mb-1">Opening shared document</h1>
            <p className="text-sm text-neutral-500">Validating your access...</p>
          </>
        )}
      </div>
    </div>
  );
}
