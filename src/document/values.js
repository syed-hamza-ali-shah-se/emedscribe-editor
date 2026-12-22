import { inlineText } from '../core/doc.js';

export const BLANK = '***';
export const CHECKED = '☑';
export const UNCHECKED = '☐';

export const plainLines = text => String(text ?? '').replace(/\r\n?/g, '\n');
export const sameSource = (a, b) => (a?.id ?? null) === (b?.id ?? null) && (a?.kind ?? null) === (b?.kind ?? null);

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
