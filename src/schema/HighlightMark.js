// Single-color highlight mark. Template authors flag important text; the
// mark rides through document construction like bold does, and the clipboard
// HTML serializer emits it as an inline background-color so it survives the
// paste into Word / Google Docs / rich EMR fields.

import { Mark, mergeAttributes } from '@tiptap/core';

export const HighlightMark = Mark.create({
  name: 'highlight',

  parseHTML() {
    return [
      { tag: 'mark' },
      {
        // Pasted content with an explicit background color becomes a
        // highlight instead of being stripped by the closed schema.
        tag: 'span',
        getAttrs: el => {
          const bg = el.style?.backgroundColor;
          return bg && bg !== 'transparent' && bg !== 'inherit' ? {} : false;
        },
      },
    ];
  },

  renderHTML({ HTMLAttributes }) {
    return ['mark', mergeAttributes({ class: 'emeds-highlight' }, HTMLAttributes), 0];
  },

  addCommands() {
    return {
      setHighlight: () => ({ commands }) => commands.setMark(this.name),
      unsetHighlight: () => ({ commands }) => commands.unsetMark(this.name),
      toggleHighlight: () => ({ commands }) => commands.toggleMark(this.name),
    };
  },

  addKeyboardShortcuts() {
    return {
      'Mod-Shift-h': () => this.editor.commands.toggleHighlight(),
    };
  },
});
