import { Extension } from '@tiptap/core';
import { yCursorPlugin } from '@tiptap/y-tiptap';
import type { Awareness } from 'y-protocols/awareness';

export interface CursorUserInfo {
  id?: number;
  name: string;
  color: string;
}

export interface CollaborationCursorOptions {
  awareness: Awareness | null;
  user: CursorUserInfo;
  enabled: boolean;
}

function buildCursorElement(user: { name: string; color: string }): HTMLElement {
  const caret = document.createElement('span');
  caret.classList.add('collaboration-cursor__caret');
  caret.setAttribute('style', `border-color: ${user.color};`);

  const label = document.createElement('div');
  label.classList.add('collaboration-cursor__label');
  label.setAttribute('style', `background-color: ${user.color};`);
  label.textContent = user.name || 'Collaborator';

  caret.appendChild(label);
  return caret;
}

function buildSelectionAttrs(user: { name: string; color: string }) {
  return {
    style: `background-color: ${user.color}2e;`,
    class: 'collaboration-cursor__selection',
  };
}

export const CollaborationCursorExtension = Extension.create<CollaborationCursorOptions>({
  name: 'collaborationCursor',

  addOptions() {
    return {
      awareness: null,
      user: { name: 'Collaborator', color: '#2563eb' },
      enabled: false,
    };
  },

  addProseMirrorPlugins() {
    const { awareness, user, enabled } = this.options;
    if (!enabled || !awareness) return [];

    awareness.setLocalStateField('user', user);

    return [
      yCursorPlugin(awareness, {
        cursorBuilder: buildCursorElement,
        selectionBuilder: buildSelectionAttrs,
      }),
    ];
  },
});
