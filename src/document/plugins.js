import { Extension } from '@tiptap/core';
import { Slice } from '@tiptap/pm/model';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Transform } from '@tiptap/pm/transform';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { goToBlank as goToSlot } from '../plugins/tabNavigation.js';
import { FILL, restoresDocument } from './transactions.js';
import { BLANK } from './values.js';

/** Selects the next (or previous) blank field or `***`; false when there is none. */
export const goToBlank = (editor, backwards = false) => goToSlot(editor, backwards, { insideFields: true });

/** Marks every `***` typed or left in the text, so a missing answer is easy to see. */
export const BlankHighlight = Extension.create({
  name: 'blankHighlight',

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: new PluginKey('blankHighlight'),
        props: {
          decorations({ doc }) {
            const decorations = [];
            doc.descendants((node, pos) => {
              if (!node.isText) return;
              for (let at = node.text.indexOf(BLANK); at !== -1; at = node.text.indexOf(BLANK, at + BLANK.length)) {
                decorations.push(Decoration.inline(pos + at, pos + at + BLANK.length, { class: 'emeds-blank' }));
              }
            });
            return DecorationSet.create(doc, decorations);
          },
        },
      }),
    ];
  },
});

const markOf = node => node.marks.find(mark => mark.type.name === 'source');
// The size too: an empty field in between has no text.
const contentOf = (doc, { from, to }) => `${to - from} ${doc.textBetween(from, to, '\n', '\n')}`;

/** Everything that has a source: fields, and statements, which can be several text nodes (part of it bold, two lines). */
function statementsOf(doc) {
  const statements = [];
  doc.descendants((parent, pos) => {
    if (parent.attrs.source) statements.push({ from: pos, to: pos + parent.nodeSize, source: parent.attrs.source });
    if (!parent.inlineContent) return;
    let current = null;
    parent.forEach((node, offset) => {
      const mark = markOf(node);
      const from = pos + 1 + offset;
      const to = from + node.nodeSize;
      if (mark && current?.mark.eq(mark)) current.to = to;
      else if (mark) statements.push(current = { from, to, mark, source: mark.attrs });
      else if (node.type.name !== 'hardBreak') current = null;
    });
  });
  return statements;
}

function removeSource(tr, { from, to, mark, source }) {
  if (mark) tr.removeMark(from, to, mark);
  else if (tr.doc.nodeAt(from)?.attrs.source?.id === source.id) tr.setNodeAttribute(from, 'source', null);
}

/** What is copied or dragged, without the sources of statements that are only partly in it. */
function withoutPartialSources(slice, { state }) {
  const keyIn = doc => statement => JSON.stringify([!!statement.mark, statement.source, contentOf(doc, statement)]);
  const whole = new Set(statementsOf(state.doc).map(keyIn(state.doc)));
  const copied = state.schema.topNodeType.create(null, slice.content);
  const tr = new Transform(copied);
  statementsOf(copied)
    .filter(statement => !whole.has(keyIn(copied)(statement)))
    .forEach(statement => removeSource(tr, statement));
  return new Slice(tr.doc.content, slice.openStart, slice.openEnd);
}

// A value carried from the last note, not today's.
const LAST_VISIT = 'last_visit';
const LAST_VISIT_NAME = { title: 'From last visit', 'aria-description': 'From last visit' };

// A statement in the doctor's own words, given to the chat.
const YOUR_VALUE = { class: 'emeds-your-value', title: 'Your value', 'aria-description': 'Your value' };

const sameSource = (a, b) => a?.id === b?.id && a?.kind === b?.kind;

const isBreak = node => node?.type.name === 'hardBreak';

/** The statement a cursor is in: the one on both sides of it, past a line break, or the only one at the line's edge. */
function markAtCursor($pos) {
  const { parent } = $pos;
  if ($pos.textOffset) return markOf(parent.child($pos.index()));
  let before = $pos.index() - 1;
  let after = $pos.index();
  if (isBreak(parent.maybeChild(before))) before -= 1;
  else if (isBreak(parent.maybeChild(after))) after += 1;
  const [left, right] = [parent.maybeChild(before), parent.maybeChild(after)].map(node => node && markOf(node));
  if (!parent.maybeChild(before) || !parent.maybeChild(after)) return left || right;
  return left && right?.eq(left) ? left : null;
}

function sourceAround($pos, mark) {
  if (mark) return { id: mark.attrs.id, kind: mark.attrs.kind };
  for (let depth = $pos.depth; depth > 0; depth--) {
    if ($pos.node(depth).attrs.source) return $pos.node(depth).attrs.source;
  }
  return null;
}

/**
 * A cursor: the statement's source inside it or at the edge of its line, else its field's.
 * A selection: the one source of all the text it covers; null when it covers several, or text without one.
 */
