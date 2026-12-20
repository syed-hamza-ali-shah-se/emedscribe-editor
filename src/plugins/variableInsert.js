// Template-mode variable insertion: typing `{{` or `/` opens a
// suggestion dropdown listing the known variable keys plus a "new variable…"
// entry. Selecting an item replaces the trigger text with a `variable` node
// (empty content — values only exist in notes, not templates).
//
// Known variables are pure data rows passed by the consuming app, as an array
// or a getter: strings ('chief_complaint') or objects
// ({ key, kind, options, default, label }).

import { Extension } from '@tiptap/core';
import { PluginKey } from '@tiptap/pm/state';
import Suggestion from '@tiptap/suggestion';
import { createSuggestionDropdown } from './suggestionDropdown.js';

/** Lowercases and squashes anything that isn't [a-z0-9_] so typed queries
 *  become valid template keys ("Chief Complaint" -> "chief_complaint"). */
export function sanitizeVariableKey(raw) {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

function normalizeVariable(entry) {
  if (typeof entry === 'string') return { key: entry };
  return entry && entry.key ? entry : null;
}

/**
 * Filters the known-variable list by the typed query (matched against key and
 * label, case-insensitive) and appends the "new variable…" item. Exported for
 * tests and for consumers that want to render their own dropdown.
 */
export function filterVariableItems(variables, query) {
  const list = (variables || []).map(normalizeVariable).filter(Boolean);
  const q = (query || '').toLowerCase();
  const matches = q
    ? list.filter(v =>
        v.key.toLowerCase().includes(q) ||
        (v.label && v.label.toLowerCase().includes(q)))
    : list;

  const items = matches.map(v => ({ ...v, isNew: false }));
  const newKey = sanitizeVariableKey(query);
  if (!newKey || !items.some(v => v.key === newKey)) {
    items.push({ key: newKey || 'new_variable', isNew: true });
  }
  return items;
}

function variableNodeFor(item, blank) {
  return {
    type: 'variable',
    attrs: {
      key: item.key,
      kind: item.kind || 'text',
      options: item.options || [],
      default: item.default || blank,
      label: item.label || null,
      ...(item.instruction ? { instruction: item.instruction } : {}),
    },
    content: [],
  };
}

// The dropdown mirrors the dot-phrase one (shared vanilla-DOM renderer).
function suggestionRenderer() {
  return createSuggestionDropdown({
    title: 'Insert Variable',
    extraClass: 'emeds-var-dropdown',
    renderItem: (li, item) => {
      const key = document.createElement('span');
      key.className = 'emeds-dot-trigger';
      key.textContent = item.isNew ? '+' : item.key;
      const label = document.createElement('span');
      label.className = 'emeds-dot-label';
      label.textContent = item.isNew
        ? `New variable "${item.key}"`
        : item.label || '';
      li.append(key, label);
    },
  });
}

export const VariableInsert = Extension.create({
  name: 'variableInsert',

  addOptions() {
    return {
      variables: () => [],
      blank: '', // the default of a field that has none
    };
  },

  addProseMirrorPlugins() {
    const getVariables = () => {
      const v = this.options.variables;
      const list = typeof v === 'function' ? v() : v;
      return list || [];
    };

    const command = ({ editor, range, props }) => {
      editor.chain().focus().insertContentAt(range, variableNodeFor(props, this.options.blank)).run();
    };

    // Two triggers, same behavior. Suggestion only fires when the trigger
    // follows whitespace/start-of-block, so dates like 07/17 stay quiet.
    return ['{{', '/'].map(char =>
      Suggestion({
        editor: this.editor,
        pluginKey: new PluginKey(`variableInsert${char === '/' ? 'Slash' : 'Braces'}`),
        char,
        startOfLine: false,
        allowSpaces: false,
        items: ({ query }) => filterVariableItems(getVariables(), query),
        command,
        render: suggestionRenderer,
      })
    );
  },
});
