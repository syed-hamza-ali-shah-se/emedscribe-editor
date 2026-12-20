// Editor factories. The note schema is deliberately small: doc,
// paragraph, text, hardBreak, bold — plus variable nodes, blockIds, tab
// navigation and dot phrases. Everything StarterKit adds beyond that is
// disabled so pasted content can't smuggle in structures the backend and the
// serializers don't understand.

import { Editor } from '@tiptap/vue-3';
import StarterKit from '@tiptap/starter-kit';
import { VariableNode } from './schema/VariableNode.js';
import { HighlightMark } from './schema/HighlightMark.js';
import { BlockIdExtension } from './schema/BlockIdExtension.js';
import { TabNavigation } from './plugins/tabNavigation.js';
import { DotPhrases } from './plugins/dotPhrases.js';
import { normalizeNewlines } from './core/doc.js';

export function noteEditorExtensions({ phrases = () => [] } = {}) {
  return [
    StarterKit.configure({
      heading: false,
      bulletList: false,
      orderedList: false,
      listItem: false,
      blockquote: false,
      codeBlock: false,
      code: false,
      horizontalRule: false,
      italic: false,
      strike: false,
    }),
    VariableNode.configure({ blank: '***' }), // the server's unfilled marker: a dropdown choice replaces it
    HighlightMark,
    BlockIdExtension,
    TabNavigation,
    DotPhrases.configure({ phrases }),
  ];
}

/**
 * Creates a note editor instance. `content` is a TipTap JSON document (a note's
 * note_document, built by the backend); `phrases` is an array or getter of
 * dot-phrase rows. Any other TipTap Editor option (onUpdate, editable,
 * editorProps, ...) passes straight through.
 */
export function createNoteEditor({ content = null, phrases = () => [], ...editorOptions } = {}) {
  return new Editor({
    // Older saved documents store multi-line values as literal '\n' in text
    // nodes; normalize them to hardBreaks so they survive editing.
    content: normalizeNewlines(content),
    extensions: noteEditorExtensions({ phrases }),
    ...editorOptions,
  });
}
