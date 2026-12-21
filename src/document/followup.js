// A note's fields at a follow-up: the last visit's answer of an Ask again field, and the doctor's request to the AI in a
// section of their own.

import { Extension } from '@tiptap/core';
import { closeHistory } from '@tiptap/pm/history';
import { Fragment } from '@tiptap/pm/model';
import { Plugin, PluginKey, TextSelection } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { contentFor } from './fill.js';
import { FILL } from './transactions.js';
import { BLANK, CHECKED } from './values.js';

export const DOCTOR_SOURCE = { id: null, kind: 'doctor' };
export const REQUEST_LABEL = 'Tell the AI what to write here';
const CHOSEN = ['select', 'multiselect'];

const isBlank = node => ['', BLANK].includes(node.textContent.trim());
/** The last visit's answer, or null when there is none: empty or the blank marker is none. */
export const previousOf = node => {
  const { previous } = node.attrs;
  return typeof previous === 'string' && !['', BLANK].includes(previous.trim()) ? previous : null;
};
/** The field's content for its last answer, or null when it can't hold it. */
const previousContent = (schema, node) => {
  const previous = previousOf(node);
  const content = previous && contentFor(schema, node, { value: previous });
  return content?.length ? content : null;
};
/** The last answer of a field with other text in it, which the doctor may put back; null when there is none. */
const replaceable = (schema, node) => {
  if (CHOSEN.includes(node.attrs.kind) || isBlank(node)) return null;
  const content = previousContent(schema, node);
  const text = fragment => fragment.textBetween(0, fragment.size, '\n', '\n').trim();
  return content && text(Fragment.from(content)) !== text(node.content) ? previousOf(node) : null;
};
/** Its text came from a source other than the doctor: the field's own, or a statement's. */
const fromSource = node => {
  const other = source => source && source.kind !== 'doctor';
  let found = other(node.attrs.source);
  node.descendants(child => { found ||= child.marks.some(mark => mark.type.name === 'source' && other(mark.attrs)); });
  return !!found;
};
/** The last answer as the button names it: a checkbox's as a word. */
const previousTitle = (schema, node) => {
  if (node.attrs.kind !== 'checkbox') return previousOf(node);
  return previousContent(schema, node)[0].text === CHECKED ? 'Checked' : 'Not checked';
};
const hasRequest = node => typeof node.attrs.request === 'string';

/** The field the cursor is in, on or right after: `{ pos, node }`, or null. */
function fieldAtCursor({ selection }) {
  if (selection.node?.type.name === 'variable') return { pos: selection.from, node: selection.node };
  const { $from } = selection;
  for (let depth = $from.depth; depth > 0; depth--) {
    if ($from.node(depth).type.name === 'variable') return { pos: $from.before(depth), node: $from.node(depth) };
  }
  const before = $from.nodeBefore;
  return before?.type.name === 'variable' ? { pos: $from.pos - before.nodeSize, node: before } : null;
}

function requestField(doc, key) {
  let found = null;
  doc.descendants((node, pos) => {
    if (!found && node.type.name === 'variable' && node.attrs.key === key && hasRequest(node)) found = { pos, node };
    return !found;
  });
  return found;
}

function toRequestField(editor, key) {
  const field = requestField(editor.state.doc, key);
  if (field) editor.chain().focus().setTextSelection(field.pos + 1 + field.node.content.size).run();
}

function requestLine(editor, key, value) {
  return () => {
    const line = document.createElement('div');
    line.className = 'emeds-request';
    line.contentEditable = 'false';
    const input = document.createElement('input');
    input.type = 'text';
    input.value = value;
    input.placeholder = REQUEST_LABEL;
    input.setAttribute('aria-label', REQUEST_LABEL);
    input.dataset.requestKey = key;
    // Each key is written at once, outside Undo, so nothing is lost; leaving the line makes it one Undo step.
    let before = null;
    const write = (text, addToHistory) => {
      const field = requestField(editor.state.doc, key);
      if (field) editor.view.dispatch(editor.state.tr.setNodeAttribute(field.pos, 'request', text).setMeta('addToHistory', addToHistory));
    };
    input.addEventListener('focus', () => { before = requestField(editor.state.doc, key)?.node.attrs.request ?? null; });
    input.addEventListener('input', () => write(input.value, false));
    input.addEventListener('blur', () => {
      if (before === null || before === input.value) return;
      const [start, text] = [before, input.value];
      before = null;
      write(start, false);
      write(text, true);
    });
    input.addEventListener('keydown', event => {
      if (!['Enter', 'Escape'].includes(event.key)) return;
      event.preventDefault();
      input.blur();
      toRequestField(editor, key);
    });
    line.append(input);
    return line;
  };
}

function lastVisitHint(editor, text) {
  return (_view, getPos) => {
    const hint = document.createElement('button');
    hint.type = 'button';
    hint.className = 'emeds-last-answer';
    hint.tabIndex = -1;
    hint.textContent = `Last visit: ${text}`;
    hint.title = 'Take it (Alt+Enter)';
    hint.setAttribute('aria-label', `Take last visit's answer: ${text} (Alt+Enter)`);
    hint.addEventListener('mousedown', event => event.preventDefault());
    hint.addEventListener('click', () => {
      const $at = editor.state.doc.resolve(getPos());
      if ($at.nodeBefore?.type.name === 'variable') editor.chain().focus().takePrevious($at.pos - $at.nodeBefore.nodeSize).run();
    });
    return hint;
  };
}

