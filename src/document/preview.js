// A proposed change drawn over the note: the old text struck through, the new beside it. Decorations only, so the
// document, what is saved and what is copied stay as they are.

import { Extension } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Transform } from '@tiptap/pm/transform';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { clone, inlineText } from '../core/doc.js';
import { positionOf } from './SectionControls.js';
import { findPlace, hasIds, inlineContent, isBlank, isTemplate, kindOf, misfit, textOf } from './places.js';
import { sectionAt, sectionsOf } from './sections.js';
import { locate, rowsOf, runStep } from './steps.js';
import { PREVIEW, isLoad } from './transactions.js';
import { BLANK, plainLines } from './values.js';

const previewKey = new PluginKey('changePreview');
const MAX_COMPARED = 1_000_000;

/** Sentences and the gaps between them; a line break ends a sentence too. */
function statementsIn(text) {
  const found = [];
  let current = '';
  (text.match(/\s+|\S+/g) || []).forEach(piece => {
    const isEnd = !piece.trim() && (piece.includes('\n') || !current || /[.!?;]$/.test(current));
    if (!isEnd) {
      current += piece;
      return;
    }
    if (current) found.push(current);
    found.push(piece);
    current = '';
  });
  return current ? [...found, current] : found;
}

/** What `now` has for each `***` of the sentence `was`, null when it differs elsewhere too or leaves one out. */
function fillsOf(was, now) {
  const [first, ...others] = was.split(BLANK);
  if (!others.length || !now.startsWith(first)) return null;
  const fills = [];
  let at = first.length;
  for (const [i, text] of others.entries()) {
    const next = i === others.length - 1 ? now.length - text.length : now.indexOf(text, at);
    if (next < at || !now.startsWith(text, next) || !now.slice(at, next).trim()) return null;
    fills.push(now.slice(at, next));
    at = next + text.length;
  }
  return fills;
}

/**
 * What differs, by whole sentences: `{ from, to, text }`, `from` up to `to` in `was` replaced by `text`. In a sentence
 * that only has its `***` filled in, each of those by itself, `isBlank`.
 */
function differences(was, now) {
  const [a, b] = [statementsIn(was), statementsIn(now)];
  const [plainA, plainB] = [a.map(plainLines), b.map(plainLines)];
  const isSame = (i, j) => plainA[i] === plainB[j];
  const hasBlank = a.map(text => text.includes(BLANK));
  const filled = (i, j) => (hasBlank[i] ? fillsOf(plainA[i], plainB[j]) : null);
  const size = a.length * b.length > MAX_COMPARED ? 0 : a.length;
  // common[i][j]: the most sentences a from i and b from j have in common, in order; a filled one only breaks a tie
  const whole = size + 1;
  const common = Array.from({ length: size + 1 }, () => new Uint32Array(b.length + 1));
  for (let i = size - 1; i >= 0; i -= 1) {
    for (let j = b.length - 1; j >= 0; j -= 1) {
      if (isSame(i, j)) common[i][j] = common[i + 1][j + 1] + whole;
      else common[i][j] = Math.max(common[i + 1][j], common[i][j + 1], filled(i, j) ? common[i + 1][j + 1] + 1 : 0);
    }
  }
  const found = [];
  let [i, j, at] = [0, 0, 0];
  let open = null;
  while (i < a.length || j < b.length) {
    if (i < size && j < b.length && isSame(i, j)) {
      open = null;
      at += a[i].length;
      i += 1;
      j += 1;
      continue;
    }
    const fills = i < size && j < b.length && common[i][j] === common[i + 1][j + 1] + 1 ? filled(i, j) : null;
    if (fills) {
      const texts = a[i].split(BLANK);
      fills.forEach((text, n) => {
        at += texts[n].length;
        open = { from: at, to: at + BLANK.length, text, isBlank: true };
        if (text !== BLANK) found.push(open);
        at = open.to;
      });
      at += texts.at(-1).length;
      if (texts.at(-1) || open.text === BLANK) open = null;
      i += 1;
      j += 1;
      continue;
    }
    const isOld = j >= b.length || (i < a.length && (i >= size || common[i + 1][j] >= common[i][j + 1]));
    if (!open || (isOld && open.isBlank)) found.push(open = { from: at, to: at, text: '' });
    if (isOld) {
      at += a[i].length;
      open.to = at;
      i += 1;
    } else {
      open.text += b[j];
      j += 1;
    }
  }
  return found;
}

function element(tag, className, text, part) {
  const dom = document.createElement(tag);
  dom.className = className;
  dom.textContent = text;
  dom.dataset.previewPart = part;
  return dom;
}

