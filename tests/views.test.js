// @vitest-environment jsdom
// Where the focus and the cursor go when a dropdown, a date, a checkbox or a field's settings close.
import { afterEach, describe, expect, it } from 'vitest';
import { createApp, h, nextTick } from 'vue';
import { EditorContent } from '@tiptap/vue-3';
import { createNoteEditor } from '../src/createNoteEditor.js';
import { createTemplateEditor } from '../src/createTemplateEditor.js';
import { DocumentToolbar, createDocumentEditor } from '../src/document/index.js';
import { goToBlank } from '../src/plugins/tabNavigation.js';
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

  it('takes the focus when opened by keyboard, stays open while ticking, and puts the cursor after the field on Escape', async () => {
    const { editor, options } = await openList('select');
    expect(document.activeElement).toBe(options[0]);
    press(options[0], 'Enter');
    await nextTick();
    expect(popup()).not.toBeNull();
    press(options[0], 'Escape');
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
    // Vue skips a listener attached in the millisecond its event started (e._vts <= invoker.attached), and the list's
    // @click.stop was attached as it opened: a click in that same millisecond reached the document and closed it.
    const opened = Date.now();
    while (Date.now() === opened);
    const { selection } = editor.state;
    click(options[0], 1);
    await nextTick();
    expect(popup()).not.toBeNull();
    other.focus();
    click(other, 1);
    await nextTick();
    expect(popup()).toBeNull();
    expect(document.activeElement).toBe(other);
    expect(editor.state.selection.toJSON()).toEqual(selection.toJSON());
    expect(editor.getText()).toBe('Lungs: Clear today');
  });
});

// v0.9.0 (production) wrote ticked options in the order of the options, then custom text, joined by ", ";
// the same text is parsed back when the note is opened again.
describe.each(pickers.flatMap(([name, create]) => [['select', name, create], ['multiselect', name, create]]))(
  'several choices in a %s dropdown in %s', (kind, _name, create) => {
    const openList = async (value = '', attrs = {}) => {
      const node = field(kind, value);
      const opened = await open(create, { ...node, attrs: { ...node.attrs, ...attrs } });
      click(trigger(opened.editor), 0);
      await nextTick();
      return { ...opened, options: [...popup().querySelectorAll('[role=option]')], custom: popup().querySelector('input') };
    };
    const ticked = options => options.filter(option => option.getAttribute('aria-selected') === 'true').map(option => option.querySelector('.emeds-picker-label').textContent);

    it('are ticked with Space and Enter while the list stays open, in the order of the options', async () => {
      const { editor, options } = await openList();
      press(options[1], ' ');
      await nextTick();
      press(options[0], 'Enter');
      await nextTick();
      expect(popup()).not.toBeNull();
      expect(ticked(options)).toEqual(['Clear', 'Wheezes']);
      press(options[0], 'Escape');
      expect(editor.getText()).toBe('Lungs: Clear, Wheezes today');
    });

    it('go after the ticked options with custom text, which Escape keeps', async () => {
      const { editor, options, custom } = await openList();
      press(options[1], ' ');
      press(options[0], ' ');
      custom.value = 'left base';
      custom.dispatchEvent(new Event('input'));
      press(custom, 'Escape');
      expect(popup()).toBeNull();
      expect(editor.getText()).toBe('Lungs: Clear, Wheezes, left base today');
    });

    it('are read back from a reopened note', async () => {
      const { editor, options, custom } = await openList('Wheezes, left base');
      expect(ticked(options)).toEqual(['Wheezes']);
      expect(custom.value).toBe('left base');
      press(options[0], ' ');
      press(options[0], 'Escape');
      expect(editor.getText()).toBe('Lungs: Clear, Wheezes, left base today');
    });

    it('can be one, kept when clicking away', async () => {
      const { editor, options, other } = await openList();
      click(options[0], 1);
      click(other, 1);
      await nextTick();
      expect(popup()).toBeNull();
      expect(editor.getText()).toBe('Lungs: Clear today');
    });

    it('leave the default when all are unticked', async () => {
      const blank = create === createDocumentEditor ? '***' : 'Not assessed';
      const { editor, options } = await openList(create === createDocumentEditor ? blank : '', { default: blank });
      press(options[0], ' ');
      expect(editor.getText()).toBe('Lungs: Clear today');
      press(options[0], ' ');
      press(options[0], 'Escape');
      await nextTick();
      expect(trigger(editor).textContent.replace('▾', '')).toBe(blank);
    });
  },
);

