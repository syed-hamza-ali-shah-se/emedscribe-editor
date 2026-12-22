// A proposed change drawn over the note: the old text struck through, the new beside it. Decorations only, so the
// document, what is saved and what is copied stay as they are.

import { Extension } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Transform } from '@tiptap/pm/transform';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { clone, inlineText } from '../core/doc.js';
import { positionOf } from './SectionControls.js';
import { findPlace, isTemplate, kindOf, plainLines, textOf } from './places.js';
import { sectionAt, sectionsOf } from './sections.js';
import { locate, rowsOf, runStep } from './steps.js';
import { PREVIEW } from './transactions.js';
import { BLANK } from './values.js';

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

/** What differs, by whole sentences: `{ from, to, text }`, `from` up to `to` in `was` replaced by `text`. */
function differences(was, now) {
  const [a, b] = [statementsIn(was), statementsIn(now)];
  const isSame = (i, j) => plainLines(a[i]) === plainLines(b[j]);
  const size = a.length * b.length > MAX_COMPARED ? 0 : a.length;
  // common[i][j]: the most sentences a from i and b from j have in common, in order
  const common = Array.from({ length: size + 1 }, () => new Uint32Array(b.length + 1));
  for (let i = size - 1; i >= 0; i -= 1) {
    for (let j = b.length - 1; j >= 0; j -= 1) {
      common[i][j] = isSame(i, j) ? common[i + 1][j + 1] + 1 : Math.max(common[i + 1][j], common[i][j + 1]);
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
    if (!open) found.push(open = { from: at, to: at, text: '' });
    if (j >= b.length || (i < a.length && (i >= size || common[i + 1][j] >= common[i][j + 1]))) {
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
  differences(was, now).forEach(({ from, to, text }) => {
    draw.oldText(pos + 1 + from, pos + 1 + to);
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
        if (named.some(row => row.text.trim())) draw.badge(pos, isRemoved ? 'Will be removed' : moveLabel(doc, step, previous));
        there.forEach(at => draw.oldNode(startOf(at), startOf(at + 1), isRemoved ? 'emeds-preview-removed' : 'emeds-preview-moves'));
      },
    };
  });
}

/** The preview drawn on `doc`: `spots` holds for each part its position, or null when it doesn't fit the note now. */
function drawn(doc, preview) {
  const steps = spotsOf(doc, preview.steps);
  const spots = [];
  const decorations = preview.parts.flatMap((part, n) => {
    const draw = drawing(n, n === preview.current);
    let spot = null;
    if (part.in === 'steps') {
      spot = steps[part.index];
      spot?.draw(draw);
    } else {
      const found = part.change && typeof part.change === 'object' ? findPlace(doc, part.change) : 'invalid';
      if (typeof found === 'object' && plainLines(textOf(found.node)) === plainLines(part.change.before)) {
        spot = found;
        drawText(draw, found, part.change.content || []);
      }
    }
    spots.push(spot ? spot.pos : null);
    return draw.decorations;
  });
  return { ...preview, spots, decorations: DecorationSet.create(doc, decorations) };
}

export const ChangePreview = Extension.create({
  name: 'changePreview',

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: previewKey,
        state: {
          init: () => null,
          apply(tr, preview) {
            const next = tr.getMeta(PREVIEW);
            if (next !== undefined) return next && drawn(tr.doc, next);
            return preview && tr.docChanged ? drawn(tr.doc, preview) : preview;
          },
        },
        props: { decorations: state => previewKey.getState(state)?.decorations },
      }),
    ];
  },
});

/**
 * Draws `proposal` (`{ places, values, steps }`, lists of Change, Change and Step) over the note, in place of what was
 * drawn before; null draws nothing. Returns its parts in the order of the note, `{ in, index, shown }`: item `index` of
 * list `in`, and whether it fits the note as it is now. Those that don't come last and are not drawn. A part is drawn
 * only while its place reads `before`, and accepting or undoing a change takes the preview away.
 */
export function previewChanges(editor, proposal) {
  const { state, view } = editor;
  if (isTemplate(state.schema)) return [];
  if (!proposal) {
    if (previewKey.getState(state)) view.dispatch(state.tr.setMeta(PREVIEW, null));
    return [];
  }
  const { places, values, steps } = clone({ places: proposal.places || [], values: proposal.values || [], steps: proposal.steps || [] });
  const listed = [
    ...Object.entries({ places, values }).flatMap(([name, list]) => list.map((change, index) => ({ in: name, index, change }))),
    ...steps.map((_step, index) => ({ in: 'steps', index })),
  ];
  const { spots } = drawn(state.doc, { parts: listed, steps, current: null });
  const order = listed.map((part, i) => ({ part, pos: spots[i] ?? Infinity })).sort((a, b) => (a.pos === b.pos ? 0 : a.pos - b.pos));
  view.dispatch(state.tr.setMeta(PREVIEW, { parts: order.map(({ part }) => part), steps, current: null }));
  return order.map(({ part, pos }) => ({ in: part.in, index: part.index, shown: pos !== Infinity }));
}

/** Scrolls to part `n` (from 0, as previewChanges returned them) and marks it as the current one; false when it isn't drawn. */
export function showPreviewPart(editor, n) {
  const { state, view } = editor;
  const preview = previewKey.getState(state);
  const pos = preview?.spots[n];
  if (typeof pos !== 'number') return false;
  view.dispatch(state.tr.setMeta(PREVIEW, { ...preview, current: n }));
  const dom = view.dom.querySelector(`[data-preview-part="${n}"]`) || view.nodeDOM(pos);
  dom?.scrollIntoView?.({ block: 'center' });
  return true;
}
