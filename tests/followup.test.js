// @vitest-environment jsdom
// A field's rule at a follow-up, the last visit's answer, and the doctor's request to the AI.
import { afterEach, describe, expect, it } from 'vitest';
import { createApp, h, nextTick } from 'vue';
import { EditorContent } from '@tiptap/vue-3';
import { createTemplateEditor } from '../src/createTemplateEditor.js';
import { undoDepth } from '@tiptap/pm/history';
import { BLANK, CHECKED, UNCHECKED, createDocumentEditor, fillFields, toDocumentHtml, toDocumentText } from '../src/document/index.js';
import { doc, p, t } from './helpers.js';

const field = (key, attrs = {}, value = '') => ({
  type: 'variable',
  attrs: { key, kind: 'text', options: [], default: BLANK, label: null, source: null, ...attrs },
  ...(value ? { content: [t(value)] } : {}),
});
// A line as the document editor saves it.
const line = (blockId, ...content) => ({ type: 'paragraph', attrs: { textAlign: null, blockId }, content });
const DOCTOR = { id: null, kind: 'doctor' };

let close = null;
afterEach(() => close?.());

async function mount(options) {
  const editor = createDocumentEditor(options);
  const app = createApp({ render: () => h(EditorContent, { editor }) });
  app.mount(document.body.appendChild(document.createElement('div')));
  await nextTick();
  await nextTick();
  close = () => { app.unmount(); editor.destroy(); document.body.replaceChildren(); };
  return editor;
}

const press = (element, key, init = {}) => element.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init }));
const altEnter = editor => press(editor.view.dom, 'Enter', { altKey: true });
const click = (element, detail = 1) => element.dispatchEvent(new MouseEvent('click', { detail, bubbles: true }));
const fieldAt = (editor, key) => {
  let found = null;
  editor.state.doc.descendants((node, pos) => { if (!found && node.attrs.key === key) found = { pos, node }; });
  return found;
};
const fieldsOf = json => {
  const fields = [];
  const visit = node => (node.type === 'variable' ? fields.push(node) : (node.content || []).forEach(visit));
  visit(json);
  return fields;
};
const copy = editor => {
  editor.commands.selectAll();
  const { dom, text } = editor.view.serializeForClipboard(editor.state.selection.content());
  return `${dom.innerHTML}\n${text}`;
};

describe('a document without the new attributes', () => {
  // As the document editor saves it today.
  const saved = doc(
    line('b1', t('Pain: '), field('pain', {}, 'mild'), t(' Lungs: '), field('lungs', { kind: 'select', options: ['Clear'] })),
    line('b2', field('allergies', { source: { id: 'r1', kind: 'file' } }, 'None')),
  );

  it.each(['note', 'template'])('saves byte for byte as it was opened, in a %s', mode => {
    const editor = createDocumentEditor({ mode, content: saved });
    expect(JSON.stringify(editor.getJSON())).toBe(JSON.stringify(saved));
    editor.destroy();
  });

  it('gets none of them when edited elsewhere, or when a section is started without requests', () => {
    const editor = createDocumentEditor({ content: saved });
    editor.commands.insertContentAt(1, 'Today. ');
    editor.commands.newSection();
    const json = JSON.stringify(editor.getJSON());
    expect(json).not.toMatch(/followup|previous|request/);
    editor.destroy();
  });

  it('gets none when a field\'s settings are only looked at', async () => {
    const editor = await mount({ mode: 'template', content: saved });
    click(editor.view.dom.querySelector('[data-variable-key=pain]'));
    await nextTick();
    click(document.body);
    await nextTick();
    expect(JSON.stringify(editor.getJSON())).not.toContain('followup');
  });

  it('keeps them when it has them', () => {
    const content = doc(line('b1', field('x', { followup: 'ask', previous: 'Clear', request: 'Short.' })));
    const editor = createDocumentEditor({ content });
    expect(JSON.stringify(editor.getJSON())).toBe(JSON.stringify(content));
    editor.destroy();
  });
});

