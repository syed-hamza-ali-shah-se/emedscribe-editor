// The places of a note a change can go to: its fields, and its lines of text, those in tables and lists included.

import { Fragment } from '@tiptap/pm/model';
import { FIELD_KINDS } from './DocumentVariable.js';
import { holds } from './fill.js';

const INLINE = ['text', 'hardBreak'];

export const plainLines = text => String(text ?? '').replace(/\r\n?/g, '\n');
export const textOf = node => node.textBetween(0, node.content.size, '\n', '\n');
export const isTemplate = schema => !!schema.nodes.variable.spec.atom;
export const hasOnlyText = node => node.content.content.every(child => INLINE.includes(child.type.name));
export const kindOf = node => node.attrs.kind || 'text';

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

/** The node a change addresses: `{ pos, node }`, or why there is none. */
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
    return isField(found.node) ? found : 'not_a_place';
  }
  if (block) {
    const path = block.path ?? [];
    if (!Array.isArray(path) || !path.every(step => Number.isInteger(step) && step >= 0)) return 'invalid';
    let found = null;
    doc.forEach((node, pos, index) => {
      if (!found && (block.id ? node.attrs.blockId === block.id : index === block.index)) found = { pos, node };
    });
    for (const step of path) {
      if (!found || step >= found.node.childCount) return 'missing';
      let pos = found.pos + 1;
      for (let i = 0; i < step; i += 1) pos += found.node.child(i).nodeSize;
      found = { pos, node: found.node.child(step) };
    }
    if (!found) return 'missing';
    return isTextLine(found.node) ? found : 'not_a_place';
  }
  return 'invalid';
}

function fits(node, content) {
  if (node.type.name !== 'variable' || kindOf(node) === 'text') return true;
  // A source mark inside a dropdown closes its menu: the source of a chosen value is the field's.
  if (content.content.some(child => child.marks.some(mark => mark.type.name === 'source'))) return false;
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
