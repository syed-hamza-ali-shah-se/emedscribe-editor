// Layout steps a chat proposes: whole top-level blocks moved, removed or added, and a heading's text replaced.

import { Fragment } from '@tiptap/pm/model';
import { Transform } from '@tiptap/pm/transform';
import { newBlockId } from '../core/doc.js';
import { positionOf } from './SectionControls.js';
import { blocksText, hasIds, hasOnlyText, inlineContent, isBlank, joined, textOf } from './places.js';
import { plainLines } from './values.js';

/** What is typed in a blank line, list or table belongs to what is above it; a heading or a rule stays apart. */
function rowOf(block) {
  const text = blocksText([block.toJSON()]);
  return { text, isBlankLine: !['heading', 'horizontalRule'].includes(block.type.name) && isBlank(text) };
}

/** Each top-level block's text as it is now. runStep keeps the list in the order of the blocks. */
export const rowsOf = doc => doc.content.content.map(rowOf);

const idAt = (doc, index) => doc.maybeChild(index)?.attrs.blockId ?? null;
const addressAt = (doc, index) => (index < 0 ? null : { id: idAt(doc, index), index });
const addressesAt = (doc, from, count) => Array.from({ length: count }, (_none, i) => addressAt(doc, from + i));
const said = (rows, { from, to }) => joined(rows.slice(from, to).map(row => row.text));

const indexOf = (doc, { id }) => doc.content.content.findIndex(block => block.attrs.blockId === id);

/** Where a step works: its blocks are `from` up to `to`, and what it places goes before the block at `target`. Or why not. */
export function locate(doc, step) {
  const spot = { from: 0, to: 0, target: 0 };
  if (step?.do !== 'insert') {
    if (!['move', 'remove', 'heading'].includes(step?.do) || !Array.isArray(step.blocks) || !step.blocks.length) return 'invalid';
    if (!step.blocks.every(address => address?.id)) return 'no_ids';
    const indexes = step.blocks.map(address => indexOf(doc, address));
    if (indexes.includes(-1)) return 'missing';
    [spot.from] = indexes;
    spot.to = spot.from + indexes.length;
    if (indexes.some((index, i) => index !== spot.from + i)) return 'changed'; // something was put between them
  }
  if (['move', 'insert'].includes(step.do)) {
    if (step.after === undefined) return 'invalid';
    if (step.after !== null && !step.after?.id) return 'no_ids';
    const after = step.after === null ? -1 : indexOf(doc, step.after);
    if (step.after !== null && after === -1) return 'missing';
    if (step.do === 'move' && after >= spot.from && after < spot.to) return 'invalid';
    spot.target = after + 1;
  }
  return spot;
}

/** The blocks that must follow a step's blocks and its `after`, so that no line typed there meanwhile is left behind. */
const followersOf = (doc, step, { to, target }) => ({
  ...(['move', 'remove'].includes(step.do) ? { next: idAt(doc, to) } : {}),
  ...(['move', 'insert'].includes(step.do) ? { after_next: idAt(doc, target) } : {}),
});

/** The blocks to insert, each with an id, or why they can't be. */
function newBlocks(doc, content, asStored) {
  const { schema } = doc.type;
  try {
    const blocks = content.map(json => {
      const block = schema.nodeFromJSON(json);
      block.check();
      return block.attrs.blockId ? block : block.type.create({ ...block.attrs, blockId: newBlockId() }, block.content, block.marks);
    });
    const isPlain = block => ['heading', 'paragraph'].includes(block.type.name) && hasOnlyText(block)
      && (block.type.name === 'paragraph' || [1, 2, 3].includes(block.attrs.level))
      && !/\r/.test(textOf(block)) && !block.content.content.some(node => node.text?.includes('\n'));
    if (!blocks.length || (!asStored && !blocks.every(isPlain))) return 'invalid';
    if (!doc.type.contentMatch.matchFragment(Fragment.from(blocks))) return 'invalid';
    const ids = blocks.map(block => block.attrs.blockId);
    if (new Set(ids).size < ids.length) return 'invalid';
    return ids.some(id => indexOf(doc, { id }) !== -1) ? 'changed' : blocks; // it is back already
  } catch {
    return 'invalid';
  }
}