describe('the rule of a field', () => {
  const settings = () => document.querySelector('.emeds-inspector');
  const ruleSelect = () => settings()?.querySelector('select[aria-label="In a follow-up"]');

  it('is set by keyboard in a template, and Not set leaves it out', async () => {
    const editor = await mount({ mode: 'template', content: doc(p('b1', field('x'))) });
    const chip = editor.view.dom.querySelector('[data-variable-key=x]');
    const choose = async value => {
      press(chip, 'Enter');
      await nextTick();
      expect([...ruleSelect().options].map(option => option.text)).toEqual(['Not set', 'Update', 'Keep', 'Ask again']);
      ruleSelect().value = value;
      ruleSelect().dispatchEvent(new Event('change'));
      press(document, 'Escape');
      await nextTick();
    };
    await choose('ask');
    expect(editor.getJSON().content[0].content[0].attrs.followup).toBe('ask');
    await choose('keep');
    expect(editor.getJSON().content[0].content[0].attrs.followup).toBe('keep');
    await choose('');
    expect(JSON.stringify(editor.getJSON())).not.toContain('followup');
  });

  it('is not offered by the old template editor, nor in a note', async () => {
    const old = createTemplateEditor({ content: doc(p('b1', field('x'))) });
    const app = createApp({ render: () => h(EditorContent, { editor: old }) });
    app.mount(document.body.appendChild(document.createElement('div')));
    await nextTick();
    click(old.view.dom.querySelector('[data-variable-key=x]'));
    await nextTick();
    expect(settings()).not.toBeNull();
    expect(ruleSelect()).toBeFalsy();
    click(document.body);
    app.unmount();
    old.destroy();

    const editor = await mount({ content: doc(p('b1', field('x', { followup: 'ask' }))) });
    expect(document.body.innerHTML).not.toContain('follow-up');
    expect(editor.getJSON().content[0].content[0].attrs.followup).toBe('ask');
  });

  it('is pasted with the field from one template into another', () => {
    const from = createDocumentEditor({ mode: 'template', content: doc(p('b1', field('x', { followup: 'keep' }))) });
    from.commands.selectAll();
    const { dom } = from.view.serializeForClipboard(from.state.selection.content());
    const into = createDocumentEditor({ mode: 'template', content: doc(p('b2', t('a'))) });
    into.view.pasteHTML(dom.innerHTML, new Event('paste'));
    expect(fieldsOf(into.getJSON())[0].attrs.followup).toBe('keep');
    from.destroy();
    into.destroy();
  });
});

