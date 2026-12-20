// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { createApp, h, nextTick } from 'vue';
import { EditorContent } from '@tiptap/vue-3';
import {
  BLANK, CHECKED, createDocumentEditor, fillFields, selectSource, sourceAt, toDocumentText,
} from '../src/document/index.js';
import { b, br, doc, p, t } from './helpers.js';

const r1 = { id: 'r1', kind: 'file' };
const r2 = { id: 'r2', kind: 'chart' };
const field = (key, attrs = {}, ...content) => ({
  type: 'variable', attrs: { key, kind: 'text', options: [], default: BLANK, ...attrs }, content,
});
const marked = (node, source) => ({ ...node, marks: [...(node.marks || []), { type: 'source', attrs: source }] });
const caretAfter = (editor, text) => {
  let at = null;
  editor.state.doc.descendants((node, pos) => { if (node.isText && node.text.includes(text)) at = pos + node.text.indexOf(text) + text.length; });
  return at;
};
const fieldAt = (editor, key) => {
  let at = null;
  editor.state.doc.descendants((node, pos) => { if (at === null && node.attrs.key === key) at = pos; });
  return at;
};

let close = null;
afterEach(() => close?.());

async function mount(content) {
  const editor = createDocumentEditor({ content });
  const app = createApp({ render: () => h(EditorContent, { editor }) });
  app.mount(document.body.appendChild(document.createElement('div')));
  await nextTick();
  close = () => { app.unmount(); editor.destroy(); document.body.replaceChildren(); };
  const seen = [];
  editor.on('source', source => seen.push(source?.id ?? null));
  return { editor, seen };
}

const note = () => doc(
  p('b1', t('Course: '), field('course', {}, marked(t('Fell at home.'), r1), t(' '), marked(b('Had surgery'), r2), br(), marked(t('in May.'), r2))),
  p('b2', t('Allergies: '), field('allergies', { source: r1 }, t('Penicillin'))),
  p('b3', t('Lungs: '), field('lungs', { kind: 'select', options: ['Clear', 'Wheezes'], source: r2 }, t('Clear')), t(' Mood: '), field('mood', { kind: 'select', options: ['Calm'] }, t('Calm'))),
  p('b4', t('Plain line')),
);

describe('the source under the cursor', () => {
  it('is the statement\'s, then the field\'s, then none, emitted once per change', async () => {
    const { editor, seen } = await mount(note());
    const go = text => editor.commands.setTextSelection(caretAfter(editor, text));
    go('Fell at');
    go('Fell at home');
    go('Had');
    go('in May');
    go('Penic');
    go('Plain');
    expect(seen).toEqual(['r1', 'r2', 'r1', null]);
    expect(sourceAt(editor.state)).toBeNull();
  });

  it('is a dropdown\'s when it is selected by keyboard or clicked', async () => {
    const { editor, seen } = await mount(note());
    editor.commands.setNodeSelection(fieldAt(editor, 'lungs'));
    expect(sourceAt(editor.state)).toEqual(r2);
    editor.commands.setNodeSelection(fieldAt(editor, 'mood'));
    editor.view.dom.querySelector('[data-variable-key=lungs]').dispatchEvent(new MouseEvent('click', { bubbles: true }));
    editor.view.dom.querySelector('[data-variable-key=mood]').dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(seen).toEqual(['r2', null, 'r2', null]);
  });

  it('is the cursor\'s again when the cursor moves after a click on a field', async () => {
    const { editor, seen } = await mount(note());
    editor.commands.setTextSelection(caretAfter(editor, 'Fell'));
    editor.view.dom.querySelector('[data-variable-key=lungs]').dispatchEvent(new MouseEvent('click', { bubbles: true }));
    editor.commands.setTextSelection(caretAfter(editor, 'Fell at'));
    editor.view.dom.querySelector('[data-variable-key=lungs]').dispatchEvent(new MouseEvent('click', { bubbles: true }));
    editor.commands.setTextSelection(caretAfter(editor, 'Plain'));
    expect(seen).toEqual(['r1', 'r2', 'r1', 'r2', null]);
  });

  it('comes off with an edit, and so does the event\'s', async () => {
    const { editor, seen } = await mount(note());
    editor.commands.setTextSelection(caretAfter(editor, 'Fell'));
    editor.commands.insertContent('x');
    expect(seen).toEqual(['r1', null]);
  });
});

