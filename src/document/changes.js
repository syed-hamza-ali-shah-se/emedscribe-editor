// Changes a chat proposes, applied when the doctor accepts them: fields, lines of text and the layout, addressed from
// outside.

import { closeHistory } from '@tiptap/pm/history';
import { findPlace, inlineContent, isTemplate, plainLines, textOf } from './places.js';
import { rowsOf, runSteps, undoStepsOf } from './steps.js';
import { FILL, IDS_KEPT, PREVIEW } from './transactions.js';

/**
 * @typedef {{ field: { key: string, index: number } } | { block: { id: string | null, index: number, path?: number[] } }} Place
 *   `field`: the `index`th field (from 0, in document order, tables and lists included) with this key.
 *   `block`: the top-level block with this blockId; by its top-level `index` only when `id` is null. With `path`, a line
 *   inside it: child numbers from the block down, `[row, cell, line]` in a table, `[item, line]` in a list.
 * @typedef {Place & { before: string, content: object[], source?: { id: string | null, kind: string } | null }} Change
 *   `before`: the place's text now, line breaks as `\n`. `content`: its new inline JSON, text and hardBreak nodes only,
 *   with their marks (a statement's `source` mark among them, in a text field or line). `source`: a field's own source
 *   after the change; none when left out. Not for a block.
 * @typedef {{ do: 'move' | 'remove' | 'insert' | 'heading', blocks: { id: string | null, index: number }[],
 *   after: { id: string | null, index: number } | null, content: object[] | null, before: string }} Step
 *   `blocks`: whole top-level blocks next to each other, in order; none for `insert`. By `id`; by the `index` they have
 *   when the step runs only when `id` is null. `after`: the block that moved or inserted ones go after, null for the
 *   start of the note. `content`: block JSON, of `insert` headings and paragraphs of text only, of `heading` the one
 *   heading whose text replaces the text of the one there. `before`: the text of `blocks` as it was before the whole
 *   call, one line per paragraph or heading, those in tables and lists too; not read for `insert`.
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

function run(editor, changes, steps, undoing) {
  const { state, view } = editor;
  if (!editor.isEditable || isTemplate(state.schema)) {
    const reason = 'not_editable';
    return { applied: false, failed: [...changes.map((_change, index) => ({ index, reason })), ...steps.map((_step, step) => ({ step, reason }))] };
  }
  const { tr } = state;
  const rows = rowsOf(tr.doc);
  let texts;
  let layout;
  // Fields are counted in document order, so their addresses hold only while no block has moved.
  if (undoing) {
    layout = runSteps(tr, steps, true, rows);
    texts = layout.failed.length ? { failed: [] } : replaceTexts(tr, changes, true);
  } else {
    texts = replaceTexts(tr, changes, false);
    layout = runSteps(tr, steps, false, rows);
  }
  const failed = [...texts.failed, ...layout.failed];
  if (failed.length) return { applied: false, failed };
  const undoSteps = undoStepsOf(tr.doc, layout.inverses);
  if (tr.docChanged) {
    // Its own step: not joined to what the doctor did just before, or does just after.
    view.dispatch(closeHistory(tr.setMeta(FILL, true).setMeta(IDS_KEPT, true).setMeta(PREVIEW, null)));
    view.dispatch(closeHistory(view.state.tr));
  }
  return { applied: true, undo: texts.undo, ...(steps.length ? { undoSteps } : {}) };
}

/**
 * Applies `changes` (see Change), then the layout `steps` (see Step) in their order, as one step, which one Undo takes back, or none of them: every place must exist, be a
 * field or a line of text only, read `before` now and be able to hold the new content. New sources stay on; text without
 * a source mark has none. A place that would stay as it is is left alone, and with nothing to change there is no Undo
 * step. Returns `{ applied: true, undo, undoSteps }`, what undoChanges takes to put the note back (`undoSteps` only when
 * `steps` were given), or `{ applied: false, failed }`: `{ index, reason }` for each of `changes` that fails and
 * `{ step, reason }` for the first of `steps` that does, `reason` a Failure.
 */
export const applyChanges = (editor, changes, steps) => run(editor, changes, steps ?? [], false);

/**
 * Puts back what applyChanges changed, as a step of its own. As applyChanges, but the steps run first, and content is
 * taken as it was stored: any block, and a dropdown's text that its menu would not write.
 */
export const undoChanges = (editor, undo, undoSteps) => run(editor, undo, undoSteps ?? [], true);