/** Puts the last answer back over the field's text, as one Undo step of its own. */
function putBackPrevious(editor, pos) {
  editor.view.dispatch(closeHistory(editor.state.tr));
  const done = editor.chain().focus().takePrevious(pos, { replace: true }).run();
  editor.view.dispatch(closeHistory(editor.state.tr));
  return done;
}

function lastVisitControl(editor, text) {
  return (_view, getPos) => {
    const control = document.createElement('button');
    control.type = 'button';
    control.className = 'emeds-put-back';
    control.contentEditable = 'false';
    control.textContent = 'Last visit';
    control.title = text;
    control.setAttribute('aria-label', 'Use last visit\'s answer');
    const putBack = () => {
      const $at = editor.state.doc.resolve(getPos());
      const before = $at.nodeBefore;
      if (before?.type.name === 'variable' && replaceable(editor.schema, before)) putBackPrevious(editor, $at.pos - before.nodeSize);
    };
    control.addEventListener('mousedown', event => event.preventDefault());
    control.addEventListener('click', putBack);
    control.addEventListener('keydown', event => {
      if (!['Enter', ' '].includes(event.key)) return;
      event.preventDefault();
      putBack();
    });
    return control;
  };
}

/** In a note: the last visit's answer, taken with one key or click, and the line of a request to the AI. */
export const FollowupFields = Extension.create({
  name: 'followupFields',

  addOptions() {
    return { requests: false };
  },

  addCommands() {
    return {
      /**
       * Writes the field's last-visit answer into it as the doctor's. Without `pos`, the field at the cursor. Only into a
       * blank field, unless `replace` (a choice in the dropdown's list).
       */
      takePrevious: (pos, { replace = false } = {}) => ({ tr, dispatch }) => {
        const field = typeof pos === 'number' ? { pos, node: tr.doc.nodeAt(pos) } : fieldAtCursor(tr);
        if (!this.editor.isEditable || field?.node?.type.name !== 'variable') return false;
        if (!replace && !isBlank(field.node)) return false;
        const content = previousContent(tr.doc.type.schema, field.node);
        if (!content) return false;
        if (dispatch) {
          tr.replaceWith(field.pos + 1, field.pos + field.node.nodeSize - 1, content)
            .setNodeAttribute(field.pos, 'source', DOCTOR_SOURCE)
            .setMeta(FILL, true); // the source is new, not an edited one
          tr.setSelection(TextSelection.create(tr.doc, field.pos + tr.doc.nodeAt(field.pos).nodeSize));
        }
        return true;
      },
    };
  },

  addKeyboardShortcuts() {
    return {
      'Alt-Enter': ({ editor }) => {
        const field = fieldAtCursor(editor.state);
        if (!field || !editor.isEditable) return false;
        if (this.options.requests && hasRequest(field.node)) {
          const input = [...editor.view.dom.querySelectorAll('input[data-request-key]')]
            .find(element => element.dataset.requestKey === field.node.attrs.key);
          input?.focus();
          return !!input;
        }
        if (editor.commands.takePrevious(field.pos)) return true;
        return fromSource(field.node) && !!replaceable(editor.schema, field.node) && putBackPrevious(editor, field.pos);
      },
    };
  },

  addProseMirrorPlugins() {
    const { editor } = this;
    const { requests } = this.options;
    return [
      new Plugin({
        key: new PluginKey('followupFields'),
        props: {
          decorations({ doc }) {
            if (!editor.isEditable) return null;
            const decorations = [];
            doc.descendants((node, pos) => {
              if (node.type.name !== 'variable') return true;
              const previous = previousOf(node);
              if (isBlank(node) && !CHOSEN.includes(node.attrs.kind) && previousContent(doc.type.schema, node)) {
                decorations.push(Decoration.widget(pos + node.nodeSize, lastVisitHint(editor, previous), {
                  key: `last-answer-${previous}`, side: 1, ignoreSelection: true, stopEvent: () => true,
                }));
              }
              const replaced = replaceable(doc.type.schema, node);
              if (replaced) {
                decorations.push(Decoration.widget(pos + node.nodeSize, lastVisitControl(editor, previousTitle(doc.type.schema, node)), {
                  key: `last-visit-${replaced}`, side: 1, ignoreSelection: true, stopEvent: () => true,
                }));
              }
              if (requests && hasRequest(node)) {
                const { key } = node.attrs;
                decorations.push(Decoration.widget(doc.resolve(pos).before(), requestLine(editor, key, node.attrs.request), {
                  key: `request-${key}`, side: -1, ignoreSelection: true, stopEvent: () => true,
                }));
              }
              return false;
            });
            return DecorationSet.create(doc, decorations);
          },
        },
        // The line keeps its input while the doctor types; Undo and the like change it from here.
        view: () => ({
          update(view) {
            view.dom.querySelectorAll('input[data-request-key]').forEach(input => {
              const field = requestField(view.state.doc, input.dataset.requestKey);
              if (field && input !== document.activeElement && input.value !== field.node.attrs.request) input.value = field.node.attrs.request;
            });
          },
        }),
      }),
    ];
  },
});