describe('selectSource', () => {
  it('selects a statement of several parts and lines, and a field', async () => {
    const { editor, seen } = await mount(note());
    expect(selectSource(editor, 'r2')).toBe(true);
    const { from, to } = editor.state.selection;
    expect(editor.state.doc.textBetween(from, to, '\n', '\n')).toBe('Had surgery\nin May.');
    expect(seen).toEqual(['r2']);

    editor.commands.setContent(doc(p('b1', field('lungs', { kind: 'select', options: ['Clear'], source: r1 }, t('Clear')), t(' '), field('pmh', { source: r2 }, t('HTN')))));
    selectSource(editor, 'r1');
    expect(editor.state.selection.node?.attrs.key).toBe('lungs');
    selectSource(editor, 'r2');
    expect(editor.state.doc.textBetween(editor.state.selection.from, editor.state.selection.to)).toBe('HTN');
  });

  it('is false for an id the note doesn\'t have', async () => {
    const { editor } = await mount(note());
    const before = editor.state.selection;
    expect(selectSource(editor, 'other')).toBe(false);
    expect(editor.state.selection.eq(before)).toBe(true);
  });
});

describe('fillFields', () => {
  const page = () => doc(
    p('b1', t('Course: '), field('course')),
    p('b2', t('Lungs: '), field('lungs', { kind: 'select', options: ['Clear', 'Wheezes', 'Crackles'] }, t(BLANK)), t(' Fall: '), field('fall', { kind: 'checkbox' })),
    p('b3', t('Seen: '), field('seen', { kind: 'date' }), t(' Plan: '), field('plan', {}, t('Doctor wrote this'))),
    p('b4', t('Again: '), field('course')),
  );
  const open = () => createDocumentEditor({ content: page() });
  const fields = editor => {
    const found = [];
    editor.state.doc.descendants(node => {
      if (node.type.name !== 'variable') return;
      const marks = [];
      node.descendants(child => { marks.push(...child.marks.map(mark => mark.attrs.id)); });
      found.push({ key: node.attrs.key, text: node.textContent, source: node.attrs.source?.id ?? null, marks });
    });
    return found;
  };
  const answers = {
    course: { parts: [{ text: 'Fell at home.', source: r1 }, { text: ' ' }, { text: 'Had surgery\nin May.', source: r2 }] },
    lungs: { value: ['Crackles', 'Clear', 'rhonchi'], source: r2 },
    fall: { value: true, source: r1 },
    seen: { value: '' },
    plan: { value: 'AI plan', source: r1 },
  };

  it('fills blank fields with values and sources, and keeps the doctor\'s text', () => {
    const editor = open();
    const ids = editor.getJSON().content.map(block => block.attrs.blockId);
    expect(fillFields(editor, answers)).toEqual({ filled: ['course', 'lungs', 'fall'], kept: ['plan'], rejected: [] });
    expect(fields(editor)).toEqual([
      { key: 'course', text: 'Fell at home. Had surgeryin May.', source: null, marks: ['r1', 'r2', 'r2'] },
      { key: 'lungs', text: 'Clear, Crackles, rhonchi', source: 'r2', marks: [] },
      { key: 'fall', text: CHECKED, source: 'r1', marks: [] },
      { key: 'seen', text: '', source: null, marks: [] },
      { key: 'plan', text: 'Doctor wrote this', source: null, marks: [] },
      { key: 'course', text: 'Fell at home. Had surgeryin May.', source: null, marks: ['r1', 'r2', 'r2'] },
    ]);
    expect(toDocumentText(editor.getJSON())).toContain('Had surgery\nin May.');
    expect(editor.getJSON().content.map(block => block.attrs.blockId)).toEqual(ids);
    editor.destroy();
  });

  it('is taken back by one Undo, sources and all, and a second call changes nothing', () => {
    const editor = open();
    const before = editor.getJSON();
    editor.commands.setTextSelection(caretAfter(editor, 'Again: '));
    editor.commands.insertContent('x');
    fillFields(editor, answers);
    const filled = editor.getJSON();
    expect(fillFields(editor, answers)).toEqual({ filled: [], kept: ['course', 'lungs', 'fall', 'plan'], rejected: [] });
    expect(editor.getJSON()).toEqual(filled);
    editor.commands.insertContent('y');
    editor.commands.undo();
    expect(editor.getJSON()).toEqual(filled);
    editor.commands.undo();
    expect(fields(editor).map(({ text }) => text)).toEqual(['', BLANK, '', '', 'Doctor wrote this', '']);
    editor.commands.undo();
    expect(editor.getJSON()).toEqual(before);
    editor.commands.redo();
    editor.commands.redo();
    expect(editor.getJSON()).toEqual(filled);
    editor.destroy();
  });

  it('doesn\'t fill a field the doctor typed in', () => {
    const editor = open();
    editor.commands.setTextSelection(fieldAt(editor, 'course') + 1);
    editor.commands.insertContent('Mine');
    expect(fillFields(editor, { course: answers.course })).toEqual({ filled: ['course'], rejected: [], kept: [] });
    expect(fields(editor)[0].text).toBe('Mine');
    expect(fields(editor)[5].marks).toEqual(['r1', 'r2', 'r2']);
    editor.destroy();
  });

  it.each([
    ['text', [], { value: 5 }],
    ['checkbox', [], { value: 'yes' }],
    ['date', [], { value: 'last week' }],
    ['select', ['A'], { parts: [{ text: 'A', source: r1 }] }],
    ['select', ['A'], { value: { name: 'A' } }],
    ['select', ['A'], { value: false }],
    ['select', ['A'], { value: ['A', null] }],
    ['date', [], { value: '13/45/2025' }],
    ['date', [], { value: '02/30/2025' }],
  ])('leaves a %s blank when it can\'t hold the value', (kind, options, answer) => {
    const editor = createDocumentEditor({ content: doc(p('b1', field('x', { kind, options }, t(BLANK)))) });
    const result = fillFields(editor, { x: answer });
    expect(result).toEqual({ filled: [], kept: [], rejected: ['x'] });
    expect(editor.state.doc.textContent).toBe(BLANK);
    editor.destroy();
  });

  it('keeps the sources it writes when the doctor edits elsewhere', () => {
    const editor = open();
    fillFields(editor, answers);
    editor.commands.setTextSelection(caretAfter(editor, 'Plan: '));
    editor.commands.insertContent('z');
    expect(fields(editor)[1].source).toBe('r2');
    editor.commands.setTextSelection(caretAfter(editor, 'Clear'));
    editor.view.dispatch(editor.state.tr.insertText('!'));
    expect(fields(editor)[1].source).toBeNull();
    editor.destroy();
  });
});

