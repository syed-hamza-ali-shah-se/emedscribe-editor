// Changes a chat proposes, applied when the doctor accepts them: fields, lines of text and the layout, addressed from
// outside.

import { closeHistory } from '@tiptap/pm/history';
import { findPlace, guardsOf, inlineContent, isTemplate, misfit, textOf } from './places.js';
import { clearPreview } from './preview.js';
import { rowsOf, runSteps, undoStepsOf } from './steps.js';
import { FILL, IDS_KEPT, PREVIEW } from './transactions.js';
import { sameSource } from './values.js';

/**
 * @typedef {{ field: { key: string, index: number } } | { block: { id: string | null, index: number, path?: number[] } }} Place
 *   `field`: the `index`th field (from 0, in document order, tables and lists included) with this key.
 *   `block`: the top-level block with this blockId; by its top-level `index` only when `id` is null. With `path`, a line
 *   inside it: child numbers from the block down, `[row, cell, line]` in a table, `[item, line]` in a list.
 * @typedef {Place & { before: string, block_before?: string, count?: number, in?: string, content: object[],
 *   source?: { id: string | null, kind: string } | null }} Change
 *   `before`: the place's text now, line breaks as `\n`. `block_before`, needed with a `path` and for a field that isn't
 *   free text: blocksText of the top-level block it is in now. `count` and `in`, needed for a field that isn't free
 *   text: how many fields with its key the note has now, and the blockId of that block. `content`: the new inline JSON,
 *   text and hardBreak nodes only, with their marks (none in a field that isn't free text). `source`: a field's own
 *   source after the change; none when left out.
 * @typedef {{ id: string, index: number }} Address A top-level block, by its blockId; `index` is not read.
 * @typedef {{ do: 'move' | 'remove' | 'insert' | 'heading', blocks: Address[], after: Address | null,
 *   content: object[] | null, before: string, next?: string | null, after_next?: string | null }} Step
 *   `blocks`: whole blocks next to each other, in order; none for `insert`. `after`: the block that moved or inserted
 *   ones go after, null for the start of the note. `content`: block JSON, of `insert` headings and paragraphs of text
 *   only, of `heading` the one heading whose text replaces the text there. `before`: blocksText of `blocks` as they were
 *   before the whole call; not read for `insert`. As the note is when the step runs: `next`, for `move` and `remove`, the
 *   id of the block that follows `blocks`; `after_next`, for `move` and `insert`, of the one that follows `after` (the
 *   first block when `after` is null); null when none does. Neither may name a blank line: `blocks` and `after` take in
 *   the blank lines that follow.
 * @typedef {'not_editable' | 'missing' | 'changed' | 'not_a_place' | 'invalid' | 'duplicate' | 'no_ids'} Failure
 *   `missing` and `changed`: the note changed there since the proposal. `not_editable`: also a template. `no_ids`: a step
 *   or a field that isn't free text, in a note whose blocks don't each have an id of their own. The others never apply.
 */

/** The change that puts a place back as it was, `after` being the note now. */
const undoOf = (after, { change, node, top }, pos) => ({
  ...(change.field ? { field: change.field, source: node.attrs.source ?? null } : { block: change.block }),
  before: textOf(after.nodeAt(pos)),
  ...guardsOf(after, change, { node, top }),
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
    reason ??= misfit(doc, change, found) ?? (content ? null : 'invalid');
    if (reason) failed.push({ index, reason });
    else {
      taken.add(found.pos);
      targets.push({ ...found, change, content });
    }
  });
  if (failed.length) return { failed, undo: [] };

  const unchanged = ({ node, change, content }) => node.content.eq(content) && (!change.field || sameSource(node.attrs.source, change.source));
  const start = tr.steps.length;
  const changed = targets.filter(target => !unchanged(target));
  [...changed].sort((a, b) => b.pos - a.pos).forEach(({ pos, node, change, content }) => {
    tr.replaceWith(pos + 1, pos + node.nodeSize - 1, content);
    if (change.field) tr.setNodeAttribute(pos, 'source', change.source ?? null);
  });
  const mapping = tr.mapping.slice(start);
  return { failed, undo: changed.map(target => undoOf(tr.doc, target, mapping.map(target.pos, -1))) };
}

/** `{ failed }`, or the transaction that makes the change: `{ tr, undo, undoSteps }`. */
function prepare({ state, isEditable }, changes, steps, undoing) {
  if (!Array.isArray(changes) || !Array.isArray(steps)) {
    const reason = 'invalid';
    return { failed: [...(Array.isArray(changes) ? [] : [{ index: 0, reason }]), ...(Array.isArray(steps) ? [] : [{ step: 0, reason }])] };
  }
  if (!isEditable || isTemplate(state.schema)) {
    const reason = 'not_editable';
    return { failed: [...changes.map((_change, index) => ({ index, reason })), ...steps.map((_step, step) => ({ step, reason }))] };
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
  return failed.length ? { failed } : { tr, undo: texts.undo, undoSteps: undoStepsOf(tr.doc, layout.inverses) };
}

function run(editor, changes, steps, undoing) {
  const { view } = editor;
  const { failed, tr, undo, undoSteps } = prepare(editor, changes, steps, undoing);
  if (failed) return { applied: false, failed };
  if (tr.docChanged) {
    // Its own step: not joined to what the doctor did just before, or does just after.
    view.dispatch(closeHistory(tr.setMeta(FILL, true).setMeta(IDS_KEPT, true).setMeta(PREVIEW, null)));
    view.dispatch(closeHistory(view.state.tr));
  } else clearPreview(editor);
  return { applied: true, undo, ...(steps.length ? { undoSteps } : {}) };
}

/**
 * Applies `changes`, then the layout `steps` in their order, as one step, which one Undo takes back, or none of them.
 * New sources stay on; text without a source mark has none. What would stay as it is is left alone, and with nothing to
 * change there is no Undo step. Returns `{ applied: true, undo, undoSteps }`, what undoChanges takes to put the note back
 * (`undoSteps` only when `steps` were given), or `{ applied: false, failed }`: `{ index, reason }` for each change that
 * fails and `{ step, reason }` for the first step that does, `reason` a Failure.
 */
export const applyChanges = (editor, changes, steps) => run(editor, changes, steps ?? [], false);

function check({ state, isEditable }, changes, steps, undoing, { locked = false } = {}) {
  const { failed } = prepare({ state, isEditable: isEditable || locked }, changes, steps, undoing);
  return failed ? { applied: false, failed } : { applied: true };
}

/**
 * What applyChanges would answer, the editor left as it is: `{ applied: true }` or `{ applied: false, failed }`. With
 * `locked`, as if the editor were editable, for a note that can't be edited just now.
 */
export const checkChanges = (editor, changes, steps, options) => check(editor, changes, steps ?? [], false, options);

/**
 * Puts back what applyChanges changed, as a step of its own. As applyChanges, but the steps run first, and content is
 * taken as it was stored: any block, and a dropdown's text that its menu would not write.
 */
export const undoChanges = (editor, undo, undoSteps) => run(editor, undo, undoSteps ?? [], true);

/** checkChanges for undoChanges. */
export const checkUndo = (editor, undo, undoSteps, options) => check(editor, undo, undoSteps ?? [], true, options);
