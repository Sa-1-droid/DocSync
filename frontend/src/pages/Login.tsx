import { useState, type FormEvent } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { extractApiError } from '../services/api';

function getSafeNext(raw: string | null): string {
  if (!raw || !raw.startsWith('/') || raw.startsWith('//')) return '/';
  return raw;
}

export default function Login() {
  const { login, isAuthenticated, loading: authLoading } = useAuth();
  const [searchParams] = useSearchParams();
  const nextPath = getSafeNext(searchParams.get('next'));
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
    if (!email.trim() || !password) {
      setError('Email and password are required.');
      return;
    }
    setSubmitting(true);
    try {
      await login(email, password);
      navigate(nextPath, { replace: true });
    } catch (err) {
      setError(extractApiError(err, 'Invalid email or password.'));
    } finally {
      setSubmitting(false);
    }
  };

  const registerHref = nextPath !== '/' ? `/register?next=${encodeURIComponent(nextPath)}` : '/register';

  return (
    <div className="min-h-screen flex items-center justify-center bg-neutral-50 text-black px-4">
      <div className="bg-white border border-neutral-200 rounded-lg w-full max-w-md p-8">
        <div className="text-xs font-semibold uppercase tracking-widest text-neutral-500 mb-2">DocSync</div>
        <h1 className="text-2xl font-semibold mb-1">Sign in</h1>
        <p className="text-sm text-neutral-500 mb-6">Access your documents</p>

        {error && (
          <div className="mb-4 border border-black bg-neutral-100 text-black text-sm rounded px-3 py-2">
            {error}
          </div>
        )}

        <form onSubmit={submit} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-neutral-700 mb-1" htmlFor="login-email">Email</label>
            <input
              id="login-email"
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
            <label className="block text-xs font-medium text-neutral-700 mb-1" htmlFor="login-password">Password</label>
            <input
              id="login-password"
              type="password"
              autoComplete="current-password"
              className="w-full border border-neutral-300 rounded px-3 py-2 text-sm focus:outline-none focus:border-black"
              placeholder="••••••••"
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
            {submitting ? 'Signing in...' : 'Sign in'}
          </button>
        </form>

        <p className="text-sm mt-6 text-center text-neutral-600">
          No account?{' '}
          <Link to={registerHref} className="text-black font-medium underline underline-offset-2">
            Create one
          </Link>
        </p>
      </div>
    </div>
  );
}
