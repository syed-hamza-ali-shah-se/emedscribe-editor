// Template-mode editor factory (§2.11). Same schema as the note editor —
// documents written here ARE templates.content_json — but variable nodes are
// atomic key/label chips with an inspector instead of value editors, and the
// note-editing plugins (tab navigation, dot phrases) are replaced by the
// `{{`/`/` variable-insert suggestion.

import { Editor, VueNodeViewRenderer } from '@tiptap/vue-3';
import StarterKit from '@tiptap/starter-kit';
import { VariableNode } from './schema/VariableNode.js';
import { HighlightMark } from './schema/HighlightMark.js';
import { BlockIdExtension } from './schema/BlockIdExtension.js';
import { VariableInsert } from './plugins/variableInsert.js';
import VariableChipView from './views/VariableChipView.vue';
import { normalizeNewlines } from './core/doc.js';

// atom: chips are selected/deleted as a unit; template variables carry no
// text content, so nothing is lost by making the node opaque here.
export const TemplateVariableNode = VariableNode.extend({
  atom: true,

  addNodeView() {
    return VueNodeViewRenderer(VariableChipView);
  },
});

export function templateEditorExtensions({ variables = () => [] } = {}) {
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
    TemplateVariableNode,
    HighlightMark,
    BlockIdExtension,
    VariableInsert.configure({ variables }),
  ];
}

/**
 * Creates a template editor instance. `content` is the template's TipTap JSON
 * (templates.content_json; null starts an empty template); `variables` is an
 * array or getter of known variable rows ({ key, kind?, options?, default?,
 * label? } or plain key strings) for the insert suggestion. Any other TipTap
 * Editor option passes straight through.
 */
export function createTemplateEditor({ content = null, variables = () => [], ...editorOptions } = {}) {
  return new Editor({
    content: normalizeNewlines(content),
    extensions: templateEditorExtensions({ variables }),
    ...editorOptions,
  });
}
