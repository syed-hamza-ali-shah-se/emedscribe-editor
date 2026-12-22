// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  BLANK, applyChanges, countBlanks, createDocumentEditor, previewChanges, showPreviewPart, toDocumentHtml, toDocumentText, undoChanges,
} from '../src/document/index.js';
import { br, doc, guarded, p, t } from './helpers.js';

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
  steps: guarded(['title', 'a', 'a1', 'c', 'c1', 'c2', 'f', 'f1', 'f2'], [
    { do: 'move', blocks: [block('a'), block('a1')], after: block('c2'), content: null, before: 'Allergies\u001fNone.' },
    { do: 'insert', blocks: [], after: block('c2'), content: [h('n', 'Speech', 3), p('n1', t('Clear.'))], before: '' },
    { do: 'insert', blocks: [], after: block('n1'), content: [p('n2', t('Second.'))], before: '' },
    { do: 'heading', blocks: [block('c')], after: null, content: [h('c', 'Hospital Course')], before: 'Course' },
    { do: 'remove', blocks: [block('f'), block('f1'), block('f2')], after: null, content: null, before: 'Function\u001fAid\u001fWalker\u001fWalks: ' },
  ]),
  values: [{ field: { key: 'aid', index: 0 }, count: 1, in: 'f1', block_before: 'Aid\u001fWalker', before: 'Walker', content: [t('Cane')], source: null }],
  places: [
    { block: { ...block('f1'), path: [0, 0, 0] }, before: 'Aid', block_before: 'Aid\u001fWalker', content: [t('Helps')] },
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

  it.each([
    ['a whole place', '***', 'Stable.', [], ['Stable.'], 1],
    ['a whole place, with more sentences', '***', 'Stable. Eats well.', [], ['Stable. Eats well.'], 1],
    ['two in a sentence', 'BP ***, pulse ***.', 'BP 120/80, pulse 72.', [], ['120/80', '72'], 2],
    ['one of two', 'BP ***, pulse ***.', 'BP 120/80, pulse ***.', [], ['120/80'], 1],
    ['one beside a sentence that goes', 'BP ***. Fell at home.', 'BP 120/80.', [' Fell at home.'], ['120/80'], 1],
    ['one before a sentence that goes', '***\nFell at home.', 'Stable.', ['\nFell at home.'], ['Stable.'], 1],
    ['none: the sentence goes', 'BP ***. Fell at home.', 'Fell at home.', ['BP ***. '], [], 0],
    ['none: the blank line goes', '***\nFell at home.', 'Fell at home.', ['***\n'], [], 0],
    ['none: the blank goes', 'BP *** today.', 'BP today.', ['BP *** today.'], ['BP today.'], 0],
    ['none: the sentence reads otherwise', 'Pain is ***.', 'No pain.', ['Pain is ***.'], ['No pain.'], 0],
  ])('draws a blank filled in without striking it through: %s', (_name, was, now, old, added, filled) => {
    const lines = text => text.split('\n').flatMap((line, i) => [...(i ? [br()] : []), t(line)]);
    open({ content: doc(p('1', ...lines(was))) });
    const change = { block: block('1'), before: was, content: lines(now) };
    expect(previewChanges(editor, { places: [change] })).toEqual([{ in: 'places', index: 0, shown: true }]);
    const joined = (selector, read) => [...editor.view.dom.querySelectorAll(selector)].map(read).join('');
    const read = el => [...el.childNodes].map(node => (node.nodeName === 'BR' ? '\n' : node.textContent)).join('');
    expect(joined('del.emeds-preview-old', read)).toBe(old.join(''));
    expect(texts('ins.emeds-preview-new').join('|')).toBe(added.join('|'));
    expect(texts('.emeds-preview-filled')).toEqual(Array(filled).fill('***'));
    expect(showPreviewPart(editor, 0)).toBe(true);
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
    // Without the move before them, the other steps find the note otherwise.
    stale.steps = [stale.steps[0], ...guarded(['title', 'a', 'a1', 'c', 'c1', 'c2', 'f', 'f1', 'f2'], stale.steps.slice(1).map(({ next, after_next, ...step }) => step))];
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
    expect(previewChanges(editor, { places: [same], steps: [{ ...proposal().steps[0], after: block('title'), after_next: 'a' }] }).map(part => part.shown)).toEqual([true, true]);
    expect(marks()).toBe(0);
  });

  it('is only moved along by typing in a block it doesn\'t depend on', () => {
    open();
    const drawn = () => {
      const plugin = editor.state.plugins.find(({ key }) => key.startsWith('changePreview'));
      return plugin.getState(editor.state).decorations.find().map(decoration => decoration.type);
    };
    const typeIn = id => {
      let at = 0;
      editor.state.doc.forEach((node, pos) => { if (node.attrs.blockId === id) at = pos + 1; });
      editor.commands.insertContentAt(at, 'x');
    };
    const { places, values } = proposal();
    const parts = previewChanges(editor, { places: [places[1]], values });
    const first = drawn();
    typeIn('a1');
    typeIn('title');
    expect(drawn().every((type, i) => type === first[i])).toBe(true);
    expect(texts('del')).toEqual(['Seen by ortho.']);
    expect(showPreviewPart(editor, 1)).toBe(true);
    expect(parts[1]).toEqual({ in: 'values', index: 0, shown: true });
    typeIn('c1');
    expect(drawn().some(type => first.includes(type))).toBe(false);
    expect(texts('del')).toEqual(['Seen by ortho.']);
  });

  it('is drawn again when a block or a field elsewhere goes', () => {
    open();
    const { places, values } = proposal();
    previewChanges(editor, { places: [places[2]], values, steps: guarded(['title', 'a', 'a1', 'c', 'c1', 'c2', 'f', 'f1', 'f2'], [proposal().steps[4]]) });
    expect(texts('.emeds-preview-badge')).toEqual(['Will be removed']);
    editor.commands.insertContentAt(editor.state.doc.content.size, { type: 'paragraph', content: [t('Typed.')] });
    expect(texts('.emeds-preview-badge')).toEqual([]);
    expect(texts('ins')).toEqual(['Cane', 'Alone.']);
  });

  it('goes when nothing had to change, and when a note is loaded', () => {
    open();
    const { places } = proposal();
    previewChanges(editor, { places });
    expect(applyChanges(editor, [{ field: { key: 'allergies', index: 0 }, before: 'None.', content: [t('None.')] }])).toEqual({ applied: true, undo: [] });
    expect(marks()).toBe(0);
    previewChanges(editor, { places });
    expect(marks()).toBeGreaterThan(0);
    editor.commands.setContent(note(), false);
    expect(marks()).toBe(0);
  });

  it.each([
    [{ places: 'x' }, [{ in: 'places', index: 0, shown: false }]],
    [{ steps: {} }, [{ in: 'steps', index: 0, shown: false }]],
    [{ places: [null, {}, { ...{ block: { id: 'c1', index: 4 } }, before: '', content: 5 }] }, [0, 1, 2].map(index => ({ in: 'places', index, shown: false }))],
    [5, []],
  ])('doesn\'t throw on %j', (broken, parts) => {
    open();
    expect(previewChanges(editor, broken)).toEqual(parts);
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
