// Puts answers into a template's fields. Pure JSON, like core/.

import { clone, inlineText, textToInline, walk } from '../core/doc.js';
import { BLANK, CHECKED, UNCHECKED } from './values.js';

/** The answer as the field's text, or null when the field can't hold it. */
function valueFor({ kind, options = [] }, value) {
  if (kind === 'select') return options.includes(value) ? value : null;
  if (kind === 'multiselect') {
    const chosen = Array.isArray(value) ? value : [value];
    return chosen.length && chosen.every(choice => options.includes(choice))
      ? options.filter(option => chosen.includes(option)).join(', ')
      : null;
  }
  if (kind === 'checkbox') return typeof value === 'boolean' ? (value ? CHECKED : UNCHECKED) : null;
  if (kind === 'date') return /^\d{2}\/\d{2}\/\d{4}$/.test(value) ? value : null;
  return typeof value === 'string' && value.trim() ? value : null;
}

const sourceMark = ({ id, kind }) => ({ type: 'source', attrs: { id, kind } });

/**
 * A template and answers by field key, as a note. An answer is `{ value, source }`, or for a text field
 * `{ parts: [{ text, source }] }` when its statements have different sources. Fields without an answer stay blank;
 * so do fields whose answer isn't one of their choices, and those keys are returned in `rejected`.
 */
export function fillDocument(template, answers) {
  const doc = clone(template);
  const rejected = [];
  walk(doc, node => {
    if (node.type !== 'variable') return;
    node.attrs = { ...node.attrs, default: node.attrs.default || BLANK, source: null };
    node.content = [];
    const answer = answers[node.attrs.key];
    if (!answer) return;

    if (answer.parts && node.attrs.kind === 'text') {
      node.content = answer.parts.flatMap(({ text, source }) =>
        textToInline(text).map(piece =>
          source && piece.type === 'text' ? { ...piece, marks: [sourceMark(source)] } : piece));
      return;
    }
    const text = valueFor(node.attrs, answer.value);
    if (text === null) {
      rejected.push(node.attrs.key);
      return;
    }
    node.content = textToInline(text);
    node.attrs.source = answer.source || null;
  });
  return { doc, rejected };
}

/** How many fields the document has, and how many fields and `***` still need an answer. */
export function countBlanks(doc) {
  let fields = 0;
  let blanks = 0;
  const visit = node => {
    if (node.type === 'variable') {
      fields += 1;
      const text = inlineText(node);
      if (!text.trim() || text.includes(BLANK)) blanks += 1;
      return;
    }
    if (node.type === 'text') blanks += (node.text || '').split(BLANK).length - 1;
    (node.content || []).forEach(visit);
  };
  visit(doc || {});
  return { fields, blanks };
}
