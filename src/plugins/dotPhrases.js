// Dot-phrase autocomplete (§2.8), rebuilt on TipTap's Suggestion utility.
// Trigger '.' anywhere in the document; filtering matches the legacy
// useDotPhraseAutocomplete.js logic exactly. The dropdown is vanilla DOM so
// the package stays renderer-agnostic here (no Teleport/app context needed).
//
// Phrases are pure data rows: { id, triggers: ['.ros', ...], label, content }.
// Pass them as an array or a getter function (for reactive stores).

import { Extension } from '@tiptap/core';
import { PluginKey } from '@tiptap/pm/state';
import Suggestion from '@tiptap/suggestion';
import { textToInline } from '../core/doc.js';

/**
 * Legacy-compatible filter. `query` is the text typed after the '.' trigger
 * (Suggestion strips the char); triggers are stored WITH their leading dot.
 */
export function filterPhrases(phrases, query) {
  if (!phrases || !phrases.length) return [];
  const q = `.${query || ''}`.toLowerCase();
  return phrases.filter(dp =>
    (dp.triggers || []).some(t => t.toLowerCase().startsWith(q)) ||
    (dp.label && dp.label.toLowerCase().includes(q.slice(1)))
  );
}

function createDropdown() {
  const root = document.createElement('div');
  root.className = 'emeds-dot-dropdown';
  root.innerHTML = `
    <div class="emeds-dot-header">
      <span class="emeds-dot-title">Dot Phrases</span>
      <span class="emeds-dot-hint">↑↓ navigate · Enter select · Esc close</span>
    </div>
    <ul class="emeds-dot-list"></ul>
  `;
  return root;
}

export const DotPhrases = Extension.create({
  name: 'dotPhrases',

  addOptions() {
    return {
      phrases: () => [],
    };
  },

  addProseMirrorPlugins() {
    const getPhrases = () => {
      const p = this.options.phrases;
      const list = typeof p === 'function' ? p() : p;
      return list || [];
    };

    return [
      Suggestion({
        editor: this.editor,
        pluginKey: new PluginKey('dotPhrases'),
        char: '.',
        startOfLine: false,
        allowSpaces: false,
        allow: () => getPhrases().length > 0,
        items: ({ query }) => filterPhrases(getPhrases(), query),

        command: ({ editor, range, props }) => {
          const content = textToInline(props.content || '');
          editor.chain().focus().insertContentAt(range, content).run();
        },

        render: () => {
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
              const trigger = document.createElement('span');
              trigger.className = 'emeds-dot-trigger';
              trigger.textContent = (item.triggers && item.triggers[0]) || '.';
              const label = document.createElement('span');
              label.className = 'emeds-dot-label';
              label.textContent = item.label || (item.content || '').substring(0, 50);
              li.append(trigger, label);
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
        },
      }),
    ];
  },
});