describe('fillFields and the doctor', () => {
  const blank = (key, attrs = {}) => field(key, attrs, t(BLANK));
  const textOf = (editor, key) => editor.state.doc.nodeAt(fieldAt(editor, key)).textContent;

  it('counts a key with text and a bad value as kept, and a key as filled when one of its fields was', () => {
    const editor = createDocumentEditor({ content: doc(
      p('b1', field('d', { kind: 'date' }, t('01/02/2025')), t(' '), blank('x'), t(' '), field('x', {}, t('Mine'))),
    ) });
    expect(fillFields(editor, { d: { value: 'soon' }, x: { value: 'AI' } })).toEqual({ filled: ['x'], rejected: [], kept: ['d'] });
    editor.destroy();
  });

  it('turns \\r\\n and \\r into line breaks', () => {
    const editor = createDocumentEditor({ content: doc(p('b1', t('A '), blank('x'), t(' '), blank('y'))) });
    fillFields(editor, { x: { value: 'one\r\ntwo\rthree' }, y: { parts: [{ text: 'a\r\nb', source: r1 }] } });
    expect(toDocumentText(editor.getJSON())).toBe('A one\ntwo\nthree a\nb');
    expect(editor.getJSON().content[0].content[1].content.map(node => node.type)).toEqual(['text', 'hardBreak', 'text', 'hardBreak', 'text']);
    editor.destroy();
  });

  it('doesn\'t fill an empty field with the cursor in it, or a selected one', () => {
    const editor = createDocumentEditor({ content: doc(p('b1', t('A '), field('x'), t(' B '), blank('y', { kind: 'select', options: ['Clear'] }), t(' C'))) });
    editor.commands.setTextSelection(fieldAt(editor, 'x') + 1);
    expect(fillFields(editor, { x: { value: 'AI' } })).toEqual({ filled: [], rejected: [], kept: ['x'] });
    editor.commands.insertContent('typed');
    expect(textOf(editor, 'x')).toBe('typed');
    editor.commands.setNodeSelection(fieldAt(editor, 'y'));
    expect(fillFields(editor, { y: { value: 'Clear' } }).kept).toEqual(['y']);
    editor.commands.setTextSelection(caretAfter(editor, ' C'));
    expect(fillFields(editor, { y: { value: 'Clear' } }).filled).toEqual(['y']);
    editor.destroy();
  });

  it('doesn\'t fill a dropdown whose menu is open', async () => {
    const { editor } = await mount(doc(p('b1', t('Lungs: '), blank('lungs', { kind: 'select', options: ['Clear', 'Wheezes'] })), p('b2', t('End'))));
    editor.commands.setTextSelection(caretAfter(editor, 'End'));
    const trigger = editor.view.dom.querySelector('[data-variable-key=lungs]');
    trigger.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await nextTick();
    expect(fillFields(editor, { lungs: { value: 'Clear', source: r1 } }).kept).toEqual(['lungs']);
    const custom = document.querySelector('.emeds-picker-popover input');
    custom.value = 'rhonchi';
    custom.dispatchEvent(new Event('input'));
    document.querySelector('.emeds-picker-done').click();
    await nextTick();
    expect(textOf(editor, 'lungs')).toBe('rhonchi');
    expect(fillFields(editor, { lungs: { value: 'Clear' } }).kept).toEqual(['lungs']);
  });

  it.each([
    ['a note the doctor can\'t edit', () => createDocumentEditor({ content: doc(p('b1', blank('x'))), editable: false })],
    ['a template', () => createDocumentEditor({ content: doc(p('b1', blank('x'))), mode: 'template' })],
  ])('fills nothing in %s', (_name, create) => {
    const editor = create();
    let updates = 0;
    editor.on('update', () => { updates += 1; });
    expect(fillFields(editor, { x: { value: 'AI' } })).toEqual({ filled: [], rejected: [], kept: ['x'] });
    expect(updates).toBe(0);
    expect(editor.state.doc.textContent).toBe(BLANK);
    editor.destroy();
  });

  it('keeps the source it writes over a stale one with the same id', () => {
    const editor = createDocumentEditor({ content: doc(p('b1', field('x', { source: r1 }, t(BLANK)))) });
    fillFields(editor, { x: { value: 'AI', source: r1 } });
    expect(editor.getJSON().content[0].content[0].attrs.source).toEqual(r1);
    editor.destroy();
  });

  it('is not joined to the doctor emptying the field just before', () => {
    const editor = createDocumentEditor({ content: doc(p('b1', t('A '), field('x', {}, t('old')), t(' B'))) });
    const at = fieldAt(editor, 'x');
    editor.view.dispatch(editor.state.tr.delete(at + 1, at + 4));
    editor.commands.setTextSelection(caretAfter(editor, ' B'));
    fillFields(editor, { x: { value: 'AI' } });
    editor.commands.undo();
    expect(textOf(editor, 'x')).toBe('');
    editor.commands.undo();
    expect(textOf(editor, 'x')).toBe('old');
    editor.destroy();
  });

  it('is not joined to typing right after it', () => {
    const editor = createDocumentEditor({ content: doc(p('b1', t('A '), blank('x'), t(' B'))) });
    fillFields(editor, { x: { value: 'AI' } });
    editor.view.dispatch(editor.state.tr.insertText('!', fieldAt(editor, 'x') + 3));
    expect(textOf(editor, 'x')).toBe('AI!');
    editor.commands.undo();
    expect(textOf(editor, 'x')).toBe('AI');
    editor.destroy();
  });
});
