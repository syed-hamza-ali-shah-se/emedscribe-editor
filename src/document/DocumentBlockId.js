import { Plugin, PluginKey } from '@tiptap/pm/state';
import { BlockIdExtension } from '../schema/BlockIdExtension.js';

const BLOCKS = ['paragraph', 'heading', 'bulletList', 'orderedList', 'table', 'horizontalRule'];

/**
 * Block ids that stay with their text. Follow-ups match a note to its template by these ids, and an id that gets
 * lost counts as a block the doctor removed. TipTap loses them when a style is set on several lines at once and when
 * "## " turns a line into a heading, and Enter at the start of a line leaves the id on the empty line above.
 */
export const DocumentBlockId = BlockIdExtension.extend({
  addGlobalAttributes() {
    return this.parent().map(group => ({ ...group, types: BLOCKS }));
  },

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: new PluginKey('blockIdKeep'),
        appendTransaction: (transactions, oldState, newState) => {
          if (!transactions.some(tr => tr.docChanged)) return null;
          const { tr } = newState;
          const now = new Map();
          newState.doc.forEach((node, pos) => {
            const { blockId } = node.attrs;
            if (blockId && !now.has(blockId)) now.set(blockId, { node, pos });
          });
          const textWithoutOwnId = (pos, blockId) => {
            const node = newState.doc.nodeAt(pos);
            const isFree = !node?.attrs.blockId || node.attrs.blockId === blockId;
            return node?.isTextblock && isFree ? node.content : null;
          };

          oldState.doc.forEach((node, oldPos) => {
            const { blockId } = node.attrs;
            if (!blockId || !node.isTextblock || !node.content.size) return;
            const found = now.get(blockId);
            if (!found) {
              const pos = transactions.reduce((mapped, { mapping }) => mapping.map(mapped, -1), oldPos);
              if (textWithoutOwnId(pos, blockId)?.size) tr.setNodeAttribute(pos, 'blockId', blockId);
              return;
            }
            const next = found.pos + found.node.nodeSize;
            if (!found.node.content.size && textWithoutOwnId(next, blockId)?.eq(node.content)) {
              tr.setNodeAttribute(found.pos, 'blockId', null).setNodeAttribute(next, 'blockId', blockId);
            }
          });
          return tr.docChanged ? tr : null;
        },
      }),
      ...this.parent(),
    ];
  },
});
