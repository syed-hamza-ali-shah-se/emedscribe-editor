// @vitest-environment jsdom
//
// DOM-level regressions that the pure-JSON tests can't cover: the variable
// schema accepting hardBreaks, Enter inserting a line break inside a
// variable, and dropdown items inserting on mouse selection.
import { describe, it, expect } from 'vitest';
import { createNoteEditor } from '../src/createNoteEditor.js';
import { doc, p, t } from './helpers.js';

function multilineVariable() {
  return {
    type: 'variable',
    attrs: { key: 'vitals', kind: 'text', options: [], default: '', label: null },
    content: [
      { type: 'text', text: 'BP: 120/80 mmHg' },
      { type: 'hardBreak' },
      { type: 'text', text: '- Temp: 98 F' },
    ],
  };
}

function variablePos(editor) {
  let found = null;
  editor.state.doc.descendants((node, pos) => {
    if (!found && node.type.name === 'variable') found = { node, pos };
  });
  return found;
}

describe('multi-line variable values', () => {
  it('hardBreaks inside a variable survive the editor round trip', () => {
    const editor = createNoteEditor({
      content: doc(p('b1', t('Before '), multilineVariable())),
    });
    const json = editor.getJSON();
    const variable = json.content[0].content[1];
    expect(variable.type).toBe('variable');
    expect(variable.content.map(n => n.type)).toEqual(['text', 'hardBreak', 'text']);
    editor.destroy();
  });

  it('normalizes literal \\n text into hardBreaks on load', () => {
    const legacy = {
      type: 'variable',
      attrs: { key: 'vitals', kind: 'text', options: [], default: '', label: null },
      content: [{ type: 'text', text: 'BP: 120/80\n- Temp: 98' }],
    };
    const editor = createNoteEditor({ content: doc(p('b1', legacy)) });
    const variable = editor.getJSON().content[0].content[0];
    expect(variable.content.map(n => n.type)).toEqual(['text', 'hardBreak', 'text']);
    expect(variable.content[0].text).toBe('BP: 120/80');
    editor.destroy();
  });

  it('Enter inserts a hardBreak when the caret is inside a variable', () => {
    const editor = createNoteEditor({
      content: doc(p('b1', multilineVariable())),
    });
    const { node, pos } = variablePos(editor);
    // caret at the end of the variable's content
    editor.commands.setTextSelection(pos + node.nodeSize - 1);
    const handled = editor.commands.keyboardShortcut('Enter');
    expect(handled).toBe(true);
    const variable = editor.getJSON().content[0].content[0];
    expect(variable.content.map(n => n.type))
      .toEqual(['text', 'hardBreak', 'text', 'hardBreak']);
    editor.destroy();
  });

  it('Enter outside a variable still splits the paragraph', () => {
    const editor = createNoteEditor({ content: doc(p('b1', t('plain text'))) });
    editor.commands.setTextSelection(6);
    editor.commands.keyboardShortcut('Enter');
    expect(editor.getJSON().content).toHaveLength(2);
    editor.destroy();
  });

  it('Enter just AFTER a text variable continues the value on a new line', () => {
    const editor = createNoteEditor({
      content: doc(p('b1', multilineVariable(), t(' after'))),
    });
    const { node, pos } = variablePos(editor);
    // caret in the paragraph, immediately after the variable node; go through
    // the real keymap path (editor.commands.keyboardShortcut wraps handlers
    // in an extra transaction that skews the resulting selection).
    editor.commands.setTextSelection(pos + node.nodeSize);
    const event = new KeyboardEvent('keydown', { key: 'Enter', cancelable: true });
    const handled = editor.view.someProp('handleKeyDown', f => f(editor.view, event));
    expect(handled).toBe(true);

    const json = editor.getJSON();
    expect(json.content).toHaveLength(1); // paragraph NOT split
    const variable = json.content[0].content[0];
    expect(variable.content.at(-1).type).toBe('hardBreak');
    // caret ended up inside the variable, right after the new break
    expect(editor.state.selection.from).toBe(pos + node.nodeSize);
    expect(editor.state.selection.$from.parent.type.name).toBe('variable');
    editor.destroy();
  });
});

describe('typing at the end-of-variable boundary', () => {
  it('routes typed text into the variable value', () => {
    const el = document.createElement('div');
    document.body.appendChild(el);
    const editor = createNoteEditor({
      element: el,
      content: doc(p('b1', multilineVariable(), t(' after'))),
    });
    const { node, pos } = variablePos(editor);
    const boundary = pos + node.nodeSize; // caret just after the variable
    editor.commands.setTextSelection(boundary);
    const handled = editor.view.someProp('handleTextInput', f =>
      f(editor.view, boundary, boundary, 'X'));
    expect(handled).toBe(true);

    const variable = editor.getJSON().content[0].content[0];
    expect(variable.content.at(-1).text.endsWith('X')).toBe(true);
    // paragraph text after the variable untouched, caret still inside
    expect(editor.getJSON().content[0].content[1].text).toBe(' after');
    expect(editor.state.selection.$from.parent.type.name).toBe('variable');
    editor.destroy();
    el.remove();
  });
});

describe('variable highlighting decorations', () => {
  it('flashVariable decorates the node and clears after the duration', async () => {
    const el = document.createElement('div');
    document.body.appendChild(el);
    const editor = createNoteEditor({
      element: el,
      content: doc(p('b1', t('before '), multilineVariable())),
    });
    expect(editor.view.dom.querySelector('.is-highlighted')).toBeNull();
    expect(editor.commands.flashVariable('vitals', 40)).toBe(true);
    expect(editor.view.dom.querySelector('.emeds-variable.is-highlighted')).toBeTruthy();
    expect(editor.commands.flashVariable('no_such_key')).toBe(false);
    await new Promise(r => setTimeout(r, 80));
    expect(editor.view.dom.querySelector('.is-highlighted')).toBeNull();
    editor.destroy();
    el.remove();
  });

  it('the variable under the caret gets is-active', () => {
    const el = document.createElement('div');
    document.body.appendChild(el);
    const editor = createNoteEditor({
      element: el,
      content: doc(p('b1', multilineVariable(), t(' after'))),
    });
    const { pos } = variablePos(editor);
    editor.commands.setTextSelection(pos + 2); // inside the value
    expect(editor.view.dom.querySelector('.emeds-variable.is-active')).toBeTruthy();
    editor.commands.setTextSelection(editor.state.doc.content.size - 1); // out in the paragraph
    expect(editor.view.dom.querySelector('.emeds-variable.is-active')).toBeNull();
    editor.destroy();
    el.remove();
  });
});

describe('dot phrase dropdown', () => {
  it('inserts the phrase on mousedown of an item', async () => {
    const el = document.createElement('div');
    document.body.appendChild(el);
    const editor = createNoteEditor({
      element: el,
      content: doc(p('b1')),
      phrases: () => [{ id: 1, triggers: ['.ros'], label: 'ROS', content: 'ROS line 1\nROS line 2' }],
    });
    editor.commands.focus('end');
    editor.commands.insertContent('.');
    await new Promise(r => setTimeout(r, 30));

    const item = document.querySelector('.emeds-dot-dropdown .emeds-dot-item');
    expect(item).toBeTruthy();
    item.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
    await new Promise(r => setTimeout(r, 10));

    expect(editor.getText()).toContain('ROS line 1');
    expect(document.querySelector('.emeds-dot-dropdown')).toBeNull();
    editor.destroy();
    el.remove();
  });
});