describe('the last visit\'s answer', () => {
  const note = () => doc(p('b1',
    t('Pain: '), field('pain', { previous: 'Mild, at night' }, BLANK),
    t(' Fall: '), field('fall', { kind: 'checkbox', previous: CHECKED }),
    t(' Seen: '), field('seen', { kind: 'date', previous: '05/02/2026' }, BLANK),
    t(' Lungs: '), field('lungs', { kind: 'select', options: ['Clear', 'Wheezes'], previous: 'Clear, crackles' }, BLANK),
    t(' Mood: '), field('mood', { previous: 'Calm' }, 'Low'),
  ));

  it.each([
    ['text', 'pain', 'Mild, at night'],
    ['checkbox', 'fall', CHECKED],
    ['date', 'seen', '05/02/2026'],
  ])('is taken in a %s field with Alt+Enter, as the doctor\'s answer, and Undo takes it back', async (kind, key, value) => {
    const editor = await mount({ content: note() });
    const { pos, node } = fieldAt(editor, key);
    if (kind === 'text') editor.commands.setTextSelection({ from: pos + 1, to: pos + 1 + node.content.size });
    else editor.commands.setNodeSelection(pos);
    altEnter(editor);
    expect(fieldAt(editor, key).node.textContent).toBe(value);
    expect(fieldAt(editor, key).node.attrs.source).toEqual(DOCTOR);
    expect(fieldAt(editor, key).node.attrs.previous).toBe(node.attrs.previous);
    editor.commands.undo();
    expect(fieldAt(editor, key).node.textContent).toBe(node.textContent);
    expect(fieldAt(editor, key).node.attrs.source).toBeNull();
  });

  it('shows beside a blank field, named for screen readers, and a click takes it', async () => {
    const editor = await mount({ content: note() });
    const hints = [...editor.view.dom.querySelectorAll('.emeds-last-answer')];
    expect(hints.map(hint => hint.getAttribute('aria-label'))).toEqual([
      'Take last visit\'s answer: Mild, at night (Alt+Enter)',
      `Take last visit's answer: ${CHECKED} (Alt+Enter)`,
      'Take last visit\'s answer: 05/02/2026 (Alt+Enter)',
    ]);
    hints[0].click();
    expect(fieldAt(editor, 'pain').node.textContent).toBe('Mild, at night');
    expect(editor.view.dom.querySelectorAll('.emeds-last-answer')).toHaveLength(2);
  });

  it('is not taken over a field the doctor answered, nor in a note that can\'t be edited', async () => {
    const editor = await mount({ content: note() });
    const mood = fieldAt(editor, 'mood');
    editor.commands.setTextSelection(mood.pos + 2);
    altEnter(editor);
    expect(fieldAt(editor, 'mood').node.textContent).toBe('Low');
    editor.setEditable(false);
    editor.commands.setNodeSelection(fieldAt(editor, 'fall').pos);
    altEnter(editor);
    expect(fieldAt(editor, 'fall').node.textContent).toBe('');
    expect(editor.view.dom.querySelector('.emeds-last-answer')).toBeNull();
    expect(editor.view.dom.querySelector('.emeds-put-back')).toBeNull();
  });

  it('is listed first in a dropdown, marked, and taken by keyboard', async () => {
    const editor = await mount({ content: note() });
    const lungs = editor.view.dom.querySelector('[data-variable-key=lungs]');
    editor.commands.setNodeSelection(fieldAt(editor, 'lungs').pos);
    editor.view.focus();
    click(lungs, 0);
    await nextTick();
    const options = [...document.querySelectorAll('.emeds-picker-popover [role=option]')];
    expect(options.map(option => option.textContent)).toEqual(['Clear, crackleslast visit', 'Clear', 'Wheezes']);
    expect(document.activeElement).toBe(options[0]);
    press(options[0], 'Enter');
    await nextTick();
    expect(document.querySelector('.emeds-picker-popover')).toBeNull();
    expect(fieldAt(editor, 'lungs').node.textContent).toBe('Clear, crackles');
    expect(fieldAt(editor, 'lungs').node.attrs.source).toEqual(DOCTOR);
  });

  it('shows only when the field can take it, and the blank marker is no answer', async () => {
    const editor = await mount({
      content: doc(p('b1',
        field('a', { kind: 'date', previous: '2026-05-02' }),
        field('b', { kind: 'date', previous: '5/2/26' }),
        field('c', { kind: 'checkbox', previous: 'Yes' }),
        field('d', { previous: BLANK }, BLANK),
        field('e', { previous: '  ' }),
        field('f', { kind: 'select', options: ['Clear'], previous: ` ${BLANK} ` }, BLANK),
      )),
    });
    expect(editor.view.dom.querySelector('.emeds-last-answer')).toBeNull();
    const before = JSON.stringify(editor.getJSON());
    ['a', 'b', 'c', 'd', 'e'].forEach(key => {
      editor.commands.setNodeSelection(fieldAt(editor, key).pos);
      altEnter(editor);
    });
    expect(JSON.stringify(editor.getJSON())).toBe(before);
    expect(undoDepth(editor.state)).toBe(0);
    click(editor.view.dom.querySelector('[data-variable-key=f]'));
    await nextTick();
    expect([...document.querySelectorAll('.emeds-picker-popover [role=option]')].map(option => option.textContent)).toEqual(['Clear']);
  });

  it('replaces an answered dropdown from its list, but no other answered field', async () => {
    const editor = await mount({ content: doc(p('b1',
      field('lungs', { kind: 'select', options: ['Clear', 'Wheezes'], previous: 'Wheezes' }, 'Clear'),
      field('mood', { previous: 'Calm' }, 'Low'),
    )) });
    expect(editor.commands.takePrevious(fieldAt(editor, 'mood').pos)).toBe(false);
    expect(editor.commands.takePrevious(fieldAt(editor, 'lungs').pos)).toBe(false);
    click(editor.view.dom.querySelector('[data-variable-key=lungs]'));
    await nextTick();
    document.querySelector('.emeds-picker-previous').click();
    await nextTick();
    expect(fieldAt(editor, 'lungs').node.textContent).toBe('Wheezes');
    expect(fieldAt(editor, 'mood').node.textContent).toBe('Low');
  });

  it('taken, is kept by a later fill', async () => {
    const editor = await mount({ content: note() });
    editor.commands.takePrevious(fieldAt(editor, 'pain').pos);
    editor.commands.setTextSelection(1);
    expect(fillFields(editor, { pain: { value: 'Severe', source: { id: 'r9', kind: 'file' } }, seen: { value: '06/01/2026' } }))
      .toEqual({ filled: ['seen'], rejected: [], kept: ['pain'] });
    expect(fieldAt(editor, 'pain').node.textContent).toBe('Mild, at night');
    expect(fieldAt(editor, 'pain').node.attrs.source).toEqual(DOCTOR);
  });

  it('is never copied out', () => {
    const editor = createDocumentEditor({ content: note() });
    const out = [toDocumentHtml(editor.getJSON()), toDocumentText(editor.getJSON()), copy(editor)].join('\n');
    ['Mild, at night', '05/02/2026', 'crackles', 'Calm'].forEach(text => expect(out).not.toContain(text));
    editor.destroy();
  });
});