/** Runs one step in `tr` and in `rows`. Returns why it can't be, or `{ inverse }`: null when nothing changes. */
export function runStep(tr, rows, step, asStored = false) {
  const { doc } = tr;
  const spot = locate(doc, step);
  if (typeof spot === 'string') return spot;
  const followers = Object.entries(followersOf(doc, step, spot));
  if (followers.some(([name]) => step[name] === undefined)) return 'invalid';
  if (followers.some(([name, id]) => step[name] !== id)) return 'changed';
  const { from, to, target } = spot;
  // In an undo only the call itself, or the doctor since, can have emptied the block that follows.
  if (!asStored && followers.some(([name]) => rows[name === 'next' ? to : target]?.isBlankLine)) return 'invalid';
  const count = to - from;
  if (step.do !== 'insert' && plainLines(said(rows, spot)) !== plainLines(step.before)) return 'changed';
  const [start, end] = [positionOf(doc, from), positionOf(doc, to)];

  if (step.do === 'move') {
    if (target === from) return { inverse: null };
    const { content } = doc.slice(start, end);
    const now = target > from ? target - count : target;
    tr.delete(start, end);
    tr.insert(positionOf(tr.doc, now), content);
    rows.splice(now, 0, ...rows.splice(from, count));
    const before = now < from ? from - 1 + count : from - 1;
    return { inverse: { do: 'move', blocks: addressesAt(tr.doc, now, count), after: addressAt(tr.doc, before), content: null } };
  }

  if (step.do === 'remove') {
    if (count === doc.childCount) return 'invalid';
    tr.delete(start, end);
    rows.splice(from, count);
    const content = doc.content.content.slice(from, to).map(block => block.toJSON());
    return { inverse: { do: 'insert', blocks: [], after: addressAt(tr.doc, from - 1), content } };
  }

  if (step.do === 'insert') {
    const blocks = newBlocks(doc, step.content, asStored);
    if (typeof blocks === 'string') return blocks;
    tr.insert(positionOf(doc, target), blocks);
    rows.splice(target, 0, ...blocks.map(rowOf));
    return { inverse: { do: 'remove', blocks: addressesAt(tr.doc, target, blocks.length), after: null, content: null } };
  }

  const heading = doc.child(from);
  if (count !== 1) return 'invalid';
  if (heading.type.name !== 'heading' || !hasOnlyText(heading)) return 'not_a_place';
  const [next, ...more] = Array.isArray(step.content) ? step.content : [];
  const content = next?.type === 'heading' && !more.length && inlineContent(doc.type.schema, heading, next.content ?? [], asStored);
  if (!content) return 'invalid';
  if (heading.content.eq(content)) return { inverse: null };
  tr.replaceWith(start + 1, end - 1, content);
  return { inverse: { do: 'heading', blocks: addressesAt(tr.doc, from, 1), after: null, content: [heading.toJSON()] } };
}

/** Runs `steps` in order up to the first that fails: `{ failed, inverses }`. */
export function runSteps(tr, steps, asStored, rows) {
  if (steps.length && !hasIds(tr.doc)) return { failed: [{ step: 0, reason: 'no_ids' }], inverses: [] };
  const inverses = [];
  for (const [index, step] of steps.entries()) {
    const result = runStep(tr, rows, step, asStored);
    if (typeof result === 'string') return { failed: [{ step: index, reason: result }], inverses: [] };
    if (result.inverse) inverses.push(result.inverse);
  }
  return { failed: [], inverses };
}

/** The steps that take `inverses` back in `doc`, in the order to run them, each with its `before` and followers. */
export function undoStepsOf(doc, inverses) {
  const replay = new Transform(doc);
  const rows = rowsOf(doc);
  return [...inverses].reverse().map(inverse => {
    const spot = locate(replay.doc, inverse);
    const step = { ...inverse, before: said(rows, spot), ...followersOf(replay.doc, inverse, spot) };
    runStep(replay, rows, step, true);
    return step;
  });
}
