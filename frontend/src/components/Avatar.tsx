import type { User } from '../types';
export default function Avatar({ user, size=28 }: { user: User; size?: number }) {
  return (
    <div className="rounded-full flex items-center justify-center text-white text-xs font-medium" style={{ width: size, height: size, backgroundColor: user.color || user.avatar_color || '#3b82f6' }}>
      {(user.name||user.username||user.email||'?').charAt(0)}
    </div>
  );
}


