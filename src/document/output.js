// A document as rich HTML and as plain text, for pasting into an EMR or Word. Styles are inline: nothing else survives.

import { blocksOf, inlineText } from '../core/doc.js';
import { BLANK } from './values.js';

const HIGHLIGHT = '#fef08a';
const CELL_STYLE = 'border:1px solid #9ca3af;padding:4px 8px;vertical-align:top';
const HEADING_SIZES = { 1: '16pt', 2: '13pt', 3: '11pt' };
const ALIGNMENTS = ['center', 'right', 'justify'];
const COLOR = /^(#[0-9a-f]{3,8}|rgba?\([\d\s.,%]+\)|[a-z]+)$/i;
const FONT_SIZE = /^\d+(\.\d+)?(pt|px|em|rem|%)$/;
const FONT_FAMILY = /^[\w\s,'"-]+$/;
const MAX_VALUE_LENGTH = 100;
const POINTS_PER_UNIT = { pt: 1, px: 0.75, em: 11, rem: 11, '%': 0.11 };
const MIN_POINTS = 6;
const MAX_POINTS = 72;
const INVISIBLE = /^(transparent|rgba\(.*,\s*0(\.0*)?\s*\)|#[0-9a-f]{3}0|#[0-9a-f]{6}00)$/i;

export const fieldText = node => {
  const text = inlineText(node);
  return text.trim() ? text : node.attrs?.default || BLANK;
};

const cssValue = (value, pattern) => {
  const text = String(value ?? '').trim();
  return text.length <= MAX_VALUE_LENGTH && pattern.test(text) ? text : null;
};

const textColor = value => {
  const color = cssValue(value, COLOR);
  return color && !INVISIBLE.test(color) ? color : null;
};

const fontSize = value => {
  const size = cssValue(value, FONT_SIZE);
  if (!size) return null;
  const [, number, unit] = size.match(/^([\d.]+)(\D+)$/);
  const points = Number(number) * POINTS_PER_UNIT[unit];
  return points >= MIN_POINTS && points <= MAX_POINTS ? size : null;
};

const escapeHtml = value => String(value ?? '')
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;');

function styled(html, marks = []) {
  return marks.reduce((inner, { type, attrs = {} }) => {
    if (type === 'bold') return `<b>${inner}</b>`;
    if (type === 'italic') return `<i>${inner}</i>`;
    if (type === 'underline') return `<u>${inner}</u>`;
    if (type === 'strike') return `<s>${inner}</s>`;
    if (type === 'highlight') {
      return `<span style="background-color:${escapeHtml(cssValue(attrs.color, COLOR) || HIGHLIGHT)}">${inner}</span>`;
    }
    if (type === 'textStyle') {
      const style = [
        ['color', textColor(attrs.color)],
        ['font-size', fontSize(attrs.fontSize)],
        ['font-family', cssValue(attrs.fontFamily, FONT_FAMILY)],
      ]
        .filter(([, value]) => value)
        .map(([name, value]) => `${name}:${escapeHtml(value)}`)
        .join(';');
      return style ? `<span style="${style}">${inner}</span>` : inner;
    }
    return inner;
  }, html);
}

function inlineHtml(nodes = []) {
  return nodes.map(node => {
    if (node.type === 'hardBreak') return '<br>';
    if (node.type === 'text') return styled(escapeHtml(node.text).replace(/ {2}/g, ' &nbsp;'), node.marks);
    if (node.type !== 'variable') return '';
    const inner = inlineText(node).trim() ? inlineHtml(node.content) : escapeHtml(fieldText(node));
    return styled(inner, node.marks);
  }).join('');
}

function blockHtml(node) {
  const align = ALIGNMENTS.includes(node.attrs?.textAlign) ? `;text-align:${node.attrs.textAlign}` : '';
  const children = () => blocksOf(node).map(blockHtml).join('');
  switch (node.type) {
    case 'paragraph':
      return `<p style="margin:0${align}">${inlineHtml(node.content) || '<br>'}</p>`;
    case 'heading': {
      const level = node.attrs?.level;
      const size = Object.hasOwn(HEADING_SIZES, level) ? HEADING_SIZES[level] : '11pt';
      return `<p style="margin:8px 0 2px${align}"><b><span style="font-size:${size}">${inlineHtml(node.content)}</span></b></p>`;
    }
    case 'bulletList':
      return `<ul style="margin:0">${children()}</ul>`;
    case 'orderedList':
      return `<ol style="margin:0" start="${Number(node.attrs?.start) || 1}">${children()}</ol>`;
    case 'listItem':
      return `<li>${children()}</li>`;
    case 'table':
      return `<table style="border-collapse:collapse;width:100%">${children()}</table>`;
    case 'tableRow':
      return `<tr>${children()}</tr>`;
    case 'tableHeader':
    case 'tableCell': {
      const tag = node.type === 'tableHeader' ? 'th' : 'td';
      const { colspan = 1, rowspan = 1 } = node.attrs || {};
      return `<${tag} colspan="${Number(colspan)}" rowspan="${Number(rowspan)}" style="${CELL_STYLE};text-align:left">${children()}</${tag}>`;
    }
    case 'horizontalRule':
      return '<hr>';
    default:
      return children();
  }
}

export function toDocumentHtml(doc) {
  return `<div style="font-family:Calibri,Arial,sans-serif;font-size:11pt">${blocksOf(doc).map(blockHtml).join('')}</div>`;
}

const inlinePlain = (nodes = []) => nodes
  .map(node => (node.type === 'hardBreak' ? '\n' : node.type === 'variable' ? fieldText(node) : node.text || ''))
  .join('');

function listLines(node, indent) {
  return blocksOf(node).flatMap((item, index) => {
    const bullet = node.type === 'orderedList' ? `${(Number(node.attrs?.start) || 1) + index}. ` : '- ';
    const pad = ' '.repeat(bullet.length);
    return blocksOf(item)
      .flatMap(block => blockLines(block, ''))
      .map((line, i) => indent + (i === 0 ? bullet : pad) + line);
  });
}

function blockLines(node, indent) {
  if (node.type === 'bulletList' || node.type === 'orderedList') return listLines(node, indent);
  if (node.type === 'table') {
    return linesOf(blocksOf(node));
  }
  if (node.type === 'tableRow') {
    return [blocksOf(node).map(cell => linesOf(blocksOf(cell)).join('; ')).join(' | ')];
  }
  if (node.type === 'listItem') return linesOf(blocksOf(node));
  if (node.type === 'variable') return [fieldText(node)];
  if (node.type === 'horizontalRule') return ['-----'];
  const lines = inlinePlain(node.content).split('\n').map(line => indent + line);
  return node.type === 'heading' ? ['', ...lines] : lines;
}

/** Plain text lines of blocks, or of any part of a document that can be copied. */
export function linesOf(nodes) {
  return nodes.flatMap(node => blockLines(node, ''));
}

export function toDocumentText(doc) {
  return linesOf(blocksOf(doc)).join('\n').trim();
}
