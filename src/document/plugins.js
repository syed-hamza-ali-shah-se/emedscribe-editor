import { Extension } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { BLANK } from './values.js';

/** Marks every `***` typed or left in the text, so a missing answer is easy to see. */
export const BlankHighlight = Extension.create({
  name: 'blankHighlight',

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: new PluginKey('blankHighlight'),
        props: {
          decorations({ doc }) {
            const decorations = [];
            doc.descendants((node, pos) => {
              if (!node.isText) return;
              for (let at = node.text.indexOf(BLANK); at !== -1; at = node.text.indexOf(BLANK, at + BLANK.length)) {
                decorations.push(Decoration.inline(pos + at, pos + at + BLANK.length, { class: 'emeds-blank' }));
              }
            });
            return DecorationSet.create(doc, decorations);
          },
        },
      }),
    ];
  },
});

const markOf = node => node.marks.find(mark => mark.type.name === 'source');
const sourceOf = node => node.attrs.source || markOf(node)?.attrs;

/** Once someone edits a statement its source no longer vouches for it, so the source comes off. */
export const SourceGuard = Extension.create({
  name: 'sourceGuard',

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: new PluginKey('sourceGuard'),
        props: {
          decorations({ doc }) {
            const decorations = [];
            doc.descendants((node, pos) => {
              const { source } = node.attrs;
              if (!source) return;
              decorations.push(Decoration.node(pos, pos + node.nodeSize, {
                class: 'emeds-source', 'data-source-id': source.id, 'data-source-kind': source.kind,
              }));
            });
            return DecorationSet.create(doc, decorations);
          },
        },
        appendTransaction(transactions, _oldState, newState) {
          if (transactions.some(tr => tr.getMeta('history$'))) return null;
          const { tr } = newState;

          transactions.forEach((transaction, n) => {
            const toNow = (pos, step, bias) => transactions.slice(n + 1).reduce(
              (mapped, later) => later.mapping.map(mapped, bias),
              transaction.mapping.slice(step + 1).map(pos, bias),
            );
            transaction.mapping.maps.forEach((map, step) => {
              map.forEach((oldStart, oldEnd, newStart, newEnd) => {
                const edited = new Set();
                transaction.docs[step].nodesBetween(oldStart, oldEnd, node => {
                  const source = sourceOf(node);
                  if (source) edited.add(source.id);
                });
                if (!edited.size) return;
                const from = Math.max(0, toNow(newStart, step, -1) - 1);
                const to = Math.min(newState.doc.content.size, toNow(newEnd, step, 1) + 1);
                newState.doc.nodesBetween(from, to, (node, pos) => {
                  const source = sourceOf(node);
                  if (!source || !edited.has(source.id)) return;
                  if (node.attrs.source) tr.setNodeAttribute(pos, 'source', null);
                  else tr.removeMark(pos, pos + node.nodeSize, markOf(node).type);
                });
              });
            });
          });
          return tr.docChanged ? tr : null;
        },
      }),
    ];
  },
});
