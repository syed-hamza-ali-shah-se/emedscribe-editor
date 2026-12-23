import { Plugin, PluginKey } from '@tiptap/pm/state';
import { BlockIdExtension } from '../schema/BlockIdExtension.js';
import { ADDED_BLOCKS, IDS_KEPT, isLoad, restoresDocument } from './transactions.js';

const BLOCKS = ['paragraph', 'heading', 'bulletList', 'orderedList', 'table', 'horizontalRule'];
const blockIdKeep = new PluginKey('blockIdKeep');

const idsOf = doc => doc.content.content.map(block => block.attrs.blockId);

function keysIn(block) {
  const keys = new Set();
  block.descendants(node => { if (node.type.name === 'variable') keys.add(node.attrs.key); });
  return keys;
}

/**
 * Adds which lines hold which field, `homes: key -> the ids of its lines`, and every id present at load, the doctor's
 * own earlier lines included, `loaded`.
 */
function withHomes(state, blocks) {
  const homes = new Map(state?.homes);
  const loaded = new Set(state?.loaded);
  blocks.forEach(block => {
    const { blockId } = block.attrs;
    if (!blockId) return;
    loaded.add(blockId);
    keysIn(block).forEach(key => homes.set(key, new Set(homes.get(key)).add(blockId)));
  });
  return { homes, loaded };
}

/**
 * Where each line is now: `{ id, index, kept, fields, text }` for every block that has some of it. `kept` are its own
 * fields that stayed in the document, `fields` also those that came back by paste, `text` the characters that stayed.
 */
function partsOf(oldDoc, newDoc, transactions, homes) {
  const oldIds = idsOf(oldDoc);
  const parts = new Map();
  const add = (id, index, what, count = 1) => {
    const key = `${id} ${index}`;
    if (!parts.has(key)) parts.set(key, { id, index, kept: 0, fields: 0, text: 0 });
    parts.get(key)[what] += count;
  };
  const indexNow = oldPos => {
    let pos = oldPos;
    for (const { mapping } of transactions) {
      const mapped = mapping.mapResult(pos);
      if (mapped.deleted) return null;
      ({ pos } = mapped);
    }
    return newDoc.resolve(pos).index(0);
  };

  oldDoc.forEach((block, start, i) => {
    let id = oldIds[i];
    const same = newDoc.content.content.indexOf(block);
    if (same !== -1) add(id, same, 'text', Infinity); // untouched, so it is all there
    oldDoc.nodesBetween(start, start + block.nodeSize, (node, pos) => {
      // A line that became a list item keeps its id there, and takes it along when it leaves the list.
      const { blockId } = node.attrs;
      if (node.isTextblock) id = blockId && !oldIds.includes(blockId) ? blockId : oldIds[i];
      if (!id) return;
      if (homes.get(node.attrs.key)?.has(id)) {
        const index = same === -1 ? indexNow(pos) : same;
        if (index !== null) add(id, index, 'kept');
      }
      for (let at = 0; same === -1 && at < (node.text?.length || 0); at += 1) {
        const index = indexNow(pos + at);
        if (index !== null) add(id, index, 'text');
      }
    });
  });
  newDoc.forEach((block, _pos, index) => {
    keysIn(block).forEach(key => homes.get(key)?.forEach(id => add(id, index, 'fields')));
  });
  return [...parts.values()];
}

/**
 * Block ids that stay with their text. Follow-ups match a note to its template by these ids, so the id goes to the
 * block with the most of the line's fields, also when they were cut and pasted, and without fields to the one with the
 * most of its text. Pasted fields don't take a block that still has text or the id of a line that was there at load,
 * the doctor's own earlier lines included: a follow-up would move that line to the field's place. Such a field does
 * not take its old line's id along; whether its value is refreshed at a follow-up is decided by the server.
 */
export const DocumentBlockId = BlockIdExtension.extend({
  addGlobalAttributes() {
    return this.parent().map(group => ({ ...group, types: BLOCKS }));
  },

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: blockIdKeep,
        state: {
          init: (_config, { doc }) => withHomes(null, doc),
          apply(tr, state) {
            if (isLoad(tr)) return withHomes(null, tr.doc);
            const added = tr.getMeta(ADDED_BLOCKS);
            return added ? withHomes(state, added) : state;
          },
        },
        appendTransaction: (transactions, oldState, newState) => {
          if (!transactions.some(tr => tr.docChanged) || transactions.some(tr => restoresDocument(tr) || tr.getMeta(IDS_KEPT))) return null;
          const { doc, tr } = newState;
          const ids = idsOf(doc);

          const owners = new Map();
          const owned = new Set();
          const tieOf = ({ id, index, fields, text }) => (fields ? Number(ids[index] === id) : text);
          const { homes, loaded } = blockIdKeep.getState(newState);
          const parts = partsOf(oldState.doc, doc, transactions, homes);
          const moved = new Set(parts.map(part => part.id));
          const loadedIn = index => [
            ...parts.filter(part => part.index === index && (part.kept || part.text)).map(part => part.id),
            ...(moved.has(ids[index]) ? [] : [ids[index]]), // a line with no text of its own, such as an empty one
          ].filter(id => loaded.has(id));
          const takenFrom = ({ id, index }) => loadedIn(index).some(other => other !== id);
          parts
            .sort((a, b) => b.kept - a.kept || b.fields - a.fields || tieOf(b) - tieOf(a) || 0)
            .forEach(part => {
              const { id, index } = part;
              if (owned.has(id) || owners.has(index) || (!part.kept && !part.text && takenFrom(part))) return;
              owners.set(index, id);
              owned.add(id);
            });

          // An id whose line is in another block now must not stay behind on what was typed or pasted there.
          const gone = new Set([...owned, ...parts.filter(part => part.kept || part.text).map(part => part.id)]);
          doc.forEach((_block, pos, index) => {
            const blockId = owners.get(index) ?? (gone.has(ids[index]) ? null : ids[index]);
            if (blockId !== ids[index]) tr.setNodeAttribute(pos, 'blockId', blockId);
          });
          return tr.docChanged ? tr : null;
        },
      }),
      ...this.parent(),
    ];
  },
});
