// @vitest-environment jsdom
// Where the focus and the cursor go when a dropdown, a date, a checkbox or a field's settings close.
import { afterEach, describe, expect, it } from 'vitest';
import { createApp, h, nextTick } from 'vue';
import { EditorContent } from '@tiptap/vue-3';
import { createNoteEditor } from '../src/createNoteEditor.js';
import { createTemplateEditor } from '../src/createTemplateEditor.js';
import { createDocumentEditor } from '../src/document/index.js';
import { doc, p, t } from './helpers.js';

const field = (kind, value = '') => ({
  type: 'variable',
  attrs: { key: 'x', kind, options: ['Clear', 'Wheezes'], default: '', label: null },
  content: value ? [t(value)] : [],
});

let close = null;
afterEach(() => close?.());

async function open(create, node) {
  const editor = create({ content: doc(p('b1', t('Lungs: '), node, t(' today'))) });
  const element = document.body.appendChild(document.createElement('div'));
  const other = document.body.appendChild(document.createElement('input'));
  const app = createApp({ render: () => h(EditorContent, { editor }) });
  app.mount(element);
  await nextTick();
  await nextTick();
  close = () => { app.unmount(); editor.destroy(); document.body.replaceChildren(); };
  editor.commands.setNodeSelection(8);
  editor.view.focus();
  return { editor, other };
}

const press = (element, key) => element.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
const click = (element, detail) => element.dispatchEvent(new MouseEvent('click', { detail, bubbles: true }));
const trigger = editor => editor.view.dom.querySelector('[data-variable-key=x]');
const popup = () => document.querySelector('.emeds-picker-popover, .emeds-inspector');
const type = (editor, text) => {
  const { from, to } = editor.state.selection;
  if (!editor.view.someProp('handleTextInput', handle => handle(editor.view, from, to, text))) editor.view.dispatch(editor.state.tr.insertText(text));
};

const pickers = [['the old note editor', createNoteEditor], ['the document editor', createDocumentEditor]];
const chips = [
  ['the old template editor', createTemplateEditor],
  ['the document editor', options => createDocumentEditor({ mode: 'template', ...options })],
];

describe.each(pickers)('a dropdown in %s', (_name, create) => {
  const openList = async (kind, detail = 0) => {
    const opened = await open(create, field(kind));
    click(trigger(opened.editor), detail);
    await nextTick();
    return { ...opened, options: [...popup().querySelectorAll('[role=option]')] };
  };

  it('takes the focus when opened by keyboard, and puts the cursor after the field once something is chosen', async () => {
    const { editor, options } = await openList('select');
    expect(document.activeElement).toBe(options[0]);
    press(options[0], 'Enter');
    await nextTick();
    expect(popup()).toBeNull();
    expect(editor.view.hasFocus()).toBe(true);
    type(editor, '!');
    expect(editor.getText()).toBe('Lungs: Clear! today');
  });

  it.each(['Escape', 'Done'])('does the same after %s', async how => {
    const { editor, options } = await openList('multiselect');
    press(options[0], 'Enter');
    press(options[1], 'Enter');
    if (how === 'Escape') press(options[1], 'Escape');
    else popup().querySelector('button').click();
    expect(editor.view.hasFocus()).toBe(true);
    type(editor, '!');
    expect(editor.getText()).toBe('Lungs: Clear, Wheezes! today');
  });

  it('does not take the focus back from another input', async () => {
    const { other } = await openList('select');
    other.focus();
    click(other, 1);
    await nextTick();
    expect(popup()).toBeNull();
    expect(document.activeElement).toBe(other);
  });

  it.each(['scroll', 'resize'])('does not take the focus after a %s', async event => {
    const { editor } = await openList('select');
    (event === 'scroll' ? document : window).dispatchEvent(new Event(event));
    await nextTick();
    expect(popup()).toBeNull();
    expect(editor.view.hasFocus()).toBe(false);
  });

  it('leaves the focus and the selection alone when used by mouse', async () => {
    const { editor, other, options } = await openList('select', 1);
    const { selection } = editor.state;
    other.focus();
    click(options[0], 1);
    await nextTick();
    expect(popup()).toBeNull();
    expect(document.activeElement).toBe(other);
    expect(editor.state.selection.toJSON()).toEqual(selection.toJSON());
    expect(editor.getText()).toBe('Lungs: Clear today');
  });
});

describe.each(chips)('the settings of a field in %s', (_name, create) => {
  const openSettings = async detail => {
    const opened = await open(create, field('text'));
    click(trigger(opened.editor), detail);
    await nextTick();
    return opened;
  };

  it.each(['Escape', 'Done'])('put the cursor after the field after %s when opened by keyboard', async how => {
    const { editor } = await openSettings(0);
    expect(popup().contains(document.activeElement)).toBe(true);
    if (how === 'Escape') press(document.activeElement, 'Escape');
    else popup().querySelector('.emeds-picker-done').click();
    expect(editor.view.hasFocus()).toBe(true);
    type(editor, '!');
    expect(editor.getJSON().content[0].content.map(node => node.text || node.attrs.key)).toEqual(['Lungs: ', 'x', '! today']);
  });

  it('do not take the focus back from another input', async () => {
    const { other } = await openSettings(0);
    other.focus();
    click(other, 1);
    expect(document.activeElement).toBe(other);
  });

  it('leave the focus and the selection alone when used by mouse', async () => {
    const { editor, other } = await openSettings(1);
    const { selection } = editor.state;
    other.focus();
    click(popup().querySelector('.emeds-picker-done'), 1);
    expect(document.activeElement).toBe(other);
    expect(editor.state.selection.from).toBe(selection.from);
  });
});

describe('a date and a checkbox', () => {
  it('put the cursor after a chosen date', async () => {
    const { editor } = await open(createDocumentEditor, field('date'));
    const input = trigger(editor).querySelector('input');
    input.value = '2026-12-24';
    input.dispatchEvent(new Event('change'));
    type(editor, '!');
    expect(editor.getText()).toBe('Lungs: 12/24/2026! today');
  });

  it('let Space change a checkbox twice, and what is typed next goes after it', async () => {
    const { editor } = await open(createDocumentEditor, field('checkbox'));
    press(editor.view.dom, ' ');
    expect(editor.getText()).toBe('Lungs: ☑ today');
    press(editor.view.dom, ' ');
    expect(editor.getText()).toBe('Lungs: ☐ today');
    type(editor, '!');
    type(editor, '?');
    expect(editor.getText()).toBe('Lungs: ☐!? today');
  });
});
