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
import { createSuggestionDropdown } from './suggestionDropdown.js';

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

        render: () =>
          createSuggestionDropdown({
            title: 'Dot Phrases',
            renderItem: (li, item) => {
              const trigger = document.createElement('span');
              trigger.className = 'emeds-dot-trigger';
              trigger.textContent = (item.triggers && item.triggers[0]) || '.';
              const label = document.createElement('span');
              label.className = 'emeds-dot-label';
              label.textContent = item.label || (item.content || '').substring(0, 50);
              li.append(trigger, label);
            },
          }),
      }),
    ];
  },
});
