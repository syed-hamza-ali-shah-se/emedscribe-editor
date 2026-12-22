// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  BLANK, applyChanges, countBlanks, createDocumentEditor, previewChanges, showPreviewPart, toDocumentHtml, toDocumentText, undoChanges,
} from '../src/document/index.js';
import { br, doc, p, t } from './helpers.js';

const file = { id: 'n-1', kind: 'file' };
const field = (key, attrs = {}, ...content) => ({
  type: 'variable', attrs: { key, kind: 'text', options: [], default: BLANK, ...attrs }, content,
});
const h = (id, text, level = 2) => ({ type: 'heading', attrs: { level, blockId: id }, content: [t(text)] });
const cell = (...inline) => ({ type: 'tableCell', content: [{ type: 'paragraph', content: inline }] });
const note = () => doc(
  h('title', 'Visit note', 1),
  h('a', 'Allergies'), p('a1', field('allergies', {}, t('None.'))),
  h('c', 'Course'), p('c1', field('course', { source: file }, t('Fell at home. Seen by ortho. Eats well.'), br(), t('Sleeps well.'))),
  p('c2'),
  h('f', 'Function'), { type: 'table', attrs: { blockId: 'f1' }, content: [{ type: 'tableRow', content: [cell(t('Aid')), cell(field('aid', { kind: 'select', options: ['Cane', 'Walker'] }, t('Walker')))] }] },
  p('f2', t('Walks: '), field('walks', {})),
);
const block = (id, index = 0) => ({ id, index });
const proposal = () => ({
  steps: [
    { do: 'move', blocks: [block('a'), block('a1')], after: block('c2'), content: null, before: 'Allergies\nNone.' },
    { do: 'insert', blocks: [], after: block('c2'), content: [h('n', 'Speech', 3), p('n1', t('Clear.'))], before: '' },
    { do: 'insert', blocks: [], after: block('n1'), content: [p('n2', t('Second.'))], before: '' },
    { do: 'heading', blocks: [block('c')], after: null, content: [h('c', 'Hospital Course')], before: 'Course' },
    { do: 'remove', blocks: [block('f'), block('f1'), block('f2')], after: null, content: null, before: 'Function\nAid\nWalker\nWalks: ' },
  ],
  values: [{ field: { key: 'aid', index: 0 }, before: 'Walker', content: [t('Cane')], source: null }],
  places: [
    { block: { ...block('f1'), path: [0, 0, 0] }, before: 'Aid', content: [t('Helps')] },
    { field: { key: 'course', index: 0 }, before: 'Fell at home. Seen by ortho. Eats well.\nSleeps well.', content: [t('Fell at home. Ortho saw her. Eats well.'), br(), t('Sleeps well. No pain.')] },
    { field: { key: 'walks', index: 0 }, before: '', content: [t('Alone.')] },
  ],
});

let editor = null;
afterEach(() => { editor?.destroy(); editor = null; });
const open = (options = {}) => { editor = createDocumentEditor({ content: note(), ...options }); return editor; };
const texts = selector => [...editor.view.dom.querySelectorAll(selector)].map(el => el.textContent);
const marks = () => editor.view.dom.querySelectorAll('[data-preview-part], [class*=emeds-preview]').length;
const copied = () => {
  const json = editor.getJSON();
  const { from, to } = editor.state.selection;
  editor.commands.selectAll();
  const { dom, text } = editor.view.serializeForClipboard(editor.state.selection.content());
  editor.commands.setTextSelection({ from, to });
  return [JSON.stringify(json), editor.getHTML(), toDocumentHtml(json), toDocumentText(json), dom.innerHTML, text, countBlanks(json)];
};

