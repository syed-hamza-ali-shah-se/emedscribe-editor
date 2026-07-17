// §2.6 of the architecture doc: noteDoc -> flat values map.

import { walk, inlineText } from './doc.js';

/**
 * Walks a note document and collects `variable` nodes into a key -> string map.
 *
 * - When a key appears more than once, the first non-empty occurrence wins
 *   (an empty first occurrence is overwritten by a later non-empty one).
 * - Keys listed in `previousKeys` (e.g. Object.keys of the note's stored
 *   updated_note) that no longer appear in the document — the user deleted the
 *   node — are reported as '' so the pipeline's empty->default logic and
 *   analytics keep working. Never emits `__static_*` keys.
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
