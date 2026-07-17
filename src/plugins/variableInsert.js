// Template-mode variable insertion (§2.11): typing `{{` or `/` opens a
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

function variableNodeFor(item) {
  return {
    type: 'variable',
    attrs: {
      key: item.key,
      kind: item.kind || 'text',
      options: item.options || [],
      default: item.default || '',
      label: item.label || null,
    },
    content: [],
  };
}

function createDropdown() {
  const root = document.createElement('div');
  root.className = 'emeds-dot-dropdown emeds-var-dropdown';
  root.innerHTML = `
    <div class="emeds-dot-header">
      <span class="emeds-dot-title">Insert Variable</span>
      <span class="emeds-dot-hint">↑↓ navigate · Enter select · Esc close</span>
    </div>
    <ul class="emeds-dot-list"></ul>
  `;
  return root;
}

// The dropdown mirrors the dot-phrase one (vanilla DOM, appended to <body>)
// so the package stays renderer-agnostic.
function suggestionRenderer() {
  let root = null;
  let listEl = null;
  let items = [];
  let selectedIndex = 0;
  let commandFn = null;

  const renderItems = () => {
    if (!listEl) return;
    listEl.innerHTML = '';
    items.forEach((item, index) => {
      const li = document.createElement('li');
      li.className = 'emeds-dot-item' + (index === selectedIndex ? ' is-active' : '');
      const key = document.createElement('span');
      key.className = 'emeds-dot-trigger';
      key.textContent = item.isNew ? '+' : item.key;
      const label = document.createElement('span');
      label.className = 'emeds-dot-label';
      label.textContent = item.isNew
        ? `New variable "${item.key}"`
        : item.label || '';
      li.append(key, label);
      li.addEventListener('mousedown', e => {
        e.preventDefault();
        commandFn?.(item);
      });
      li.addEventListener('mouseenter', () => {
        selectedIndex = index;
        renderItems();
      });
      listEl.appendChild(li);
      if (index === selectedIndex) li.scrollIntoView?.({ block: 'nearest' });
    });
  };

  const position = clientRect => {
    const rect = clientRect?.();
    if (!rect || !root) return;
    root.style.position = 'fixed';
    root.style.zIndex = '9999';
    root.style.left = `${Math.max(8, Math.min(rect.left, window.innerWidth - 300))}px`;
    root.style.top = `${rect.bottom + 4}px`;
  };

  const update = props => {
    items = props.items || [];
    commandFn = props.command;
    if (selectedIndex >= items.length) selectedIndex = 0;
    if (root) root.style.display = items.length ? '' : 'none';
    renderItems();
    position(props.clientRect);
  };

  return {
    onStart: props => {
      root = createDropdown();
      listEl = root.querySelector('.emeds-dot-list');
      selectedIndex = 0;
      document.body.appendChild(root);
      update(props);
    },
    onUpdate: update,
    onKeyDown: ({ event }) => {
      if (!items.length) return false;
      if (event.key === 'ArrowDown') {
        selectedIndex = (selectedIndex + 1) % items.length;
        renderItems();
        return true;
      }
      if (event.key === 'ArrowUp') {
        selectedIndex = (selectedIndex - 1 + items.length) % items.length;
        renderItems();
        return true;
      }
      if (event.key === 'Enter') {
        commandFn?.(items[selectedIndex]);
        return true;
      }
      if (event.key === 'Escape') {
        if (root) root.style.display = 'none';
        return true;
      }
      return false;
    },
    onExit: () => {
      root?.remove();
      root = null;
      listEl = null;
      items = [];
      commandFn = null;
    },
  };
}

export const VariableInsert = Extension.create({
  name: 'variableInsert',

  addOptions() {
    return {
      variables: () => [],
    };
  },

  addProseMirrorPlugins() {
    const getVariables = () => {
      const v = this.options.variables;
      const list = typeof v === 'function' ? v() : v;
      return list || [];
    };

    const command = ({ editor, range, props }) => {
      editor.chain().focus().insertContentAt(range, variableNodeFor(props)).run();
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
