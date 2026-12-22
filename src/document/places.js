// The places of a note a change can go to: its fields, and its lines of text, those in tables and lists included.

import { Fragment } from '@tiptap/pm/model';
import { inlineText } from '../core/doc.js';
import { FIELD_KINDS } from './DocumentVariable.js';
import { holds } from './fill.js';
import { plainLines } from './values.js';

const INLINE = ['text', 'hardBreak'];
const BETWEEN_LINES = '\u001f';

export const textOf = node => node.textBetween(0, node.content.size, '\n', '\n');
export const isTemplate = schema => !!schema.nodes.variable.spec.atom;
export const hasOnlyText = node => node.content.content.every(child => INLINE.includes(child.type.name));
export const kindOf = node => node.attrs.kind || 'text';

const linesIn = node => (['paragraph', 'heading'].includes(node.type) ? [inlineText(node)] : (node.content || []).flatMap(linesIn));

/** Texts of blocks next to each other as the one text blocksText gives for them. */
export const joined = texts => texts.join(BETWEEN_LINES);

/**
 * The text of top-level blocks (their JSON), as a change's `block_before` and a step's `before` have it: the text of each
 * paragraph and heading, those in tables and lists too, joined by U+001F, so that a line break in one (`\n`) never reads
 * as the next one. An empty one adds an empty text, and so does a block that holds none, a rule.
 */
export const blocksText = blocks => joined(blocks.map(block => joined(linesIn(block))));

export const isBlank = text => !text.replaceAll(BETWEEN_LINES, '').trim();

/** How many fields with this key the note has. */
export function countOf(doc, key) {
  let count = 0;
  doc.descendants(node => { if (node.type.name === 'variable' && node.attrs.key === key) count += 1; });
  return count;
}

/** Whether every block has an id of its own. Without them a change could land in another block. */
export function hasIds(doc) {
  const ids = doc.content.content.map(block => block.attrs.blockId);
  return ids.every(Boolean) && new Set(ids).size === ids.length;
}

const isBlankLine = node => node.type.name === 'paragraph' && !textOf(node).trim();
const isField = node => node.type.name === 'variable' && FIELD_KINDS.includes(kindOf(node)) && !node.type.spec.atom;
const isTextLine = node => node.type.name === 'paragraph' && hasOnlyText(node);

/** Every place a change can go, in document order: `{ place, pos, node }`. */
function placesOf(doc) {
  const places = [];
  const seen = new Map();
  doc.forEach((block, offset, index) => {
    const address = { id: block.attrs.blockId ?? null, index };
    const visit = (node, pos, path) => {
      if (node.type.name === 'variable') {
        const { key } = node.attrs;
        const nth = seen.get(key) ?? 0;
        seen.set(key, nth + 1);
        if (isField(node)) places.push({ place: { field: { key, index: nth } }, pos, node });
        return;
      }
      if (isTextLine(node)) places.push({ place: { block: path.length ? { ...address, path } : address }, pos, node });
      node.forEach((child, childOffset, i) => visit(child, pos + 1 + childOffset, [...path, i]));
    };
    visit(block, offset, []);
  });
  return places;
}

/** The node a change addresses: `{ pos, node, top }`, `top` the index of the block it is in, or why there is none. */
export function findPlace(doc, { field, block }) {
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
    return isField(found.node) ? { ...found, top: doc.resolve(found.pos).index(0) } : 'not_a_place';
  }
  if (block) {
    const path = block.path ?? [];
    if (!Array.isArray(path) || !path.every(step => Number.isInteger(step) && step >= 0)) return 'invalid';
    let found = null;
    doc.forEach((node, pos, index) => {
      if (!found && (block.id ? node.attrs.blockId === block.id : index === block.index)) found = { pos, node, top: index };
    });
    for (const step of path) {
      if (!found || step >= found.node.childCount) return 'missing';
      let pos = found.pos + 1;
      for (let i = 0; i < step; i += 1) pos += found.node.child(i).nodeSize;
      found = { ...found, pos, node: found.node.child(step) };
    }
    if (!found) return 'missing';
    return isTextLine(found.node) ? found : 'not_a_place';
  }
  return 'invalid';
}

const needs = (change, node, guard) => !!change.field && (kindOf(node) !== 'text' || (change[guard] ?? null) !== null);
const isNested = ({ block }) => !!block?.path?.length;

/**
 * What a change says of the note around its place, as it is now: a path can point at another row with the same words,
 * and the number of a field at another field with the same value, in the same table too. For a text field
 * only what the change itself gives.
 */
export const guardsOf = (doc, change, { node, top }) => ({
  ...(isNested(change) || needs(change, node, 'block_before') ? { block_before: blocksText([doc.child(top).toJSON()]) } : {}),
  ...(needs(change, node, 'count') ? { count: countOf(doc, change.field.key) } : {}),
  ...(needs(change, node, 'in') ? { in: doc.child(top).attrs.blockId ?? null } : {}),
});

/** Why a change no longer fits the place found for it, or null when it does. */
export function misfit(doc, change, found) {
  const { block_before: block, count, in: home } = guardsOf(doc, change, found);
  if (change.field && kindOf(found.node) !== 'text' && !hasIds(doc)) return 'no_ids';
  if (home !== undefined && typeof change.in !== 'string') return 'invalid';
  if (block !== undefined && typeof change.block_before !== 'string') return 'invalid';
  if (count !== undefined && !Number.isInteger(change.count)) return 'invalid';
  if (plainLines(textOf(found.node)) !== plainLines(change.before)) return 'changed';
  if (block !== undefined && plainLines(block) !== plainLines(change.block_before)) return 'changed';
  if (home !== undefined && home !== change.in) return 'changed';
  return count !== undefined && count !== change.count ? 'changed' : null;
}

function fits(node, content) {
  if (node.type.name !== 'variable' || kindOf(node) === 'text') return true;
  // A mark inside a dropdown closes its menu: the source of a chosen value is the field's.
  if (content.content.some(child => child.marks.length)) return false;
  return holds(node.attrs, content.textBetween(0, content.size, '\n', '\n'));
}

/**
 * Inline JSON as the new content of `target`, or null when it can't hold it. With `asStored` it is content the note had
 * before, taken as it was: a dropdown's text need not be one the menu would write.
 */
export function inlineContent(schema, target, content, asStored = false) {
  try {
    if (!Array.isArray(content) || !content.every(node => INLINE.includes(node?.type))) return null;
    const nodes = content.map(node => schema.nodeFromJSON(node));
    const fragment = Fragment.fromArray(nodes);
    target.type.checkContent(fragment);
    if (asStored) return fragment;
    if (nodes.some(node => node.isText && /[\r\n]/.test(node.text))) return null;
    return fits(target, fragment) ? fragment : null;
  } catch {
    return null;
  }
}

const isTyped = ({ place, node }) => (place.field ? kindOf(node) === 'text' : !place.block.path);

/**
 * The places (see Place) the selection touches, in document order: a caret's, or every one a range covers part of. Text
 * fields and top-level lines; with `all` also dropdowns, checkboxes and dates, and lines inside tables and lists.
 */
export function placesAt(editor, { all = false } = {}) {
  const { doc, selection, schema } = editor.state;
  const { from, to, empty } = selection;
  if (isTemplate(schema)) return [];
  return placesOf(doc)
    .filter(found => (all || isTyped(found)) && !isBlankLine(found.node))
    .filter(({ pos, node }) => {
      const [start, end] = [pos + 1, pos + node.nodeSize - 1];
      if (empty || start === end) return from <= end && to >= start;
      return from < end && to > start;
    })
    .map(({ place }) => place);
}
