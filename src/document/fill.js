import { closeHistory } from '@tiptap/pm/history';
import { textToInline } from '../core/doc.js';
import { composeVariableValue, parseVariableValue } from '../core/values.js';
import { FILL } from './transactions.js';
import { BLANK, CHECKED, UNCHECKED } from './values.js';

const isBlank = node => ['', BLANK].includes(node.textContent.trim());
const isEmpty = value => value === null || value === undefined || value === '' || (Array.isArray(value) && !value.length);
const lines = text => text.replace(/\r\n?/g, '\n');

function isDate(text) {
  const [, month, day, year] = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(text) || [];
  const date = new Date(Number(year), Number(month) - 1, Number(day));
  return !!year && date.getMonth() === Number(month) - 1 && date.getDate() === Number(day);
}

/** The value as the field's text: '' for no value, null when the field can't hold it. */
function textFor({ kind, options }, value) {
  if (isEmpty(value)) return '';
  if (kind === 'select' || kind === 'multiselect') {
    const list = Array.isArray(value) ? value : [value];
    if (!list.every(choice => typeof choice === 'string' || Number.isFinite(choice))) return null;
    const chosen = list.map(choice => lines(String(choice)).replace(/\n/g, ' ').trim()).filter(Boolean);
    return composeVariableValue(chosen, chosen.filter(choice => !(options || []).includes(choice)).join(', '), options);
  }
  if (kind === 'checkbox') return { true: CHECKED, false: UNCHECKED, [CHECKED]: CHECKED, [UNCHECKED]: UNCHECKED }[value] ?? null;
  if (kind === 'date') return typeof value === 'string' && isDate(value) ? value : null;
  return typeof value === 'string' ? value.trim() && lines(value) : null;
}

/** Whether a field that isn't free text can hold `text` as it is: a blank, or what a click in it would write. */
export function holds(attrs, text) {
  if (text === BLANK) return true;
  const { selected, custom } = parseVariableValue(text, attrs.options);
  const isChoice = ['select', 'multiselect'].includes(attrs.kind);
  return textFor(attrs, isChoice ? [...selected, custom] : text) === text;
}

/** A field's new content for `answer` (see fillFields), or null when the field can't hold it. */
export function contentFor(schema, node, answer) {
  const piece = (marks = []) => ({ type, text }) => (type === 'hardBreak' ? schema.nodes.hardBreak.create() : schema.text(text, marks));
  if (answer.parts) {
    if (node.attrs.kind !== 'text' || !Array.isArray(answer.parts)) return null;
    return answer.parts.flatMap(({ text, source }) => {
      if (typeof text !== 'string') return [];
      return textToInline(lines(text)).map(piece(source ? [schema.marks.source.create(source)] : []));
    });
  }
  const text = textFor(node.attrs, answer.value);
  return text === null ? null : textToInline(text).map(piece());
}

/** The doctor is in it: the cursor is in or next to it, or its menu is open. */
function isHeld({ state, view }, pos, node) {
  const { from, to } = state.selection;
  return (from <= pos + node.nodeSize && to > pos) || !!view.nodeDOM(pos)?.classList?.contains('is-open');
}

/**
 * Fills fields by key with `answers`: `{ [key]: { value, source } }`, or for a text field `{ parts: [{ text, source }] }`
 * when its statements have different sources. As one step, which one Undo takes back. Only a blank field (empty or
 * `***`) that the doctor is not in is filled, and only in a note the doctor can edit. Returns keys, each in one list:
 * `filled` (at least one of its fields), `rejected` (a blank field can't hold the value) or `kept` (its fields have
 * text, the doctor is in them, or the note can't be edited).
 */
export function fillFields(editor, answers) {
  const { state, view } = editor;
  const fillable = editor.isEditable && !state.schema.nodes.variable.spec.atom;
  const found = { filled: new Set(), rejected: new Set(), kept: new Set() };
  const changes = [];
  state.doc.descendants((node, pos) => {
    if (node.type.name !== 'variable') return true;
    const { key } = node.attrs;
    const answer = answers[key];
    if (!answer || typeof answer !== 'object') return false;
    if (!fillable || !isBlank(node) || isHeld(editor, pos, node)) {
      found.kept.add(key);
      return false;
    }
    const content = contentFor(state.schema, node, answer);
    if (content === null) found.rejected.add(key);
    else if (content.length) {
      found.filled.add(key);
      changes.push({ pos, node, content, source: answer.parts ? null : answer.source || null });
    }
    return false;
  });

  if (changes.length) {
    const { tr } = state;
    changes.reverse().forEach(({ pos, node, content, source }) => {
      tr.replaceWith(pos + 1, pos + node.nodeSize - 1, content).setNodeAttribute(pos, 'source', source);
    });
    // Its own step: not joined to what the doctor did just before, or does just after.
    view.dispatch(closeHistory(tr.setMeta(FILL, true)));
    view.dispatch(closeHistory(view.state.tr));
  }
  const { filled, rejected, kept } = found;
  return {
    filled: [...filled],
    rejected: [...rejected].filter(key => !filled.has(key)),
    kept: [...kept].filter(key => !filled.has(key) && !rejected.has(key)),
  };
}