describe('previewChanges', () => {
  it('draws the old text struck through and the new beside it, by sentence', () => {
    open();
    previewChanges(editor, { places: [proposal().places[1]] });
    expect(texts('del.emeds-preview-old')).toEqual(['Seen by ortho.']);
    expect(texts('ins.emeds-preview-new')).toEqual(['Ortho saw her.', ' No pain.']);
    expect(editor.view.dom.querySelector('[data-variable-key=course]').textContent)
      .toBe('Fell at home. Seen by ortho.Ortho saw her. Eats well.Sleeps well. No pain.');
  });

  it('draws values, moves, removed and new blocks and new titles', () => {
    open();
    previewChanges(editor, proposal());
    expect(editor.view.dom.querySelector('[data-variable-key=aid]').classList).toContain('emeds-preview-old');
    expect(texts('ins.emeds-preview-new')).toEqual(['Hospital Course', 'Ortho saw her.', ' No pain.', 'SpeechClear.', 'Second.', 'Helps', 'Cane', 'Alone.']);
    expect(texts('.emeds-preview-badge')).toEqual(['Moves after Course', 'Will be removed']);
    expect(editor.view.dom.querySelectorAll('.emeds-preview-moves')).toHaveLength(2);
    expect(editor.view.dom.querySelectorAll('.emeds-preview-removed')).toHaveLength(3);
    expect(texts('.emeds-preview-blocks')).toEqual(['SpeechClear.', 'Second.']);
  });

  it('leaves the document, what is saved and every copy exactly as without it, and adds no Undo step', () => {
    open();
    const before = copied();
    let updates = 0;
    editor.on('update', () => { updates += 1; });
    previewChanges(editor, proposal());
    expect(marks()).toBeGreaterThan(10);
    expect(copied()).toEqual(before);
    showPreviewPart(editor, 0);
    expect(copied()).toEqual(before);
    expect(previewChanges(editor, null)).toEqual([]);
    expect(marks()).toBe(0);
    expect(copied()).toEqual(before);
    expect(updates).toBe(0);
    expect(editor.can().undo()).toBe(false);
  });

  it('lists the parts in the order of the note, those that don\'t fit it last', () => {
    open();
    const stale = proposal();
    stale.places[1].before = 'Fell.';
    stale.steps[0].before = 'Allergies';
    expect(previewChanges(editor, stale)).toEqual([
      { in: 'steps', index: 3, shown: true },
      { in: 'steps', index: 1, shown: true },
      { in: 'steps', index: 2, shown: true },
      { in: 'steps', index: 4, shown: true },
      { in: 'places', index: 0, shown: true },
      { in: 'values', index: 0, shown: true },
      { in: 'places', index: 2, shown: true },
      { in: 'places', index: 1, shown: false },
      { in: 'steps', index: 0, shown: false },
    ]);
  });

  it('follows typing elsewhere, and drops a part while its place reads otherwise', () => {
    open();
    previewChanges(editor, { places: [proposal().places[1]] });
    editor.commands.insertContentAt(1, 'New ');
    expect(texts('del')).toEqual(['Seen by ortho.']);
    let at = 0;
    editor.state.doc.descendants((node, pos) => { if (node.attrs.key === 'course') at = pos + 1; });
    editor.commands.insertContentAt(at, 'x');
    expect(marks()).toBe(0);
    expect(showPreviewPart(editor, 0)).toBe(false);
    editor.commands.undo();
    expect(texts('del')).toEqual(['Seen by ortho.']);
  });

  it('goes when the change is accepted, and undoing the change does not bring it back', () => {
    open();
    const { places, values, steps } = proposal();
    const before = copied();
    previewChanges(editor, { places, values, steps });
    const result = applyChanges(editor, [...places, ...values], steps);
    expect(result.applied).toBe(true);
    expect(marks()).toBe(0);
    expect(undoChanges(editor, result.undo, result.undoSteps).applied).toBe(true);
    expect(marks()).toBe(0);
    expect(copied()).toEqual(before);
  });

  it('draws only what changes, and a new proposal in place of the last', () => {
    open();
    previewChanges(editor, proposal());
    const same = { field: { key: 'allergies', index: 0 }, before: 'None.', content: [t('None.')] };
    expect(previewChanges(editor, { places: [same], steps: [{ ...proposal().steps[0], after: block('title') }] })).toHaveLength(2);
    expect(marks()).toBe(0);
  });

  it('draws nothing in a template', () => {
    open({ mode: 'template' });
    expect(previewChanges(editor, proposal())).toEqual([]);
    expect(showPreviewPart(editor, 0)).toBe(false);
  });
});

describe('showPreviewPart', () => {
  it('scrolls to the part and marks it, without moving the cursor', () => {
    const scrolled = [];
    window.HTMLElement.prototype.scrollIntoView = vi.fn(function scroll() { scrolled.push(this.textContent); });
    open();
    editor.commands.setTextSelection(3);
    const { selection } = editor.state;
    const parts = previewChanges(editor, proposal());
    const n = parts.findIndex(part => part.in === 'values');
    expect(showPreviewPart(editor, n)).toBe(true);
    expect(scrolled).toEqual([expect.stringContaining('Walker')]);
    expect(editor.view.dom.querySelectorAll('.is-current[data-preview-part]')).toHaveLength(2);
    expect(editor.state.selection.eq(selection)).toBe(true);
    expect(showPreviewPart(editor, 99)).toBe(false);
    delete window.HTMLElement.prototype.scrollIntoView;
  });
});
