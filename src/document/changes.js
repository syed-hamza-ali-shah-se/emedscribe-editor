// Changes a chat proposes, applied when the doctor accepts them: fields and lines of text, addressed from outside.

import { closeHistory } from '@tiptap/pm/history';
import { findPlace, inlineContent, isTemplate, plainLines, textOf } from './places.js';
import { FILL, IDS_KEPT } from './transactions.js';

/**
 * @typedef {{ field: { key: string, index: number } } | { block: { id: string | null, index: number, path?: number[] } }} Place
 *   `field`: the `index`th field (from 0, in document order, tables and lists included) with this key.
 *   `block`: the top-level block with this blockId; by its top-level `index` only when `id` is null. With `path`, a line
 *   inside it: child numbers from the block down, `[row, cell, line]` in a table, `[item, line]` in a list.
 * @typedef {Place & { before: string, content: object[], source?: { id: string | null, kind: string } | null }} Change
 *   `before`: the place's text now, line breaks as `\n`. `content`: its new inline JSON, text and hardBreak nodes only,
 *   with their marks (a statement's `source` mark among them, in a text field or line). `source`: a field's own source
 *   after the change; none when left out. Not for a block.
 * @typedef {'not_editable' | 'missing' | 'changed' | 'not_a_place' | 'invalid' | 'duplicate'} Failure
 *   `missing` and `changed`: the note changed there since the proposal. `not_editable`: also a template. The others
 *   never apply.
 */

const sameSource = (a, b) => (a?.id ?? null) === (b?.id ?? null) && (a?.kind ?? null) === (b?.kind ?? null);

/** The change that puts a place back as it is now: its content, marks and source. */
const undoOf = (change, node, after) => ({
  ...(change.field ? { field: change.field, source: node.attrs.source ?? null } : { block: change.block }),
  before: after,
  content: node.content.toJSON() || [],
});

/** Writes `changes` into `tr`, or nothing when one fails: `{ failed, undo }`. */
function replaceTexts(tr, changes, undoing) {
  const { doc } = tr;
  const failed = [];
  const targets = [];
  const taken = new Set();
  changes.forEach((change, index) => {
    const found = change && typeof change === 'object' ? findPlace(doc, change) : 'invalid';
    const content = typeof found === 'object' && inlineContent(doc.type.schema, found.node, change.content, undoing);
    let reason = typeof found === 'string' ? found : null;
    if (!reason && taken.has(found.pos)) reason = 'duplicate';
    else if (!reason && plainLines(textOf(found.node)) !== plainLines(change.before)) reason = 'changed';
    else if (!reason && !content) reason = 'invalid';
    if (reason) failed.push({ index, reason });
    else {
      taken.add(found.pos);
      targets.push({ ...found, change, content });
    }
  });
  if (failed.length) return { failed, undo: [] };

  const undo = [];
  const unchanged = ({ node, change, content }) => node.content.eq(content) && (!change.field || sameSource(node.attrs.source, change.source));
  targets.filter(target => !unchanged(target)).sort((a, b) => b.pos - a.pos).forEach(({ pos, node, change, content }) => {
    tr.replaceWith(pos + 1, pos + node.nodeSize - 1, content);
    if (change.field) tr.setNodeAttribute(pos, 'source', change.source ?? null);
    undo.push({ at: changes.indexOf(change), change: undoOf(change, node, textOf(tr.doc.nodeAt(pos))) });
  });
  return { failed, undo: undo.sort((a, b) => a.at - b.at).map(({ change }) => change) };
}

function run(editor, changes, undoing) {
  const { state, view } = editor;
  if (!editor.isEditable || isTemplate(state.schema)) {
    return { applied: false, failed: changes.map((_change, index) => ({ index, reason: 'not_editable' })) };
  }
  const { tr } = state;
  const { failed, undo } = replaceTexts(tr, changes, undoing);
  if (failed.length) return { applied: false, failed };
  if (tr.docChanged) {
    // Its own step: not joined to what the doctor did just before, or does just after.
    view.dispatch(closeHistory(tr.setMeta(FILL, true).setMeta(IDS_KEPT, true)));
    view.dispatch(closeHistory(view.state.tr));
  }
  return { applied: true, undo };
}

/**
 * Applies `changes` (see Change) as one step, which one Undo takes back, or none of them: every place must exist, be a
 * field or a line of text only, read `before` now and be able to hold the new content. New sources stay on; text without
 * a source mark has none. A place that would stay as it is is left alone, and with nothing to change there is no Undo
 * step. Returns `{ applied: true, undo }`, where `undo` are the changes that put the changed places back as they were
 * (see undoChanges), or `{ applied: false, failed: [{ index, reason }] }`, `index` into `changes`, `reason` a Failure.
 */
export const applyChanges = (editor, changes) => run(editor, changes, false);

/** Puts back what applyChanges changed, as a step of its own. As applyChanges, but the content is taken as it was stored. */
export const undoChanges = (editor, undo) => run(editor, undo, true);