export function sourceAt({ doc, selection }) {
  if (selection.node?.attrs.source) return selection.node.attrs.source;
  const { $from, from, to, empty } = selection;
  if (empty) return sourceAround($from, markAtCursor($from));
  let found;
  doc.nodesBetween(from, to, (node, pos) => {
    if (found === null) return false;
    if (!node.isLeaf || !node.isInline || isBreak(node)) return true;
    const source = node.attrs.source || sourceAround(doc.resolve(pos), markOf(node));
    found = source && (found === undefined || sameSource(source, found)) ? source : null;
    return true;
  });
  return found ?? null;
}

/** Selects the first statement or field with source `id` and scrolls to it; false when the document has none. */
export function selectSource(editor, id) {
  const statement = statementsOf(editor.state.doc).find(({ source }) => source.id === id);
  if (!statement) return false;
  const { from, to, mark } = statement;
  const field = mark ? null : editor.state.doc.nodeAt(from);
  const chain = editor.chain().focus(null, { scrollIntoView: false });
  if (field && field.content.size && !field.type.spec.atom && field.attrs.kind === 'text') chain.setTextSelection({ from: from + 1, to: to - 1 });
  else if (field) chain.setNodeSelection(from);
  else chain.setTextSelection({ from, to });
  return chain.scrollIntoView().run();
}

/**
 * Emits `source` with `{ id, kind }`, or null, when the cursor moves into or out of something with a source. A click on a
 * dropdown, checkbox or date doesn't move the cursor, so it emits that field's source too.
 */
export const SourceFocus = Extension.create({
  name: 'sourceFocus',

  addProseMirrorPlugins() {
    const { editor } = this;
    let current = null;
    let atCursor = null;
    const emit = source => {
      if (sameSource(source, current)) return;
      current = source;
      editor.emit('source', source);
    };
    return [
      new Plugin({
        key: new PluginKey('sourceFocus'),
        view(view) {
          const onClick = event => {
            const dom = event.target.closest?.('[data-variable-key][contenteditable=false]');
            if (!dom || !view.dom.contains(dom)) return;
            const pos = view.posAtDOM(dom, 0);
            const field = [pos - 1, pos].map(at => view.state.doc.nodeAt(at)).find(node => node?.type.name === 'variable');
            if (field) emit(field.attrs.source || null);
          };
          view.dom.addEventListener('click', onClick, true);
          return {
            update({ state }, prev) {
              const source = sourceAt(state);
              // After a click on a field the cursor's source may be unchanged, yet it is the one to show again.
              const moved = prev.doc === state.doc && !prev.selection.eq(state.selection);
              if (sameSource(source, atCursor) && !moved) return;
              atCursor = source;
              emit(source);
            },
            destroy: () => view.dom.removeEventListener('click', onClick, true),
          };
        },
      }),
    ];
  },
});

/** Once someone edits a statement its source no longer vouches for it, so the source comes off. */
export const SourceGuard = Extension.create({
  name: 'sourceGuard',

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: new PluginKey('sourceGuard'),
        props: {
          transformCopied: withoutPartialSources,
          decorations({ doc }) {
            const decorations = statementsOf(doc).flatMap(({ from, to, source, mark }) => {
              const lastVisit = source.kind === LAST_VISIT;
              if (mark && source.kind === 'doctor') return [Decoration.inline(from, to, YOUR_VALUE)];
              if (mark) return lastVisit ? [Decoration.inline(from, to, { class: 'emeds-last-visit', ...LAST_VISIT_NAME })] : [];
              return [Decoration.node(from, to, {
                class: lastVisit ? 'emeds-source emeds-last-visit' : 'emeds-source',
                'data-source-id': source.id,
                'data-source-kind': source.kind,
                ...(lastVisit ? LAST_VISIT_NAME : {}),
              })];
            });
            return DecorationSet.create(doc, decorations);
          },
        },
        appendTransaction(transactions, oldState, newState) {
          if (!transactions.some(tr => tr.docChanged) || transactions.some(tr => restoresDocument(tr) || tr.getMeta(FILL))) return null;
          const { doc, tr } = newState;
          const now = (pos, bias) => transactions.reduce((mapped, { mapping }) => mapping.map(mapped, bias), pos);

          statementsOf(oldState.doc).forEach(old => {
            const statement = { ...old, from: now(old.from, 1), to: now(old.to, -1) };
            // Deleted, or moved: then it took its source along.
            if (statement.from >= statement.to) return;
            if (contentOf(doc, statement) !== contentOf(oldState.doc, old)) removeSource(tr, statement);
          });
          return tr.docChanged ? tr : null;
        },
      }),
    ];
  },
});
