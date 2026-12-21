// Changes a chat proposes, applied when the doctor accepts them: text fields and lines of text, addressed from outside.

import { closeHistory } from '@tiptap/pm/history';
import { Fragment } from '@tiptap/pm/model';
import { FILL } from './transactions.js';

/**
 * @typedef {{ field: { key: string, index: number } } | { block: { id: string | null, index: number } }} Place
 *   `field`: the `index`th field (from 0, in document order, tables and lists included) with this key.
 *   `block`: the top-level block with this blockId; by its top-level `index` only when `id` is null.
 * @typedef {Place & { before: string, content: object[], source?: { id: string | null, kind: string } | null }} Change
 *   `before`: the place's text now, line breaks as `\n`. `content`: its new inline JSON, text and hardBreak nodes only,
 *   with their marks (a statement's `source` mark among them). `source`: a field's own source after the change; none
 *   when left out. Not for a block.
 * @typedef {'not_editable' | 'missing' | 'changed' | 'not_a_place' | 'invalid' | 'duplicate'} Failure
 *   `missing` and `changed`: the note changed there since the proposal. `not_editable`: also a template. The others
 *   never apply.
 */

const INLINE = ['text', 'hardBreak'];

const lines = text => String(text ?? '').replace(/\r\n?/g, '\n');
const textOf = node => node.textBetween(0, node.content.size, '\n', '\n');
const isBlankLine = node => node.type.name === 'paragraph' && !textOf(node).trim();
const isTemplate = schema => !!schema.nodes.variable.spec.atom;
const sameSource = (a, b) => (a?.id ?? null) === (b?.id ?? null) && (a?.kind ?? null) === (b?.kind ?? null);
const onlyText = node => node.content.content.every(child => INLINE.includes(child.type.name));
const isTextField = node => node.type.name === 'variable' && (node.attrs.kind || 'text') === 'text' && !node.type.spec.atom;
const isTextLine = node => node.type.name === 'paragraph' && onlyText(node);

/** Every place a change can go, in document order: `{ place, pos, node }`. */
function placesOf(doc) {
  const places = [];
  const seen = new Map();
  doc.forEach((block, offset, index) => {
    if (isTextLine(block)) places.push({ place: { block: { id: block.attrs.blockId ?? null, index } }, pos: offset, node: block });
    block.descendants((node, pos) => {
      if (node.type.name !== 'variable') return true;
      const { key } = node.attrs;
      const nth = seen.get(key) ?? 0;
      seen.set(key, nth + 1);
      if (isTextField(node)) places.push({ place: { field: { key, index: nth } }, pos: offset + 1 + pos, node });
      return false;
    });
  });
  return places;
}

/** The node a change addresses: `{ pos, node }`, or a failure. */
function find(doc, { field, block }) {
  if (field) {
    let found = null;
    let nth = 0;
    doc.descendants((node, pos) => {
      if (found) return false;
      if (node.type.name !== 'variable') return true;
      if (node.attrs.key === field.key && nth++ === field.index) found = { pos, node };
      return false;
    });
    if (!found) return 'missing';
    return isTextField(found.node) ? found : 'not_a_place';
  }
  if (block) {
    let found = null;
    doc.forEach((node, pos, index) => {
      if (!found && (block.id ? node.attrs.blockId === block.id : index === block.index)) found = { pos, node };
    });
    if (!found) return 'missing';
    return isTextLine(found.node) ? found : 'not_a_place';
  }
  return 'invalid';
}

function contentOf(schema, target, content) {
  try {
    if (!Array.isArray(content) || !content.every(node => INLINE.includes(node?.type))) return null;
    const nodes = content.map(node => schema.nodeFromJSON(node));
    if (nodes.some(node => node.isText && /[\r\n]/.test(node.text))) return null;
    const fragment = Fragment.fromArray(nodes);
    target.type.checkContent(fragment);
    return fragment;
  } catch {
    return null;
  }
}

/** The change that puts a place back as it is now: its content, marks and source. */
const undoOf = (change, node, after) => ({
  ...(change.field ? { field: change.field, source: node.attrs.source ?? null } : { block: change.block }),
  before: after,
  content: node.content.toJSON() || [],
});

/**
 * Applies `changes` (see Change) as one step, which one Undo takes back, or none of them: every place must exist, be a
 * text field or a top-level line of text only, and read `before` now. New sources stay on; text without a source mark
 * has none. A place that would stay as it is is left alone, and with nothing to change there is no Undo step. Returns
 * `{ applied: true, undo }`, where `undo` are the changes that put the changed places back as they were, or
 * `{ applied: false, failed: [{ index, reason }] }`, `index` into `changes`, `reason` a Failure.
 */
export function applyChanges(editor, changes) {
  const { state, view } = editor;
  if (!editor.isEditable || isTemplate(state.schema)) {
    return { applied: false, failed: changes.map((_change, index) => ({ index, reason: 'not_editable' })) };
  }
  const failed = [];
  const targets = [];
  const taken = new Set();
  changes.forEach((change, index) => {
    const found = change && typeof change === 'object' ? find(state.doc, change) : 'invalid';
    const content = typeof found === 'object' && contentOf(state.schema, found.node, change.content);
    let reason = typeof found === 'string' ? found : null;
    if (!reason && taken.has(found.pos)) reason = 'duplicate';
    else if (!reason && lines(textOf(found.node)) !== lines(change.before)) reason = 'changed';
    else if (!reason && !content) reason = 'invalid';
    if (reason) failed.push({ index, reason });
    else {
      taken.add(found.pos);
      targets.push({ ...found, change, content });
    }
  });
  if (failed.length) return { applied: false, failed };

  const undo = [];
  const { tr } = state;
  const unchanged = ({ node, change, content }) => node.content.eq(content) && (!change.field || sameSource(node.attrs.source, change.source));
  targets.filter(target => !unchanged(target)).sort((a, b) => b.pos - a.pos).forEach(({ pos, node, change, content }) => {
    tr.replaceWith(pos + 1, pos + node.nodeSize - 1, content);
    if (change.field) tr.setNodeAttribute(pos, 'source', change.source ?? null);
    undo.push({ at: changes.indexOf(change), change: undoOf(change, node, textOf(tr.doc.nodeAt(pos))) });
  });
  if (tr.docChanged) {
    // Its own step: not joined to what the doctor did just before, or does just after.
    view.dispatch(closeHistory(tr.setMeta(FILL, true)));
    view.dispatch(closeHistory(view.state.tr));
  }
  return { applied: true, undo: undo.sort((a, b) => a.at - b.at).map(({ change }) => change) };
}

/** The places (see Place) the selection touches, in document order: a caret's, or every one a range covers part of. */
export function placesAt(editor) {
  const { doc, selection, schema } = editor.state;
  const { from, to, empty } = selection;
  if (isTemplate(schema)) return [];
  return placesOf(doc)
    .filter(({ node }) => !isBlankLine(node))
    .filter(({ pos, node }) => {
      const [start, end] = [pos + 1, pos + node.nodeSize - 1];
      if (empty || start === end) return from <= end && to >= start;
      return from < end && to > start;
    })
    .map(({ place }) => place);
}
