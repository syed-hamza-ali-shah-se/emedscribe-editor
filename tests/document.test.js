// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import {
  BLANK, CHECKED, countBlanks, createDocumentEditor, fillDocument, toDocumentHtml, toDocumentText,
} from '../src/document/index.js';
import { b, br, doc, p, t } from './helpers.js';

const field = (key, attrs = {}) => ({ type: 'variable', attrs: { key, kind: 'text', options: [], default: BLANK, ...attrs } });
const record = { id: 'r1', kind: 'file' };
const cell = (type, text) => ({ type, content: [p(null, t(text))] });
const item = (...content) => ({ type: 'listItem', content: [p(null, ...content)] });

const fillOne = (node, answer) => {
  const filled = fillDocument(doc(p('b1', node)), { [node.attrs.key]: answer });
  return { ...filled, text: toDocumentText(filled.doc) };
};

describe('fillDocument', () => {
  it('leaves fields without an answer blank, never their first choice', () => {
    const { doc: note } = fillDocument(doc(p('b1', field('lungs', { kind: 'select', options: ['Clear', 'Wheezes'] }))), {});
    expect(toDocumentText(note)).toBe(BLANK);
    expect(countBlanks(note)).toEqual({ fields: 1, blanks: 1 });
  });

  it.each([
    ['select', ['Poor', 'Good'], 'Very good'],
    ['multiselect', ['PT', 'OT'], ['PT', 'Yoga']],
    ['multiselect', ['PT', 'OT'], []],
    ['checkbox', [], 'yes'],
    ['date', [], 'last week'],
  ])('rejects an answer a %s field cannot hold', (kind, options, value) => {
    const { text, rejected } = fillOne(field('x', { kind, options }), { value });
    expect(rejected).toEqual(['x']);
    expect(text).toBe(BLANK);
  });

  it('fills every kind of field', () => {
    expect(fillOne(field('x'), { value: 'one\ntwo' }).text).toBe('one\ntwo');
    expect(fillOne(field('x', { kind: 'select', options: ['A', 'B'] }), { value: 'B' }).text).toBe('B');
    expect(fillOne(field('x', { kind: 'multiselect', options: ['A', 'B', 'C'] }), { value: ['C', 'A'] }).text).toBe('A, C');
    expect(fillOne(field('x', { kind: 'checkbox' }), { value: true }).text).toBe(CHECKED);
    expect(fillOne(field('x', { kind: 'date' }), { value: '12/05/2026' }).text).toBe('12/05/2026');
  });

  it('does not change the template', () => {
    const template = doc(p('b1', field('x')));
    const before = structuredClone(template);
    fillDocument(template, { x: { value: 'new' } });
    expect(template).toEqual(before);
  });
});

describe('copying out', () => {
  const note = doc(
    { type: 'heading', attrs: { level: 2 }, content: [t('Function')] },
    { type: 'table', content: [
      { type: 'tableRow', content: [cell('tableHeader', 'Activity'), cell('tableHeader', 'Now')] },
      { type: 'tableRow', content: [cell('tableCell', 'Walking'), { type: 'tableCell', content: [p(null, t('<20 feet'), br(), t('walker'))] }] },
    ] },
    { type: 'orderedList', content: [item(t('first'), br(), t('more')), item(b('second'))] },
    { type: 'bulletList', content: [item(t('point'))] },
  );

  it('keeps tables and lists readable as plain text', () => {
    expect(toDocumentText(note)).toBe(
      'Function\nActivity | Now\nWalking | <20 feet; walker\n1. first\n   more\n2. second\n- point',
    );
  });

  it('writes real tables, lists and escaped text as HTML', () => {
    const html = toDocumentHtml(note);
    expect(html).toContain('<table');
    expect(html).toContain('&lt;20 feet');
    expect(html).toContain('<ol');
    expect(html).toContain('<b>second</b>');
  });

  it('never carries sources or field markup', () => {
    const { doc: filled } = fillDocument(doc(p('b1', field('x'))), { x: { value: 'Fracture', source: record } });
    expect(toDocumentHtml(filled)).not.toMatch(/source|data-|r1/);
  });
});

describe('document editor', () => {
  const open = (content, mode) => createDocumentEditor({ content, mode });
  const sources = editor => {
    const ids = [];
    editor.state.doc.descendants(node => {
      ids.push(...node.marks.filter(mark => mark.type.name === 'source').map(mark => mark.attrs.id));
    });
    return ids;
  };
  const filled = () => fillDocument(doc(p('b1', t('Course: '), field('x'))), {
    x: { parts: [{ text: 'Fell at home.', source: record }, { text: ' ' }, { text: 'Had surgery.', source: { id: 'r2', kind: 'file' } }] },
  }).doc;

  it('keeps fields, instructions and sources through a round trip', () => {
    const template = open(doc(p('b1', field('x', { instruction: 'Short.' }))), 'template');
    expect(template.getJSON().content[0].content[0].attrs.instruction).toBe('Short.');
    template.destroy();
    const note = open(filled());
    expect(sources(note)).toEqual(['r1', 'r2']);
    note.destroy();
  });

  it.each([
    ['typing inside it', (editor, at) => editor.view.dispatch(editor.state.tr.insertText('X', at + 4))],
    ['deleting its last letter', (editor, at) => editor.view.dispatch(editor.state.tr.delete(at + 12, at + 13))],
    ['deleting its first letter', (editor, at) => editor.view.dispatch(editor.state.tr.delete(at, at + 1))],
  ])('drops only the edited statement\'s source after %s', (_name, edit) => {
    const editor = open(filled());
    let at = null;
    editor.state.doc.descendants((node, pos) => { if (node.text === 'Fell at home.') at = pos; });
    edit(editor, at);
    expect(sources(editor)).toEqual(['r2']);
    editor.commands.undo();
    expect(sources(editor)).toEqual(['r1', 'r2']);
    editor.destroy();
  });

  it('drops a field\'s source when its value changes, and only that field\'s', () => {
    const editor = open(fillDocument(doc(p('b1', field('x'), t(' and '), field('y'))), {
      x: { value: 'one', source: record }, y: { value: 'two', source: record },
    }).doc);
    const fieldSources = () => editor.getJSON().content[0].content.filter(node => node.attrs).map(node => node.attrs.source?.id);
    expect(fieldSources()).toEqual(['r1', 'r1']);
    editor.view.dispatch(editor.state.tr.insertText('X', 3));
    expect(fieldSources()).toEqual([undefined, 'r1']);
    editor.destroy();
  });

  it('keeps sources when text is only formatted', () => {
    const editor = open(filled());
    editor.chain().selectAll().setMark('bold').run();
    expect(sources(editor)).toEqual(['r1', 'r2']);
    editor.destroy();
  });

  it('gives each block its own id', () => {
    const editor = open(doc(p('b1', t('a'))));
    editor.chain().selectAll().insertTable({ rows: 2, cols: 2 }).run();
    editor.state.doc.forEach(node => expect(node.attrs.blockId).toBeTruthy());
    editor.destroy();
  });
});
