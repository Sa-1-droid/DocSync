import api from '../services/api';
import { useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';

export default function Register() {
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const nav = useNavigate();
  const submit = async (e: React.FormEvent) => { e.preventDefault(); await api.post('/auth/register/', { username, email, password }); const { data } = await api.post('/auth/login/', { email, password }); localStorage.setItem('access', data.access); localStorage.setItem('refresh', data.refresh); nav('/'); };
  return (
    <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-blue-50 to-indigo-100 dark:from-gray-900 dark:to-gray-800">
      <div className="bg-white dark:bg-gray-800 rounded-2xl shadow-xl w-full max-w-md p-8">
        <h1 className="text-3xl font-bold mb-2">Create account</h1>
        <p className="text-gray-500 mb-6">Join DocSync</p>
        <form onSubmit={submit} className="space-y-4">
          <input className="w-full border rounded-lg p-3" placeholder="Username" value={username} onChange={e=>setUsername(e.target.value)} />
          <input className="w-full border rounded-lg p-3" placeholder="Email" value={email} onChange={e=>setEmail(e.target.value)} />
          <input className="w-full border rounded-lg p-3" type="password" placeholder="Password" value={password} onChange={e=>setPassword(e.target.value)} />
          <button className="w-full bg-blue-600 text-white py-3 rounded-lg font-medium">Create account</button>
        </form>
        <p className="text-sm mt-4 text-center"><Link to="/login" className="text-blue-600">Login</Link></p>
      </div>
    </div>
  );
}




