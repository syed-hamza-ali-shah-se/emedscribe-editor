// Tab / Shift-Tab jump between unfilled slots: `***` wildcards in text
// and empty variable nodes. The target is selected so the user types over it.

import { Extension } from '@tiptap/core';
import { TextSelection, NodeSelection } from '@tiptap/pm/state';

const BLANK = '***';

function collectTargets(doc) {
  const targets = [];
  doc.descendants((node, pos) => {
    if (node.type.name === 'variable') {
      if (!node.textContent.trim()) {
        targets.push({ from: pos, to: pos + node.nodeSize, kind: node.attrs.kind });
      }
      return false; // don't scan for *** inside variables; the node is the slot
    }
    if (node.isText && node.text) {
      let idx = node.text.indexOf(BLANK);
      while (idx !== -1) {
        targets.push({ from: pos + idx, to: pos + idx + BLANK.length, kind: 'blank' });
        idx = node.text.indexOf(BLANK, idx + BLANK.length);
      }
    }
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

/** Selects the next (or previous) unfilled slot; false when there is none. */
export function goToBlank(editor, backwards = false) {
  const { state, view } = editor;
  const targets = collectTargets(state.doc);
  if (!targets.length) return false;

  const { from, to } = state.selection;
  const next = backwards
    ? [...targets].reverse().find(t => t.to <= from) || targets[targets.length - 1]
    : targets.find(t => t.from >= to) || targets[0];
  return selectTarget(view, next);
}

export const TabNavigation = Extension.create({
  name: 'tabNavigation',

  addKeyboardShortcuts() {
    return {
      Tab: () => goToBlank(this.editor),
      'Shift-Tab': () => goToBlank(this.editor, true),
    };
  },
});