// The server writes `***` into a dropdown that has no value and no default.
describe.each(pickers)('a dropdown holding *** in %s', (_name, create) => {
  const openList = async value => {
    const opened = await open(create, field('select', value));
    click(trigger(opened.editor), 0);
    await nextTick();
    return { ...opened, options: [...popup().querySelectorAll('[role=option]')], custom: popup().querySelector('input') };
  };

  it('is unfilled: the custom box is empty and a choice replaces ***', async () => {
    const { editor, options, custom } = await openList('***');
    expect(custom.value).toBe('');
    expect(options.some(option => option.getAttribute('aria-selected') === 'true')).toBe(false);
    press(options[0], ' ');
    press(options[0], 'Escape');
    expect(editor.getText()).toBe('Lungs: Clear today');
  });

  it('keeps *** that is only part of the text as custom text', async () => {
    const { editor, options, custom } = await openList('Calm ***');
    expect(custom.value).toBe('Calm ***');
    press(options[0], ' ');
    press(options[0], 'Escape');
    expect(editor.getText()).toBe('Lungs: Clear, Calm *** today');
  });

  it('is stopped at by Tab', async () => {
    const { editor } = await open(create, field('select', '***'));
    editor.commands.setTextSelection(1);
    expect(goToBlank(editor, false, { insideFields: create === createDocumentEditor })).toBe(true);
    expect(editor.state.selection.node?.attrs.key).toBe('x');
  });
});

it('Tab selects *** in a text field of the old note editor, and skips a filled one', async () => {
  const text = value => ({ ...field('text', value), attrs: { ...field('text').attrs, kind: 'text', key: value } });
  const editor = createNoteEditor({ content: doc(p('b1', t('A '), text('Calm'), t(' B '), text('***'))) });
  editor.commands.setTextSelection(1);
  goToBlank(editor);
  const { from, to } = editor.state.selection;
  expect(editor.state.doc.textBetween(from, to)).toBe('***');
  expect(editor.state.selection.$from.parent.attrs.key).toBe('***');
  editor.destroy();
});

