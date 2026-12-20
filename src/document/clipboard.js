import { Extension } from '@tiptap/core';
import { DOMSerializer } from '@tiptap/pm/model';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { fieldText, linesOf } from './output.js';

/** The only paragraph or heading a selection touches: its text is copied without the bullet or table around it. */
function onlyTextblock(content) {
  let nodes = content;
  while (nodes.childCount === 1) {
    if (nodes.firstChild.isTextblock) return nodes.firstChild;
    nodes = nodes.firstChild.content;
  }
  return null;
}

/** Ctrl+C: a blank field is copied as `***`, and is a blank field again when pasted into the editor. */
export const DocumentClipboard = Extension.create({
  name: 'documentClipboard',

  addProseMirrorPlugins() {
    const { nodes, marks } = DOMSerializer.fromSchema(this.editor.schema);
    const variable = node => {
      const spec = nodes.variable(node);
      if (node.textContent.trim()) return spec;
      const [tag, attrs] = spec;
      return [tag, { ...attrs, 'data-variable-blank': 'true' }, fieldText(node.toJSON())];
    };

    return [
      new Plugin({
        key: new PluginKey('documentClipboard'),
        props: {
          clipboardSerializer: new DOMSerializer({ ...nodes, variable }, marks),
          clipboardTextSerializer: ({ content }) => {
            const block = onlyTextblock(content);
            const copied = block ? [{ ...block.toJSON(), type: 'paragraph' }] : content.toJSON() || [];
            return linesOf(copied).join('\n').replace(/^\n/, '');
          },
        },
      }),
    ];
  },
});
