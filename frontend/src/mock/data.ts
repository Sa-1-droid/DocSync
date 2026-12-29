import type { User } from '../types';
import type { Document, Folder, Version } from '../types';

export const me: User = { id: 1, name: 'You', email: 'you@example.com', color: '#3b82f6' };
export const users: User[] = [
  me,
  { id: 2, name: 'Alice Chen', email: 'alice@example.com', color: '#10b981' },
  { id: 3, name: 'Bob Smith', email: 'bob@example.com', color: '#f59e0b' },
  { id: 4, name: 'Carol Lee', email: 'carol@example.com', color: '#ef4444' },
];

export const folders: Folder[] = [
  { id: 1, name: 'Work', parentId: null },
  { id: 2, name: 'Personal', parentId: null },
  { id: 3, name: 'Projects', parentId: 1 },
];

export const documents: Document[] = [
  { id: 1, title: 'Q3 Planning', owner: me, collaborators: [users[1], users[2]], updatedAt: new Date().toISOString(), starred: true, folderId: null },
  { id: 2, title: 'Meeting Notes', owner: users[1], collaborators: [me], updatedAt: new Date(Date.now()-86400000).toISOString(), starred: false, folderId: 1 },
  { id: 3, title: 'Design Spec', owner: me, collaborators: [], updatedAt: new Date(Date.now()-172800000).toISOString(), starred: false, folderId: 2 },
  { id: 4, title: 'Roadmap 2026', owner: users[2], collaborators: [me, users[3]], updatedAt: new Date(Date.now()-3600000).toISOString(), starred: true, folderId: null },
];

export const versions: Version[] = [
  { id: 1, title: 'Q3 Planning', author: me, createdAt: new Date().toISOString(), description: 'Initial draft', content: '<p>Hello</p>' },
  { id: 2, title: 'Q3 Planning', author: users[1], createdAt: new Date(Date.now()-3600000).toISOString(), description: 'Added goals', content: '<p>Hello world</p>' },
];


