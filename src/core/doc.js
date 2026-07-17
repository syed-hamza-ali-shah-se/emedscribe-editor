// Pure-JSON document utilities. No ProseMirror imports — these run anywhere
// (vitest node environment, background worker) on plain TipTap JSON.

export function newBlockId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  // RFC-4122-ish fallback for older runtimes.
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}

export function clone(value) {
  if (value == null) return value;
  if (typeof structuredClone === 'function') {
    try {
      return structuredClone(value);
    } catch {
      // Vue/Pinia reactive proxies (e.g. a template's content_json read
      // straight from a store) are not structured-cloneable and throw
      // DataCloneError. Documents are plain JSON, and JSON.stringify sees
      // through proxies, so the round trip below is an equivalent deep copy.
    }
  }
  return JSON.parse(JSON.stringify(value));
}

/** Depth-first visit of a node and all of its content children. */
export function walk(node, fn) {
  if (!node || typeof node !== 'object') return;
  fn(node);
  for (const child of node.content || []) walk(child, fn);
}

export function blocksOf(doc) {
  return (doc && doc.content) || [];
}

export function blockIdOf(block) {
  return (block && block.attrs && block.attrs.blockId) || null;
}

/** Concatenated text of a node's inline content; hardBreak -> '\n'. */
export function inlineText(node) {
  let out = '';
  for (const child of (node && node.content) || []) {
    if (child.type === 'text') out += child.text || '';
    else if (child.type === 'hardBreak') out += '\n';
    else out += inlineText(child);
  }
  return out;
}

/**
 * Splits any text node containing a literal '\n' into text + hardBreak runs
 * (marks preserved on the text pieces). Early documents and generated values
 * stored newlines as raw '\n' inside a single text node; those render fine
 * until ProseMirror re-parses the DOM (first edit, or any class flip on the
 * node), which collapses them to spaces. Normalizing on load makes the line
 * breaks real hardBreak nodes, which survive editing.
 */
export function normalizeNewlines(doc) {
  if (!doc || typeof doc !== 'object') return doc;
  const out = clone(doc);
  const fix = node => {
    if (!Array.isArray(node.content)) return;
    node.content.forEach(fix);
    if (!node.content.some(c => c.type === 'text' && (c.text || '').includes('\n'))) return;
    node.content = node.content.flatMap(c => {
      if (c.type !== 'text' || !(c.text || '').includes('\n')) return [c];
      return textToInline(c.text).map(piece =>
        piece.type === 'text' && c.marks ? { ...piece, marks: c.marks } : piece
      );
    });
  };
  fix(out);
  return out;
}

/** A plain string (possibly multi-line) -> inline nodes with hardBreaks. */
export function textToInline(text) {
  const nodes = [];
  const lines = String(text ?? '').split('\n');
  lines.forEach((line, i) => {
    if (i > 0) nodes.push({ type: 'hardBreak' });
    if (line) nodes.push({ type: 'text', text: line });
  });
  return nodes;
}

/** All variable nodes' attrs in document order, first occurrence per key. */
export function extractVariables(doc) {
  const seen = new Set();
  const variables = [];
  walk(doc || {}, node => {
    if (node.type === 'variable') {
      const attrs = node.attrs || {};
      if (attrs.key && !seen.has(attrs.key)) {
        seen.add(attrs.key);
        variables.push(attrs);
      }
    }
  });
  return variables;
}

/** All variable keys appearing in a document, in order, deduped. */
export function extractVariableKeys(doc) {
  return extractVariables(doc).map(v => v.key);
}
