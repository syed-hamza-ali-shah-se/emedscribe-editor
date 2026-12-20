// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { createApp, h, nextTick } from 'vue';
import { EditorContent } from '@tiptap/vue-3';
import { BLANK, createDocumentEditor, selectSource, sourceAt } from '../src/document/index.js';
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
