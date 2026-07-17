// Every top-level block carries a stable `blockId` uuid (§2.3). This extension
// declares the attribute on paragraphs and keeps it well-formed while editing:
//   - splitting a paragraph (Enter) does NOT copy the id (keepOnSplit: false);
//   - any block without an id — new paragraph, pasted content — gets a fresh
//     uuid via appendTransaction;
//   - duplicated ids (paste of an existing block) are deduped: the first
//     occurrence keeps the id, later ones get fresh uuids.

import { Extension } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { newBlockId } from '../core/doc.js';

export const BlockIdExtension = Extension.create({
  name: 'blockId',

  addGlobalAttributes() {
    return [
      {
        types: ['paragraph'],
        attributes: {
          blockId: {
            default: null,
            keepOnSplit: false,
            parseHTML: el => el.getAttribute('data-block-id'),
            renderHTML: attrs =>
              attrs.blockId ? { 'data-block-id': attrs.blockId } : {},
          },
        },
      },
    ];
  },

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: new PluginKey('blockIdEnsure'),
        appendTransaction: (transactions, _oldState, newState) => {
          if (!transactions.some(tr => tr.docChanged)) return null;
          let tr = null;
          const seen = new Set();
          newState.doc.forEach((node, pos) => {
            if (!('blockId' in node.attrs)) return;
            const id = node.attrs.blockId;
            if (!id || seen.has(id)) {
              if (!tr) tr = newState.tr;
              tr.setNodeMarkup(pos, undefined, { ...node.attrs, blockId: newBlockId() });
            } else {
              seen.add(id);
            }
          });
          return tr;
        },
      }),
    ];
  },
});
