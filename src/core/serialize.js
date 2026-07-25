// Copy & Save output: the note as rich HTML and as plain text.

import { blocksOf, inlineText } from './doc.js';
import { formatVariableDisplay } from './values.js';

function variableDisplay(node) {
  const attrs = node.attrs || {};
  return formatVariableDisplay(inlineText(node), attrs.default);
}

function inlineToPlain(nodes) {
  let out = '';
  for (const node of nodes || []) {
    if (node.type === 'text') out += node.text || '';
    else if (node.type === 'hardBreak') out += '\n';
    else if (node.type === 'variable') out += variableDisplay(node);
    else if (node.content) out += inlineToPlain(node.content);
  }
  return out;
}

/**
 * text/plain rendition: '\n' between blocks; empty variables serialize as
 * their default (preserving the legacy save-time backfill behavior).
 */
export function toPlainText(doc) {
  return blocksOf(doc).map(block => inlineToPlain(block.content)).join('\n');
}

const escapeHtml = s => String(s ?? '')
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;');

function inlineToHtml(nodes) {
  let out = '';
  for (const node of nodes || []) {
    if (node.type === 'text') {
      const marks = node.marks || [];
      let text = escapeHtml(node.text || '').replace(/\n/g, '<br>');
      if (marks.some(m => m.type === 'bold')) text = `<b>${text}</b>`;
      // Inline background-color (not <mark>) so Word / Google Docs keep it.
      if (marks.some(m => m.type === 'highlight')) {
        text = `<span style="background-color:#ffff00">${text}</span>`;
      }
      out += text;
    } else if (node.type === 'hardBreak') {
      out += '<br>';
    } else if (node.type === 'variable') {
      out += escapeHtml(variableDisplay(node)).replace(/\n/g, '<br>');
    } else if (node.content) {
      out += inlineToHtml(node.content);
    }
  }
  return out;
}

/**
 * text/html rendition for Word / rich EMR fields: real <b>, <br> between
 * blocks, variable-chip styling stripped. Matches the legacy renderer's
 * clipboard wrapper.
 */
export function toClipboardHtml(doc) {
  const body = blocksOf(doc).map(block => inlineToHtml(block.content)).join('<br>');
  return `<div style="font-family:Georgia,serif">${body}</div>`;
}
