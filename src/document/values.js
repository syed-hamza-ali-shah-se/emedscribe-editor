import { inlineText } from '../core/doc.js';

export const BLANK = '***';
export const CHECKED = '☑';
export const UNCHECKED = '☐';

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
