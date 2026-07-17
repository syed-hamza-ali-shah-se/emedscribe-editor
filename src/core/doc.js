// Pure-JSON document utilities. No ProseMirror imports — these run anywhere
// (vitest node environment, background worker) on plain TipTap JSON.
//
// This module is the JS mirror of the backend's src/service/template_converter.py:
// templateTextToDoc / normalizeBlock / matchBlockIds must stay behaviorally
// identical to their Python counterparts so blockIds line up regardless of
// which side converted a template.

export const VARIABLE_RE = /{{\s*([\w_]+)(?:\s*\|\s*'((?:\\.|[^'\\])*)')?\s*}}/g;
export const BOLD_RE = /\*\*(.+?)\*\*/g;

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
  if (typeof structuredClone === 'function') return structuredClone(value);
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

/** Splits a single-line static run into text nodes, honoring **bold** spans. */
function boldAwareTextNodes(text) {
  const nodes = [];
  let last = 0;
  const re = new RegExp(BOLD_RE.source, 'g');
  let match;
  while ((match = re.exec(text)) !== null) {
    if (match.index > last) nodes.push({ type: 'text', text: text.slice(last, match.index) });
    nodes.push({ type: 'text', text: match[1], marks: [{ type: 'bold' }] });
    last = match.index + match[0].length;
  }
  if (last < text.length) nodes.push({ type: 'text', text: text.slice(last) });
  // ProseMirror forbids empty text nodes
  return nodes.filter(n => n.text);
}

function variableNodeFromLegacy(key, rawDefault) {
  const raw = (rawDefault || '').replace(/\\'/g, "'");
  const options = raw ? raw.split('||').map(o => o.trim()).filter(Boolean) : [];
  const kind = options.length > 1 ? 'multiselect' : 'text';
  return {
    type: 'variable',
    attrs: {
      key,
      kind,
      options: kind === 'multiselect' ? options : [],
      default: options[0] || '',
      label: null,
    },
    content: [],
  };
}

/**
 * Converts a legacy text template ({{ var | 'default||opt2' }} syntax) into a
 * TipTap document. Mirrors template_text_to_doc() on the backend.
 * `blockIdFactory` is injectable for deterministic tests.
 */
export function templateTextToDoc(text, blockIdFactory = newBlockId) {
  const paragraphs = [[]];

  const pushStatic = (segment) => {
    const lines = segment.split('\n');
    lines.forEach((line, i) => {
      if (i > 0) paragraphs.push([]);
      paragraphs[paragraphs.length - 1].push(...boldAwareTextNodes(line));
    });
  };

  const source = text || '';
  const re = new RegExp(VARIABLE_RE.source, 'g');
  let last = 0;
  let match;
  while ((match = re.exec(source)) !== null) {
    if (match.index > last) pushStatic(source.slice(last, match.index));
    paragraphs[paragraphs.length - 1].push(variableNodeFromLegacy(match[1], match[2]));
    last = match.index + match[0].length;
  }
  if (last < source.length) pushStatic(source.slice(last));

  const content = paragraphs.map(inline => {
    const block = { type: 'paragraph', attrs: { blockId: blockIdFactory() } };
    if (inline.length) block.content = inline;
    return block;
  });
  return { type: 'doc', content };
}

/**
 * Stable fingerprint of a block's content, ignoring blockId — used to match
 * identical blocks across two templates. Must stay identical to the backend's
 * _normalize_block().
 */
export function normalizeBlock(block) {
  const parts = [];
  for (const node of (block && block.content) || []) {
    if (node.type === 'text') {
      const bold = (node.marks || []).some(m => m.type === 'bold');
      parts.push(`t:${bold ? 'b' : ''}${node.text || ''}`);
    } else if (node.type === 'variable') {
      const attrs = node.attrs || {};
      parts.push(
        `v:${attrs.key}|${attrs.kind}|${(attrs.options || []).join('||')}|${attrs.default ?? ''}`
      );
    } else {
      parts.push(`o:${node.type}`);
    }
  }
  return parts.join(' ');
}

/**
 * Returns a copy of `targetDoc` where every block whose normalized content is
 * identical to a block in `sourceDoc` reuses that block's blockId. Matching is
 * in-order and one-to-one: each source block is consumed at most once, so
 * repeated identical blocks pair up positionally.
 */
export function matchBlockIds(sourceDoc, targetDoc) {
  const pool = new Map();
  for (const block of blocksOf(sourceDoc)) {
    const id = blockIdOf(block);
    if (!id) continue;
    const fp = normalizeBlock(block);
    if (!pool.has(fp)) pool.set(fp, []);
    pool.get(fp).push(id);
  }

  const result = clone(targetDoc);
  for (const block of blocksOf(result)) {
    const ids = pool.get(normalizeBlock(block));
    if (ids && ids.length) {
      block.attrs = block.attrs || {};
      block.attrs.blockId = ids.shift();
    }
  }
  return result;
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
