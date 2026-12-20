import { TextSelection } from '@tiptap/pm/state';

/** Back to the text, with the cursor right after the field: left selected, the next key would replace it. */
export function focusAfterVariable({ view }, getPos) {
  const { doc, tr } = view.state;
  const pos = getPos();
  view.dispatch(tr.setSelection(TextSelection.create(doc, pos + doc.nodeAt(pos).nodeSize)));
  view.focus();
}
