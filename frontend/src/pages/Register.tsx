import { useState, type FormEvent } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { extractApiError } from '../services/api';

function getSafeNext(raw: string | null): string {
  if (!raw || !raw.startsWith('/') || raw.startsWith('//')) return '/';
  return raw;
}

export default function Register() {
  const { register, isAuthenticated, loading: authLoading } = useAuth();
  const [searchParams] = useSearchParams();
  const nextPath = getSafeNext(searchParams.get('next'));
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const navigate = useNavigate();

  if (!authLoading && isAuthenticated) {
    return <Navigate to={nextPath} replace />;
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    if (!username.trim() || !email.trim() || !password) {
      setError('All fields are required.');
      return;
    }
    if (password.length < 8) {
      setError('Password must be at least 8 characters.');
      return;
    }
    setSubmitting(true);
    try {
      await register(username, email, password);
      navigate(nextPath, { replace: true });
    } catch (err) {
      setError(extractApiError(err, 'Could not create account.'));
    } finally {
      setSubmitting(false);
    }
  };

  const loginHref = nextPath !== '/' ? `/login?next=${encodeURIComponent(nextPath)}` : '/login';

  return (
    <div className="min-h-screen flex items-center justify-center bg-neutral-50 text-black px-4">
      <div className="bg-white border border-neutral-200 rounded-lg w-full max-w-md p-8">
        <div className="text-xs font-semibold uppercase tracking-widest text-neutral-500 mb-2">DocSync</div>
        <h1 className="text-2xl font-semibold mb-1">Create account</h1>
        <p className="text-sm text-neutral-500 mb-6">Start collaborating on documents</p>

        {error && (
          <div className="mb-4 border border-black bg-neutral-100 text-black text-sm rounded px-3 py-2">
            {error}
          </div>
        )}

        <form onSubmit={submit} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-neutral-700 mb-1" htmlFor="reg-username">Username</label>
            <input
              id="reg-username"
              autoComplete="username"
              className="w-full border border-neutral-300 rounded px-3 py-2 text-sm focus:outline-none focus:border-black"
              placeholder="johndoe"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              disabled={submitting}
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-neutral-700 mb-1" htmlFor="reg-email">Email</label>
            <input
              id="reg-email"
              type="email"
              autoComplete="email"
              className="w-full border border-neutral-300 rounded px-3 py-2 text-sm focus:outline-none focus:border-black"
              placeholder="you@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              disabled={submitting}
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-neutral-700 mb-1" htmlFor="reg-password">Password</label>
            <input
              id="reg-password"
              type="password"
              autoComplete="new-password"
              className="w-full border border-neutral-300 rounded px-3 py-2 text-sm focus:outline-none focus:border-black"
              placeholder="At least 8 characters"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              disabled={submitting}
            />
          </div>
          <button
            type="submit"
            disabled={submitting}
            className="w-full bg-black text-white py-2.5 rounded text-sm font-medium hover:bg-neutral-800 disabled:opacity-50"
          >
            {submitting ? 'Creating account...' : 'Create account'}
          </button>
        </form>

        <p className="text-sm mt-6 text-center text-neutral-600">
          Already have an account?{' '}
          <Link to={loginHref} className="text-black font-medium underline underline-offset-2">
            Sign in
          </Link>
        </p>
      </div>
    </div>
  );
}
