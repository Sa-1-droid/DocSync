export type DocRole = 'owner' | 'collab' | 'editor' | 'viewer';
export type ShareLinkRole = 'collab' | 'viewer' | 'editor';

export interface User {
  id: number;
  username?: string;
  email: string;
  avatar_color?: string;
  bio?: string;
  name?: string;
  color?: string;
}

export interface Document {
  id: number;
  title: string;
  owner: User;
  collaborators: User[];
  updatedAt: string;
  starred: boolean;
  folderId: number | null;
}

export interface Folder {
  id: number;
  name: string;
  parentId: number | null;
}

export interface Version {
  id: number;
  title: string;
  author: User;
  createdAt: string;
  description: string;
  content: string;
}

export interface FolderItem {
  id: number;
  name: string;
  parent: number | null;
  created_at: string;
  updated_at: string;
}

export interface DocumentItem {
  id: number;
  title: string;
  content: string;
  yjs_state: string | null;
  revision: number;
  owner: User;
  folder: number | null;
  starred: boolean;
  role: DocRole | null;
  collab_mode: boolean;
  collab_link_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface PermissionItem {
  id: number;
  user: User;
  role: DocRole;
  created_at: string;
}

export interface DocumentVersionItem {
  id: number;
  title: string;
  content: string;
  is_auto: boolean;
  label: string;
  created_by: User | null;
  created_at: string;
}

export interface ShareLinkSlotStatus {
  active: boolean;
  created_at: string | null;
}

export interface ShareLinkStatus {
  collab: ShareLinkSlotStatus;
  viewer: ShareLinkSlotStatus;
  editor: ShareLinkSlotStatus;
}

export interface ShareLinkGenerated {
  role: ShareLinkRole;
  token: string;
  path: string;
  url: string;
  active: boolean;
  created_at: string;
}

export interface ShareLinkResolved {
  document_id: number;
  title: string;
  role: DocRole;
  link_role: ShareLinkRole;
  collab_mode: boolean;
}
