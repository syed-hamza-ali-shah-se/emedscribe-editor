// Sections of a document: a heading of level 2 or 3 with everything up to the next heading of the same or a higher
// level. Level 1 is the title. Pure JSON, like core/. Sections are worked out from the headings and never stored.

import { blocksOf, clone, inlineText, walk } from '../core/doc.js';
import { BLANK } from './values.js';

const levelOf = block => (block.type === 'heading' ? block.attrs?.level || 1 : 0);
const idOf = block => block.attrs?.blockId || null;

/** Text or a field, also a blank one. A heading or line emptied by hand has none. */
function hasContent(block) {
  let found = false;
  walk(block, node => { found ||= node.type === 'variable' || !!node.text?.trim(); });
  return found;
}

/** Every heading, the title too: `{ id, title, level, index, end, parent }`, its blocks being `index` up to `end`. */
function outline(doc) {
  const blocks = blocksOf(doc);
  const headings = [];
  blocks.forEach((block, index) => {
    const level = levelOf(block);
    if (!level) return;
    const next = blocks.findIndex((other, i) => i > index && levelOf(other) && levelOf(other) <= level);
    headings.push({
      id: idOf(block),
      title: inlineText(block).trim(),
      level,
      index,
      end: next === -1 ? blocks.length : next,
      parent: headings.findLast(other => other.level < level && other.end > index) || null,
    });
  });
  return headings;
}

const isSection = heading => heading.level > 1;

export const sectionsOf = doc => outline(doc).filter(isSection);

/** The innermost section that holds the block at `index`, or null. */
export const sectionAt = (doc, index) =>
  sectionsOf(doc).findLast(section => section.index <= index && index < section.end) || null;

/** The section it changes places with when it moves up (-1) or down (1), or null. */
export const neighbourOf = (doc, section, direction) =>
  sectionsOf(doc).find(other => other.level === section.level
    && (direction < 0 ? other.end === section.index : other.index === section.end)) || null;

/** The template's sections of which no block with content is left in the document. One inside another missing one isn't listed. */
export function missingSections(doc, template) {
  const present = new Set();
  walk(doc, node => { if (hasContent(node)) present.add(idOf(node)); });
  const blocks = blocksOf(template);
  const missing = new Set();
  return sectionsOf(template).filter(section => {
    if (missing.has(section.parent)) {
      missing.add(section);
      return false;
    }
    if (!section.id || blocks.slice(section.index, section.end).some(block => present.has(idOf(block)))) return false;
    missing.add(section);
    return true;
  });
}

/** The block index where a template's section belongs in the document: after the one before it, or else before the next. */
export function placeFor(doc, template, id) {
  const headings = outline(template);
  const section = headings.find(heading => heading.id === id);
  const current = outline(doc);
  const inDoc = heading => heading && current.find(other => other.id === heading.id && other.level === heading.level);

  const siblings = headings.filter(other => other.level === section.level && other.parent === section.parent);
  const at = siblings.indexOf(section);
  const before = siblings.slice(0, at).findLast(inDoc);
  if (before) return inDoc(before).end;
  const after = siblings.slice(at + 1).find(inDoc);
  if (after) return inDoc(after).index;

  // None of its neighbours is left: the end of its parent, but not inside a larger section there.
  const parent = inDoc(section.parent);
  const start = parent ? parent.index + 1 : 0;
  const end = parent ? parent.end : blocksOf(doc).length;
  const larger = current.find(other => isSection(other) && other.level < section.level
    && other.index >= start && other.index < end);
  return larger ? larger.index : end;
}

/** A template's section as blocks with their own ids and blank fields. */
export function blankSection(template, id) {
  const section = sectionsOf(template).find(other => other.id === id);
  const blocks = clone(blocksOf(template).slice(section.index, section.end));
  blocks.forEach(block => walk(block, node => {
    if (node.type !== 'variable') return;
    node.attrs = { ...node.attrs, default: node.attrs.default || BLANK, source: null };
    node.content = [];
  }));
  return blocks;
}
