// §2.5 of the architecture doc: templateDoc ⊕ values -> noteDoc.

import { clone, walk, blocksOf, newBlockId, textToInline } from './doc.js';
import { formatVariableDisplay } from './values.js';

/**
 * Instantiates a template document with a flat values map. Variable nodes get
 * their content filled via formatVariableDisplay (empty -> default,
 * "not in records" -> default). blockIds are preserved; blocks that somehow
 * lack one get a fresh uuid so downstream merges always have identity.
 */
export function instantiate(templateDoc, values = {}) {
  const doc = clone(templateDoc) || { type: 'doc', content: [] };
  if (!Array.isArray(doc.content)) doc.content = [];

  for (const block of blocksOf(doc)) {
    block.attrs = block.attrs || {};
    if (!block.attrs.blockId) block.attrs.blockId = newBlockId();
  }

  walk(doc, node => {
    if (node.type !== 'variable') return;
    const attrs = node.attrs || {};
    const display = formatVariableDisplay(values[attrs.key], attrs.default);
    // Multi-line values (vitals, med lists) become text + hardBreak runs —
    // literal '\n' inside a text node does not survive DOM re-parsing.
    node.content = textToInline(display);
  });

  return doc;
}