describe('the last visit\'s answer of a field the AI rewrote', () => {
  const AI = { id: 'r1', kind: 'file' };
  const ai = text => ({ type: 'text', marks: [{ type: 'source', attrs: AI }], text });
  const rewritten = (key, attrs, ...content) => ({ ...field(key, attrs), content });
  const note = () => doc(line('b1',
    t('Course: '), rewritten('course', { previous: 'Stable on <b>room</b> air' }, ai('Weaned to room air')),
    t(' Lungs: '), rewritten('lungs', { kind: 'select', options: ['Clear', 'Wheezes'], previous: 'Wheezes' }, t('Clear')),
  ));
  const control = editor => editor.view.dom.querySelector('.emeds-put-back');

  it('shows a quiet control beside it, named for screen readers, with the last answer as its title', async () => {
    const editor = await mount({ content: note() });
    const controls = editor.view.dom.querySelectorAll('.emeds-put-back');
    expect(controls).toHaveLength(1);
    expect(controls[0].textContent).toBe('Last visit');
    expect(controls[0].title).toBe('Stable on <b>room</b> air');
    expect(controls[0].getAttribute('aria-label')).toBe('Use last visit\'s answer');
    expect(controls[0].tabIndex).toBe(0);
    expect(controls[0].previousElementSibling.dataset.variableKey).toBe('course');
    expect(editor.view.dom.querySelector('.emeds-last-answer')).toBeNull();
  });

  it('a click puts it back as text, as the doctor\'s, keeps `previous`, and one Undo brings the AI text back', async () => {
    const editor = await mount({ content: note() });
    const before = JSON.stringify(editor.getJSON());
    control(editor).click();
    const { node } = fieldAt(editor, 'course');
    expect(node.textContent).toBe('Stable on <b>room</b> air');
    expect(node.content.childCount).toBe(1);
    expect(node.firstChild.marks).toEqual([]);
    expect(node.attrs.source).toEqual(DOCTOR);
    expect(node.attrs.previous).toBe('Stable on <b>room</b> air');
    expect(control(editor)).toBeNull();
    expect(undoDepth(editor.state)).toBe(1);
    editor.commands.undo();
    expect(JSON.stringify(editor.getJSON())).toBe(before);
    expect(control(editor)).not.toBeNull();
  });

  it('is put back with Alt+Enter in the field, as its own Undo step', async () => {
    const editor = await mount({ content: note() });
    const { pos, node } = fieldAt(editor, 'course');
    editor.commands.setTextSelection(pos + 1 + node.content.size);
    editor.commands.insertContent('!');
    altEnter(editor);
    expect(fieldAt(editor, 'course').node.textContent).toBe('Stable on <b>room</b> air');
    expect(fieldAt(editor, 'course').node.attrs.source).toEqual(DOCTOR);
    editor.commands.undo();
    expect(fieldAt(editor, 'course').node.textContent).toBe('Weaned to room air!');
  });

  it('is put back with Alt+Enter over a field whose own source is not the doctor', async () => {
    const editor = await mount({ content: doc(line('b1', rewritten('x', { previous: 'Calm', source: AI }, t('Low')))) });
    editor.commands.setTextSelection(fieldAt(editor, 'x').pos + 2);
    altEnter(editor);
    expect(fieldAt(editor, 'x').node.textContent).toBe('Calm');
    expect(fieldAt(editor, 'x').node.attrs.source).toEqual(DOCTOR);
  });

  it('is not put back with Alt+Enter over what the doctor wrote, but the button still shows', async () => {
    const editor = await mount({ content: doc(line('b1',
      rewritten('typed', { previous: 'Calm' }, t('Low')),
      rewritten('own', { previous: 'Calm', source: DOCTOR }, { type: 'text', marks: [{ type: 'source', attrs: DOCTOR }], text: 'Low' }),
    )) });
    expect(editor.view.dom.querySelectorAll('.emeds-put-back')).toHaveLength(2);
    ['typed', 'own'].forEach(key => {
      editor.commands.setTextSelection(fieldAt(editor, key).pos + 2);
      altEnter(editor);
      expect(fieldAt(editor, key).node.textContent).toBe('Low');
    });
    expect(undoDepth(editor.state)).toBe(0);
    control(editor).click();
    expect(fieldAt(editor, 'typed').node.textContent).toBe('Calm');
  });

  it('is put back from the keyboard on the button, also beside a request field', async () => {
    const editor = await mount({ requests: true, content: doc(line('b1',
      rewritten('own_1', { previous: 'Calm', request: 'Short.' }, ai('Low')),
    )) });
    press(control(editor), 'Enter');
    expect(fieldAt(editor, 'own_1').node.textContent).toBe('Calm');
    editor.commands.undo();
    press(control(editor), ' ');
    expect(fieldAt(editor, 'own_1').node.textContent).toBe('Calm');
  });

  it('names a checkbox\'s last answer in a word', async () => {
    const editor = await mount({ content: doc(line('b1',
      rewritten('fell', { kind: 'checkbox', previous: 'true' }, t(UNCHECKED)),
      rewritten('dizzy', { kind: 'checkbox', previous: UNCHECKED }, t(CHECKED)),
    )) });
    expect([...editor.view.dom.querySelectorAll('.emeds-put-back')].map(button => button.title)).toEqual(['Checked', 'Not checked']);
  });

  it('is not shown, nor taken by Alt+Enter, when there is nothing to put back', async () => {
    const editor = await mount({ content: doc(p('b1',
      rewritten('same', { previous: 'Calm' }, t('Calm')),
      rewritten('blank', { previous: BLANK }, t('Low')),
      rewritten('empty', { previous: ' ' }, t('Low')),
      rewritten('date', { kind: 'date', previous: '2026-05-02' }, t('05/02/2026')),
      rewritten('lungs', { kind: 'select', options: ['Clear', 'Wheezes'], previous: 'Wheezes' }, t('Clear')),
      rewritten('none', {}, t('Low')),
    )) });
    expect(control(editor)).toBeNull();
    const before = JSON.stringify(editor.getJSON());
    ['same', 'blank', 'empty', 'date', 'lungs', 'none'].forEach(key => {
      editor.commands.setNodeSelection(fieldAt(editor, key).pos);
      altEnter(editor);
    });
    expect(JSON.stringify(editor.getJSON())).toBe(before);
    expect(undoDepth(editor.state)).toBe(0);
  });

  it('is not shown in a note that can\'t be edited, nor in a template', async () => {
    const editor = await mount({ content: note() });
    editor.setEditable(false);
    expect(control(editor)).toBeNull();
    editor.commands.setNodeSelection(fieldAt(editor, 'course').pos);
    altEnter(editor);
    expect(fieldAt(editor, 'course').node.textContent).toBe('Weaned to room air');
    close();
    const template = await mount({ mode: 'template', content: note() });
    expect(control(template)).toBeNull();
  });

  it('leaves the saved document as it was opened', async () => {
    const editor = await mount({ content: note() });
    expect(JSON.stringify(editor.getJSON())).toBe(JSON.stringify(note()));
  });
});