it('the settings of a field in the document editor have no box for an instruction', async () => {
  const { editor } = await open(chips[1][1], { ...field('text'), attrs: { ...field('text').attrs, instruction: 'Short.' } });
  click(trigger(editor), 1);
  await nextTick();
  expect(popup().querySelector('textarea')).toBeNull();
  expect(popup().textContent).not.toContain('Instruction');
  popup().querySelector('.emeds-picker-done').click();
  expect(editor.getJSON().content[0].content[1].attrs).not.toHaveProperty('instruction');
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

  it('put the cursor after the field after Escape when opened by mouse', async () => {
    const { editor } = await openSettings(1);
    press(document.body, 'Escape');
    expect(editor.view.hasFocus()).toBe(true);
    type(editor, '!');
    expect(editor.getJSON().content[0].content.map(node => node.text || node.attrs.key)).toEqual(['Lungs: ', 'x', '! today']);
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

describe('a field without a default', () => {
  // The server writes an unanswered dropdown without a default as its first choice.
  const variables = [{ key: 'lungs', kind: 'select', options: ['Clear', 'Wheezes'], default: '' }];
  const defaultOf = (editor, key) => {
    const { content } = editor.getJSON().content[0];
    return content.find(node => node.attrs?.key === key).attrs.default;
  };

  it.each([
    ['the old template editor', createTemplateEditor, '{{', ''],
    ['the old template editor', createTemplateEditor, '/', ''],
    ['the document editor', chips[1][1], '{{', '***'],
    ['the document editor', chips[1][1], '/', '***'],
  ])('gets the right one in %s after typing a trigger', async (_name, create, trigger, expected) => {
    const { editor } = await open(options => create({ ...options, variables }), field('text'));
    editor.commands.focus('end');
    editor.commands.insertContent(` ${trigger}lun`);
    await new Promise(resolve => setTimeout(resolve, 20));
    document.querySelector('.emeds-dot-item').dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
    expect(defaultOf(editor, 'lungs')).toBe(expected);
  });

  it.each([['the old template editor', createTemplateEditor, ''], ['the document editor', chips[1][1], '***']])(
    'gets the right one when it is emptied in the settings of %s', async (_name, create, expected) => {
      const node = field('select');
      const { editor } = await open(create, { ...node, attrs: { ...node.attrs, default: 'Clear' } });
      click(trigger(editor), 1);
      await nextTick();
      const input = popup().querySelector('[placeholder="Used when the value is empty"]');
      input.value = ' ';
      input.dispatchEvent(new Event('input'));
      popup().querySelector('.emeds-picker-done').click();
      expect(defaultOf(editor, 'x')).toBe(expected);
    },
  );

  it('keeps an empty default when its settings are only looked at, and gets *** when its kind changes', async () => {
    const { editor } = await open(chips[1][1], field('select'));
    const look = async change => {
      click(trigger(editor), 1);
      await nextTick();
      change?.(popup());
      await nextTick();
      click(document.body, 1);
      await nextTick();
    };
    const before = editor.getJSON();
    await look();
    expect(editor.getJSON()).toEqual(before);
    await look(settings => {
      const kind = settings.querySelector('select');
      kind.value = 'text';
      kind.dispatchEvent(new Event('change'));
    });
    expect(defaultOf(editor, 'x')).toBe('***');
  });

  it('is inserted with *** from the toolbar', async () => {
    const { editor } = await open(chips[1][1], field('text'));
    editor.commands.focus('end');
    const app = createApp({ render: () => h(DocumentToolbar, { editor, fields: variables }) });
    app.mount(document.body.appendChild(document.createElement('div')));
    [...document.querySelectorAll('.emeds-toolbar-list button')].find(button => button.textContent === 'lungs').click();
    expect(defaultOf(editor, 'lungs')).toBe('***');
    app.unmount();
  });
});

describe('the toolbar menus by keyboard', () => {
  const heading = (id, text) => ({ type: 'heading', attrs: { level: 2, blockId: id }, content: [t(text)] });

  async function openMenu(title) {
    const editor = createDocumentEditor({
      content: doc(heading('a', 'Course'), p('a1', t('Fell')), heading('b', 'Exam'), p('b1', t('Clear'))),
    });
    const element = document.body.appendChild(document.createElement('div'));
    const app = createApp({ render: () => [h(DocumentToolbar, { editor }), h(EditorContent, { editor })] });
    app.mount(element);
    await nextTick();
    close = () => { app.unmount(); editor.destroy(); document.body.replaceChildren(); };
    editor.commands.setTextSelection(4);
    const summary = document.querySelector(`summary[title="${title}"]`);
    summary.focus();
    summary.parentElement.open = true;
    summary.parentElement.dispatchEvent(new Event('toggle'));
    await nextTick();
    const buttons = [...summary.parentElement.querySelectorAll('.emeds-toolbar-panel button')];
    return { editor, summary, button: text => buttons.find(button => button.textContent === text) };
  }

  const choose = button => {
    button.focus();
    click(button, 0);
  };

  it('puts the cursor in the new heading after New section', async () => {
    const { editor, button } = await openMenu('Section');
    choose(button('New section'));
    expect(editor.view.hasFocus()).toBe(true);
    type(editor, 'Plan');
    expect(editor.getJSON().content.map(node => node.content?.[0]?.text)).toEqual(['Course', 'Fell', 'Plan', undefined, 'Exam', 'Clear']);
  });

  it('puts the cursor in the next section after Remove', async () => {
    const { editor, button } = await openMenu('Section');
    choose(button('Remove'));
    expect(editor.view.hasFocus()).toBe(true);
    expect(editor.state.selection.$from.parent.textContent).toBe('Exam');
  });

  it('gives the focus back to the menu button after Escape', async () => {
    const { summary, button } = await openMenu('Table');
    button('Insert table').focus();
    press(document.activeElement, 'Escape');
    expect(summary.parentElement.open).toBe(false);
    expect(document.activeElement).toBe(summary);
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
