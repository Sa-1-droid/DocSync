export interface User { id: number; name?: string; username?: string; email: string; color?: string; avatar_color?: string; }
export interface Document { id: number; title: string; owner: User; collaborators: User[]; updatedAt: string; starred: boolean; folderId: number | null; }
export interface Folder { id: number; name: string; parentId: number | null; }
export interface Version { id: number; title: string; author: User; createdAt: string; description: string; content: string; }