/** Collects the decorations of part `n`. */
function drawing(n, isCurrent) {
  const decorations = [];
  const named = className => `${className}${isCurrent ? ' is-current' : ''}`;
  const attrs = className => ({ class: named(className), 'data-preview-part': String(n) });
  const widget = (pos, side, id, render) => decorations.push(Decoration.widget(pos, () => render(named), {
    key: `preview-${n}-${isCurrent}-${id}`, side, ignoreSelection: true,
  }));
  return {
    decorations,
    oldText: (from, to) => { if (to > from) decorations.push(Decoration.inline(from, to, { nodeName: 'del', ...attrs('emeds-preview-old') })); },
    filled: (from, to) => decorations.push(Decoration.inline(from, to, { class: 'emeds-preview-filled' })),
    oldNode: (from, to, className) => decorations.push(Decoration.node(from, to, attrs(className))),
    newText: (pos, text) => {
      if (text) widget(pos, -1, text, name => element('ins', name('emeds-preview-new'), text, n));
    },
    badge: (pos, text) => widget(pos, -0.5, text, name => element('div', name('emeds-preview-badge'), text, n)),
    newBlocks: (pos, side, blocks) => widget(pos, side, JSON.stringify(blocks), name => {
      const dom = element('ins', name('emeds-preview-new emeds-preview-blocks'), '', n);
      blocks.forEach(block => {
        const line = document.createElement(block.type === 'heading' ? `h${block.attrs?.level || 1}` : 'p');
        line.textContent = inlineText(block);
        dom.append(line);
      });
      return dom;
    }),
  };
}

function drawText(draw, { pos, node }, content) {
  const [was, now] = [textOf(node), inlineText({ content })];
  if (node.type.name === 'variable' && kindOf(node) !== 'text') {
    if (plainLines(was) === plainLines(now)) return;
    const end = pos + node.nodeSize;
    if (!['', BLANK].includes(was.trim())) draw.oldNode(pos, end, 'emeds-preview-old');
    draw.newText(end, now.trim() || BLANK);
    return;
  }
  differences(was, now).forEach(({ from, to, text, isBlank: isFilled }) => {
    draw[isFilled ? 'filled' : 'oldText'](pos + 1 + from, pos + 1 + to);
    draw.newText(pos + 1 + to, text);
  });
}

/** The section that ends with the block at `index`, the outermost one, or else the one it is in: its title. */
function sectionBefore(doc, index) {
  if (index < 0) return '';
  const json = doc.toJSON();
  return (sectionsOf(json).find(({ end }) => end === index + 1) || sectionAt(json, index))?.title || '';
}

function moveLabel(doc, step, row) {
  if (step.after === null) return 'Moves to the start';
  const title = row && sectionBefore(doc, row.at ?? row.after);
  return title ? `Moves after ${title}` : 'Moves';
}

/**
 * Where each step works in the note as it is, though the steps before it have not been run: `{ pos, draw(drawing) }`,
 * null for one that can't be run. `rows` keeps, for each block, where it is now (`at`), or for one a step inserts, the
 * block now there that it follows (`after`).
 */
function spotsOf(doc, steps) {
  if (!steps.length || !hasIds(doc)) return steps.map(() => null);
  const tr = new Transform(doc);
  const rows = rowsOf(doc).map((row, at) => ({ ...row, at }));
  const startOf = index => positionOf(doc, index);
  return steps.map(step => {
    const spot = locate(tr.doc, step);
    if (typeof spot === 'string') return null;
    const named = rows.slice(spot.from, spot.to);
    const previous = rows[spot.target - 1];
    const known = new Set(rows);
    const result = runStep(tr, rows, step);
    if (typeof result === 'string') return null;

    if (step.do === 'insert') {
      const after = previous ? previous.at ?? previous.after : -1;
      const added = rows.filter(row => !known.has(row));
      added.forEach(row => { row.after = after; });
      const pos = startOf(after + 1);
      // Between the tools of the heading above (-1) and the badge of the block below, in the order they will have.
      const side = () => -0.9 + (Math.max(rows.indexOf(added[0]), 0) / (rows.length + 1)) * 0.3;
      return { pos, draw: draw => draw.newBlocks(pos, side(), step.content) };
    }

    const there = named.filter(row => row.at !== undefined).map(row => row.at);
    const pos = startOf(there.length ? Math.min(...there) : named[0].after + 1);
    if (step.do === 'heading') {
      return { pos, draw: draw => { if (there.length) drawText(draw, { pos, node: doc.child(there[0]) }, step.content[0].content || []); } };
    }
    const isRemoved = step.do === 'remove';
    return {
      pos,
      draw: draw => {
        if (!result.inverse || !there.length) return;
        if (named.some(row => !isBlank(row.text))) draw.badge(pos, isRemoved ? 'Will be removed' : moveLabel(doc, step, previous));
        there.forEach(at => draw.oldNode(startOf(at), startOf(at + 1), isRemoved ? 'emeds-preview-removed' : 'emeds-preview-moves'));
      },
    };
  });
}

/** Where each part goes in `doc`: `{ pos, draw(drawing) }`, null for one that doesn't fit the note as it is. */
function spotsFor(doc, parts, steps) {
  const layout = spotsOf(doc, steps);
  return parts.map(({ in: list, index, change }) => {
    if (list === 'steps') return layout[index];
    const found = change && typeof change === 'object' ? findPlace(doc, change) : 'invalid';
    if (typeof found === 'string' || misfit(doc, change, found)) return null;
    if (!inlineContent(doc.type.schema, found.node, change.content)) return null;
    return { pos: found.pos, draw: draw => drawText(draw, found, change.content) };
  });
}

