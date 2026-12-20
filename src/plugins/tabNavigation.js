// Tab / Shift-Tab jump between unfilled slots: `***` wildcards in text
// and empty variable nodes. The target is selected so the user types over it.

import { Extension } from '@tiptap/core';
import { TextSelection, NodeSelection } from '@tiptap/pm/state';

const BLANK = '***';

function collectTargets(doc, insideFields) {
  const targets = [];
  const addBlanks = (text, pos) => {
    for (let at = text.indexOf(BLANK); at !== -1; at = text.indexOf(BLANK, at + BLANK.length)) {
      targets.push({ from: pos + at, to: pos + at + BLANK.length, kind: 'blank' });
    }
  };
  doc.descendants((node, pos) => {
    if (node.type.name === 'variable') {
      if (!node.textContent.trim()) {
        targets.push({ from: pos, to: pos + node.nodeSize, kind: node.attrs.kind });
        return false;
      }
      if (!insideFields) {
        // the node is the slot; one holding only the server's `***` is still unfilled
        if (node.textContent.trim() === BLANK) {
          if (node.attrs.kind === 'text') return true;
          targets.push({ from: pos, to: pos + node.nodeSize, kind: node.attrs.kind });
        }
        return false;
      }
      if (node.attrs.kind === 'text') return true;
      if (node.textContent.includes(BLANK)) {
        targets.push({ from: pos, to: pos + node.nodeSize, kind: node.attrs.kind });
      }
      return false;
    }
    if (node.isText) addBlanks(node.text, pos);
    return true;
  });
  return targets.sort((a, b) => a.from - b.from);
}

function selectTarget(view, target) {
  const { state } = view;
  let selection;
  if (target.kind === 'blank') {
    selection = TextSelection.create(state.doc, target.from, target.to);
  } else if (target.kind === 'text') {
    // caret inside the (empty) variable so typing fills it in place
    selection = TextSelection.create(state.doc, target.from + 1);
  } else {
    selection = NodeSelection.create(state.doc, target.from);
  }
  view.dispatch(state.tr.setSelection(selection).scrollIntoView());
  return true;
}

/**
 * Selects the next (or previous) unfilled slot; false when there is none. `insideFields` also stops at fields
 * whose value holds `***`.
 */
export function goToBlank(editor, backwards = false, { insideFields = false } = {}) {
  const { state, view } = editor;
  const targets = collectTargets(state.doc, insideFields);
  if (!targets.length) return false;

  const { from, to } = state.selection;
  const next = backwards
    ? [...targets].reverse().find(t => t.to <= from) || targets[targets.length - 1]
    : targets.find(t => t.from >= to) || targets[0];
  return selectTarget(view, next);
}

export const TabNavigation = Extension.create({
  name: 'tabNavigation',

  addOptions() {
    return { insideFields: false };
  },

  addKeyboardShortcuts() {
    return {
      Tab: () => goToBlank(this.editor, false, this.options),
      'Shift-Tab': () => goToBlank(this.editor, true, this.options),
    };
  },
});
