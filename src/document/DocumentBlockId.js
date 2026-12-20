import { Plugin, PluginKey } from '@tiptap/pm/state';
import { BlockIdExtension } from '../schema/BlockIdExtension.js';
import { restoresDocument } from './transactions.js';

const BLOCKS = ['paragraph', 'heading', 'bulletList', 'orderedList', 'table', 'horizontalRule'];

const idsOf = doc => doc.content.content.map(block => block.attrs.blockId);

/** The larger part of a line is the one with more of its fields or, when neither has any, more of its text. */
const isLarger = (part, other) =>
  (part.fields || other.fields ? part.fields > other.fields : part.text > other.text);

/** Where each old line is now: `{ id, index, fields, text }` for every block that holds some of it. */
function partsOf(oldDoc, newDoc, transactions) {
  const oldIds = idsOf(oldDoc);
  const parts = new Map();
  const add = (id, oldPos, what) => {
    let pos = oldPos;
    for (const { mapping } of transactions) {
      const mapped = mapping.mapResult(pos);
      if (mapped.deleted) return;
      ({ pos } = mapped);
    }
    const index = newDoc.resolve(pos).index(0);
    const key = `${id} ${index}`;
    if (!parts.has(key)) parts.set(key, { id, index, fields: 0, text: 0 });
    parts.get(key)[what] += 1;
  };

  oldDoc.forEach((block, start, i) => {
    let id = oldIds[i];
    const index = newDoc.content.content.indexOf(block);
    if (index !== -1) {
      parts.set(`${id} ${index}`, { id, index, fields: Infinity, text: 0 }); // untouched, so it is all there
      return;
    }
    oldDoc.nodesBetween(start, start + block.nodeSize, (node, pos) => {
      // A line that became a list item keeps its id there, and takes it along when it leaves the list.
      const { blockId } = node.attrs;
      if (node.isTextblock) id = blockId && !oldIds.includes(blockId) ? blockId : oldIds[i];
      if (!id) return;
      if (node.type.name === 'variable') add(id, pos, 'fields');
      for (let at = 0; at < (node.text?.length || 0); at += 1) add(id, pos + at, 'text');
    });
  });
  return [...parts.values()];
}

/**
 * Block ids that stay with their text. Follow-ups match a note to its template by these ids: a field in a line that
 * lost its id is taken for the doctor's own text and keeps its old value. So when a line is split, its id goes to the
 * larger part, and when lines are joined, the id of the larger one stays. The first wins a tie.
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
          if (transactions.some(restoresDocument)) return null;
          const { doc, tr } = newState;
          const ids = idsOf(doc);
          if (String(ids) === String(idsOf(oldState.doc))) return null;

          const largest = new Map();
          for (const part of partsOf(oldState.doc, doc, transactions)) {
            if (!largest.has(part.id) || isLarger(part, largest.get(part.id))) largest.set(part.id, part);
          }
          const owners = new Map();
          for (const part of largest.values()) {
            if (!owners.has(part.index) || isLarger(part, owners.get(part.index))) owners.set(part.index, part);
          }
          const owned = new Set([...owners.values()].map(({ id }) => id));

          doc.forEach((_block, pos, index) => {
            const blockId = owners.get(index)?.id ?? (owned.has(ids[index]) ? null : ids[index]);
            if (blockId !== ids[index]) tr.setNodeAttribute(pos, 'blockId', blockId);
          });
          return tr.docChanged ? tr : null;
        },
      }),
      ...this.parent(),
    ];
  },
});