/** The blocks whose text the preview depends on. */
function watchedBlocks(doc, parts, steps) {
  const named = new Set(steps.flatMap(step => (Array.isArray(step?.blocks) ? step.blocks.map(address => address?.id) : [])));
  const watched = new Set(doc.content.content.flatMap((block, index) => (named.has(block.attrs.blockId) ? [index] : [])));
  parts.forEach(({ change }) => {
    const found = change && typeof change === 'object' ? findPlace(doc, change) : null;
    if (found?.node) watched.add(found.top);
  });
  return watched;
}

function drawn(doc, { parts, steps, current }, spots = spotsFor(doc, parts, steps)) {
  const decorations = spots.flatMap((spot, n) => {
    const draw = drawing(n, n === current);
    spot?.draw(draw);
    return draw.decorations;
  });
  return {
    parts,
    steps,
    current,
    positions: spots.map(spot => spot?.pos ?? null),
    watched: watchedBlocks(doc, parts, steps),
    decorations: DecorationSet.create(doc, decorations),
  };
}

function fieldsIn(block) {
  const keys = [];
  block.descendants(node => { if (node.type.name === 'variable') keys.push(node.attrs.key); });
  return JSON.stringify(keys);
}

/** The preview after an edit: moved along when the edit is only in blocks it doesn't depend on, else drawn again. */
function followed(preview, tr, was) {
  const { doc, mapping } = tr;
  const isElsewhere = doc.childCount === was.childCount && doc.content.content.every((block, index) => {
    const old = was.child(index);
    if (block === old) return true;
    if (preview.watched.has(index) || block.type !== old.type || block.attrs.blockId !== old.attrs.blockId) return false;
    // A badge names the section before it; the number and count of a field change with the fields around it.
    return !(preview.steps.length && block.type.name === 'heading') && fieldsIn(block) === fieldsIn(old);
  });
  if (!isElsewhere) return drawn(doc, preview);
  return {
    ...preview,
    positions: preview.positions.map(pos => (pos === null ? null : mapping.map(pos))),
    decorations: preview.decorations.map(mapping, doc),
  };
}

export const ChangePreview = Extension.create({
  name: 'changePreview',

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: previewKey,
        state: {
          init: () => null,
          apply(tr, preview, { doc }) {
            const next = tr.getMeta(PREVIEW);
            if (next !== undefined) return next;
            if (isLoad(tr)) return null;
            return preview && tr.docChanged ? followed(preview, tr, doc) : preview;
          },
        },
        props: { decorations: state => previewKey.getState(state)?.decorations },
      }),
    ];
  },
});

export function clearPreview({ state, view }) {
  if (previewKey.getState(state)) view.dispatch(state.tr.setMeta(PREVIEW, null));
}

/**
 * Draws `proposal` (`{ places, values, steps }`, lists of Change, Change and Step) over the note, in place of what was
 * drawn before; null draws nothing. Returns its parts in the order of the note, `{ in, index, shown }`: item `index` of
 * list `in`, and whether it can be applied to the note as it is now. Those that can't come last and are not drawn.
 */
export function previewChanges(editor, proposal) {
  const { state, view } = editor;
  if (isTemplate(state.schema)) return [];
  if (!proposal) {
    clearPreview(editor);
    return [];
  }
  const lists = clone({ places: proposal.places ?? [], values: proposal.values ?? [], steps: proposal.steps ?? [] });
  const listed = Object.entries(lists).flatMap(([name, list]) =>
    (Array.isArray(list) ? list : [null]).map((change, index) => ({ in: name, index, ...(name === 'steps' ? {} : { change }) })));
  const steps = Array.isArray(lists.steps) ? lists.steps : [null];
  const ordered = spotsFor(state.doc, listed, steps)
    .map((spot, i) => ({ spot, part: listed[i] }))
    .sort((a, b) => Number(!a.spot) - Number(!b.spot) || (a.spot ? a.spot.pos - b.spot.pos : 0));
  const parts = ordered.map(({ part }) => part);
  view.dispatch(state.tr.setMeta(PREVIEW, drawn(state.doc, { parts, steps, current: null }, ordered.map(({ spot }) => spot))));
  return ordered.map(({ part, spot }) => ({ in: part.in, index: part.index, shown: !!spot }));
}

/** Scrolls to part `n` (from 0, as previewChanges returned them) and marks it as the current one; false when it isn't drawn. */
export function showPreviewPart(editor, n) {
  const { state, view } = editor;
  const preview = previewKey.getState(state);
  const pos = preview?.positions[n];
  if (typeof pos !== 'number') return false;
  view.dispatch(state.tr.setMeta(PREVIEW, drawn(state.doc, { ...preview, current: n })));
  const dom = view.dom.querySelector(`[data-preview-part="${n}"]`) || view.nodeDOM(pos);
  dom?.scrollIntoView?.({ block: 'center' });
  return true;
}
