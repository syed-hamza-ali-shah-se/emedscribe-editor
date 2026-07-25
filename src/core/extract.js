import { walk, inlineText } from './doc.js';

/**
 * A note document's `variable` nodes as a key -> string map. First non-empty
 * occurrence of a key wins. Keys in `previousKeys` that the user deleted from
 * the document are reported as '' rather than dropped.
 */
export function extractValues(noteDoc, previousKeys = []) {
  const values = {};
  walk(noteDoc || {}, node => {
    if (node.type !== 'variable') return;
    const key = node.attrs && node.attrs.key;
    if (!key) return;
    const text = inlineText(node);
    if (!(key in values) || (!values[key].trim() && text.trim())) {
      values[key] = text;
    }
  });

  for (const key of previousKeys || []) {
    if (key.startsWith('__static_')) continue;
    if (!(key in values)) values[key] = '';
  }

  return values;
}