describe('a value from the last visit', () => {
  const lastVisit = { id: 's1', kind: 'last_visit' };
  const today = { id: 's2', kind: 'chart' };

  it('looks different from today\'s values, with a name for screen readers', async () => {
    const editor = await mount({
      content: doc(p('b1',
        field('meds', { source: lastVisit }, 'Aspirin'),
        field('vitals', { source: today }, 'BP 120/80'),
        field('course', {}),
      )),
    });
    editor.commands.setContent(doc(p('b1',
      field('meds', { source: lastVisit }, 'Aspirin'),
      field('vitals', { source: today }, 'BP 120/80'),
      { ...field('course'), content: [{ ...t('Fell.'), marks: [{ type: 'source', attrs: lastVisit }] }, { ...t(' Rehab.'), marks: [{ type: 'source', attrs: today }] }] },
    )));
    const marked = [...editor.view.dom.querySelectorAll('.emeds-last-visit')];
    expect(marked.map(element => element.textContent)).toEqual(['Aspirin', 'Fell.']);
    marked.forEach(element => expect(element.getAttribute('aria-description')).toBe('From last visit'));
    expect(editor.view.dom.querySelector('[data-variable-key=vitals]').classList.contains('emeds-last-visit')).toBe(false);
  });
});

describe('the doctor\'s request to the AI', () => {
  const content = doc(p('b1', t('Note')));
  const ownField = editor => fieldsOf(editor.getJSON()).find(node => node.attrs.key.startsWith('own_'));

  it('comes with a section the doctor starts, as a blank text field under the heading', async () => {
    const editor = await mount({ content, requests: true });
    editor.commands.newSection();
    const { content: blocks } = editor.getJSON();
    expect(blocks.map(block => block.type)).toEqual(['paragraph', 'heading', 'paragraph']);
    const own = blocks[2].content[0];
    expect(own.attrs).toMatchObject({ kind: 'text', default: BLANK, request: '' });
    expect(own.attrs.key).toMatch(/^own_[0-9a-f]{12}$/);
    expect(editor.view.dom.querySelector('.emeds-request input').getAttribute('aria-label')).toBe('Tell the AI what to write here');
  });

  it.each(['Enter', 'Escape'])('is typed by keyboard, kept on the field at every key, back with %s, and one Undo takes it back', async key => {
    const editor = await mount({ content, requests: true });
    editor.commands.newSection();
    const { pos } = fieldAt(editor, ownField(editor).attrs.key);
    editor.commands.setTextSelection(pos + 1);
    editor.view.focus();
    altEnter(editor);
    const input = editor.view.dom.querySelector('.emeds-request input');
    expect(document.activeElement).toBe(input);
    ['Sum', 'Summarize', 'Summarize the wound care'].forEach(value => {
      input.value = value;
      input.dispatchEvent(new Event('input'));
      expect(ownField(editor).attrs.request).toBe(value);
    });
    press(input, key);
    expect(document.activeElement).not.toBe(input);
    expect(editor.state.selection.from).toBe(pos + 1);
    expect(ownField(editor).attrs.request).toBe('Summarize the wound care');
    editor.commands.undo();
    expect(ownField(editor).attrs.request).toBe('');
    expect(input.value).toBe('');
    expect(editor.view.dom.querySelector('.emeds-request input')).toBe(input);
    editor.commands.undo();
    expect(ownField(editor)).toBeUndefined();
  });

  it('is not shown without requests, and a stored one is saved untouched', async () => {
    const content = doc(line('b1', field('own_a1', { request: 'Summarize the wound care' })));
    const editor = await mount({ content });
    expect(editor.view.dom.querySelector('.emeds-request')).toBeNull();
    editor.commands.setTextSelection(2);
    altEnter(editor);
    expect(JSON.stringify(editor.getJSON())).toBe(JSON.stringify(content));
  });

  it('is never copied out', async () => {
    const editor = await mount({ content: doc(p('b1', field('own_a1', { request: 'Summarize the wound care' }))) });
    const out = [toDocumentHtml(editor.getJSON()), toDocumentText(editor.getJSON()), copy(editor)].join('\n');
    expect(out).not.toContain('wound');
  });

  it('is only in a note, and only when asked for', async () => {
    const template = createDocumentEditor({ mode: 'template', content, requests: true });
    template.commands.newSection();
    expect(fieldsOf(template.getJSON())).toEqual([]);
    template.destroy();
    const editor = createDocumentEditor({ content });
    editor.commands.newSection();
    expect(fieldsOf(editor.getJSON())).toEqual([]);
    editor.destroy();
  });
});
