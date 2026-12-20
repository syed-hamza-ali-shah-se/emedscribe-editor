import { closeHistory } from '@tiptap/pm/history';
import { textToInline } from '../core/doc.js';
import { composeVariableValue } from '../core/values.js';
import { FILL } from './transactions.js';
import { BLANK, CHECKED, UNCHECKED } from './values.js';

const isBlank = node => ['', BLANK].includes(node.textContent.trim());
const isEmpty = value => value === null || value === undefined || value === '' || (Array.isArray(value) && !value.length);

/** The value as the field's text: '' for no value, null when the field can't hold it. */
function textFor({ kind, options }, value) {
  if (isEmpty(value)) return '';
  if (kind === 'select' || kind === 'multiselect') {
    const chosen = (Array.isArray(value) ? value : [value]).map(choice => String(choice).trim()).filter(Boolean);
    return composeVariableValue(chosen, chosen.filter(choice => !(options || []).includes(choice)).join(', '), options);
  }
  if (kind === 'checkbox') return { true: CHECKED, false: UNCHECKED, [CHECKED]: CHECKED, [UNCHECKED]: UNCHECKED }[value] ?? null;
  if (kind === 'date') return /^\d{2}\/\d{2}\/\d{4}$/.test(value) ? value : null;
  return typeof value === 'string' ? value.trim() && value : null;
}

function contentFor(schema, node, answer) {
  const piece = (marks = []) => ({ type, text }) => (type === 'hardBreak' ? schema.nodes.hardBreak.create() : schema.text(text, marks));
  if (answer.parts) {
    if (node.attrs.kind !== 'text' || !Array.isArray(answer.parts)) return null;
    return answer.parts.flatMap(({ text, source }) => {
      if (typeof text !== 'string') return [];
      return textToInline(text).map(piece(source ? [schema.marks.source.create(source)] : []));
    });
  }
  const text = textFor(node.attrs, answer.value);
  return text === null ? null : textToInline(text).map(piece());
}

/**
 * Fills fields by key with `answers`: `{ [key]: { value, source } }`, or for a text field `{ parts: [{ text, source }] }`
 * when its statements have different sources. As one step, which one Undo takes back. Only a blank field (empty or
 * `***`) is filled, so the doctor's text is never replaced, and a field with no value stays blank. Returns the keys
 * `filled`, `kept` (the field has text) and `rejected` (the field can't hold the value).
 */
export function fillFields(editor, answers) {
  const { state, view } = editor;
  const found = { filled: new Set(), kept: new Set(), rejected: new Set() };
  const changes = [];
  state.doc.descendants((node, pos) => {
    if (node.type.name !== 'variable') return true;
    const answer = answers[node.attrs.key];
    if (!answer || typeof answer !== 'object') return false;
    const content = contentFor(state.schema, node, answer);
    if (content === null) found.rejected.add(node.attrs.key);
    else if (!content.length) return false;
    else if (!isBlank(node)) found.kept.add(node.attrs.key);
    else {
      found.filled.add(node.attrs.key);
      changes.push({ pos, node, content, source: answer.parts ? null : answer.source || null });
    }
    return false;
  });

  if (changes.length) {
    const { tr } = state;
    changes.reverse().forEach(({ pos, node, content, source }) => {
      tr.setNodeAttribute(pos, 'source', source).replaceWith(pos + 1, pos + node.nodeSize - 1, content);
    });
    view.dispatch(closeHistory(tr.setMeta(FILL, true)));
    // What is typed next is its own step too.
    view.dispatch(closeHistory(view.state.tr));
  }
  return Object.fromEntries(Object.entries(found).map(([name, keys]) => [name, [...keys]]));
}
