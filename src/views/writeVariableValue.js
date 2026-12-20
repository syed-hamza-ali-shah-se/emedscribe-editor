import { textToInline } from '../core/doc.js';

/** Replaces a variable node's text content with `next`, as one undoable step. */
export function writeVariableValue(editor, getPos, next) {
  const pos = getPos();
  if (typeof pos !== 'number') return;
  const { state, view } = editor;
  const node = state.doc.nodeAt(pos);
  if (!node || node.type.name !== 'variable') return;

  const start = pos + 1;
  const end = pos + node.nodeSize - 1;
  const tr = state.tr;
  if (next) {
    // '\n' in a value becomes a real hardBreak (never a literal newline in a
    // text node — DOM re-parsing collapses those to spaces).
    tr.replaceWith(start, end, textToInline(next).map(n =>
      n.type === 'hardBreak'
        ? state.schema.nodes.hardBreak.create()
        : state.schema.text(n.text)
    ));
  } else if (end > start) {
    tr.delete(start, end);
  }
  view.dispatch(tr);
}
