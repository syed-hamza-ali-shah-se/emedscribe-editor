// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import {
  BLANK, applyChanges, createDocumentEditor, placesAt, toDocumentHtml, toDocumentText,
} from '../src/document/index.js';
import { b, br, doc, p, t } from './helpers.js';

const r1 = { id: 'n-1', kind: 'file' };
const c1 = { id: 'n-c7-1', kind: 'file' };
const c2 = { id: 'n-c7-2', kind: 'check' };
const field = (key, attrs = {}, ...content) => ({
  type: 'variable', attrs: { key, kind: 'text', options: [], default: BLANK, ...attrs }, content,
});
const marked = (node, source) => ({ ...node, marks: [...(node.marks || []), { type: 'source', attrs: source }] });
const cell = (...inline) => ({ type: 'tableCell', content: [{ type: 'paragraph', content: inline }] });

const note = () => doc(
  p('b1', t('Course: '), field('course', {}, marked(t('Fell at home.'), r1), t(' '), b('Walks with a cane.'), br(), t('Eats well.'))),
  p('b2', t('Seen for a cough. Better today.')),
  p('b3', t('Lungs: '), field('lungs', { kind: 'select', options: ['Clear'] }, t('Clear')), t(' Plan: '), field('plan', { source: r1 }, t('Rest.'))),
  { type: 'heading', attrs: { level: 2, blockId: 'b4' }, content: [t('Exam')] },
  { type: 'table', attrs: { blockId: 'b5' }, content: [{ type: 'tableRow', content: [cell(t('Mood')), cell(field('mood', {}, t('Calm')))] }] },
  p('b6', t('Again: '), field('course', {}, t('Second.'))),
);

let editor = null;
afterEach(() => { editor?.destroy(); editor = null; });
const open = (content = note()) => { editor = createDocumentEditor({ content }); return editor; };
const json = () => editor.getJSON();
const fieldNode = (key, nth = 0) => {
  const found = [];
  editor.state.doc.descendants((node, pos) => { if (node.attrs.key === key) found.push({ node, pos }); });
  return found[nth];
};
const caretAfter = text => {
  let at = null;
  editor.state.doc.descendants((node, pos) => { if (at === null && node.isText && node.text.includes(text)) at = pos + node.text.indexOf(text) + text.length; });
  return at;
};
const course = { field: { key: 'course', index: 0 }, before: 'Fell at home. Walks with a cane.\nEats well.' };
const line = { block: { id: 'b2', index: 1 }, before: 'Seen for a cough. Better today.' };

describe('applyChanges', () => {
  it('applies every place as one step that one Undo takes back exactly, and Redo brings again', () => {
    open();
    const before = json();
    const result = applyChanges(editor, [
      { ...course, content: [marked(t('Fell at home.'), r1), t(' '), marked(t('Had surgery in May.'), c1)] },
      { ...line, content: [t('Cough, better.')] },
    ]);
    expect(result.applied).toBe(true);
    const after = json();
    expect(fieldNode('course').node.textContent).toBe('Fell at home. Had surgery in May.');
    expect(after.content[1].content).toEqual([t('Cough, better.')]);
    expect(after.content.map(block => block.attrs.blockId)).toEqual(before.content.map(block => block.attrs.blockId));
    editor.commands.undo();
    expect(json()).toEqual(before);
    editor.commands.redo();
    expect(json()).toEqual(after);
  });

  it('is not joined to typing just before or after it', () => {
    open();
    editor.commands.setTextSelection(caretAfter('Again: '));
    editor.commands.insertContent('x');
    const typed = json();
    applyChanges(editor, [{ ...line, content: [t('Short.')] }]);
    const changed = json();
    editor.commands.insertContent('y');
    editor.commands.undo();
    expect(json()).toEqual(changed);
    editor.commands.undo();
    expect(json()).toEqual(typed);
  });

  it('keeps the marks of kept text and the sources of new statements, and only those', () => {
    open();
    const content = [marked(t('Fell at home.'), r1), t(' '), b('Walks with a cane.'), br(), marked(t('Uses oxygen.'), c2), t(' Sleeps well.')];
    applyChanges(editor, [{ ...course, content }]);
    expect(json().content[0].content[1].content).toEqual(content);
    editor.commands.setTextSelection(caretAfter('Plan: '));
    editor.commands.insertContent('z');
    expect(json().content[0].content[1].content).toEqual(content);
  });

  it('takes a source off a new statement once the doctor edits it, as with any source', () => {
    open();
    applyChanges(editor, [{ ...line, content: [marked(t('Coughs at night.'), c1)] }]);
    editor.commands.setTextSelection(caretAfter('Coughs'));
    editor.commands.insertContent('!');
    expect(json().content[1].content).toEqual([t('Coughs! at night.')]);
  });

  it('clears a field\'s own source unless the change gives one, and its undo puts it back', () => {
    open();
    const plan = { field: { key: 'plan', index: 0 }, before: 'Rest.' };
    const { undo } = applyChanges(editor, [{ ...plan, content: [t('Rest and fluids.')] }]);
    expect(fieldNode('plan').node.attrs.source).toBeNull();
    expect(undo).toEqual([{ ...plan, before: 'Rest and fluids.', source: r1, content: [t('Rest.')] }]);
    applyChanges(editor, [{ ...plan, before: 'Rest and fluids.', source: c1, content: [t('Fluids.')] }]);
    expect(fieldNode('plan').node.attrs.source).toEqual(c1);
  });

  it('applies nothing when one place reads otherwise now, and says which', () => {
    open();
    editor.commands.setTextSelection(caretAfter('Better'));
    editor.commands.insertContent('!');
    const before = json();
    expect(applyChanges(editor, [
      { ...course, content: [t('Fell.')] },
      { ...line, content: [t('Short.')] },
    ])).toEqual({ applied: false, failed: [{ index: 1, reason: 'changed' }] });
    expect(json()).toEqual(before);
    editor.commands.undo();
    expect(json().content[1].content).toEqual([t(line.before)]);
  });

  it.each([
    ['a dropdown', { field: { key: 'lungs', index: 0 }, before: 'Clear' }, 'not_a_place'],
    ['a heading', { block: { id: 'b4', index: 3 }, before: 'Exam' }, 'not_a_place'],
    ['a table', { block: { id: 'b5', index: 4 }, before: 'Mood\tCalm' }, 'not_a_place'],
    ['a line holding fields', { block: { id: 'b1', index: 0 }, before: '' }, 'not_a_place'],
    ['a field that is not there', { field: { key: 'course', index: 2 }, before: '' }, 'missing'],
    ['a block that is not there', { block: { id: 'gone', index: 1 }, before: line.before }, 'missing'],
    ['no address', { before: '' }, 'invalid'],
  ])('refuses %s and touches nothing', (_name, change, reason) => {
    open();
    const before = json();
    expect(applyChanges(editor, [{ ...line, content: [t('Short.')] }, { ...change, content: [t('New')] }]))
      .toEqual({ applied: false, failed: [{ index: 1, reason }] });
    expect(json()).toEqual(before);
  });

  it.each([
    ['a field', [field('x')]],
    ['a paragraph', [{ type: 'paragraph' }]],
    ['a line break in text', [t('a\nb')]],
    ['an empty text', [t('')]],
    ['an unknown mark', [{ type: 'text', text: 'a', marks: [{ type: 'nope' }] }]],
    ['not a list', t('a')],
  ])('refuses content with %s', (_name, content) => {
    open();
    expect(applyChanges(editor, [{ ...line, content }])).toEqual({ applied: false, failed: [{ index: 0, reason: 'invalid' }] });
  });

  it('refuses the same place twice', () => {
    open();
    expect(applyChanges(editor, [{ ...line, content: [] }, { ...line, content: [t('b')] }]))
      .toEqual({ applied: false, failed: [{ index: 1, reason: 'duplicate' }] });
  });

  it('refuses everything in a note that can\'t be edited', () => {
    open();
    editor.setEditable(false);
    expect(applyChanges(editor, [{ ...line, content: [] }])).toEqual({ applied: false, failed: [{ index: 0, reason: 'not_editable' }] });
    expect(json().content[1].content).toEqual([t(line.before)]);
  });

  it('finds a field by key and number, in tables too, and a line by its index when it has no id', () => {
    open(doc(...note().content, { type: 'paragraph', content: [t('No id.')] }));
    const result = applyChanges(editor, [
      { field: { key: 'course', index: 1 }, before: 'Second.', content: [t('2nd.')] },
      { field: { key: 'mood', index: 0 }, before: 'Calm', content: [t('Anxious')] },
      { block: { id: null, index: 6 }, before: 'No id.', content: [t('Now.')] },
    ]);
    expect(result.applied).toBe(true);
    expect(fieldNode('course', 0).node.textContent).toBe(course.before.replace('\n', ''));
    expect(fieldNode('course', 1).node.textContent).toBe('2nd.');
    expect(fieldNode('mood').node.textContent).toBe('Anxious');
    expect(editor.state.doc.child(6).textContent).toBe('Now.');
  });

  it('empties a place, matches before with \\r\\n, and its undo restores it', () => {
    open();
    const first = json().content[0];
    const { undo } = applyChanges(editor, [{ ...course, before: course.before.replace('\n', '\r\n'), content: [] }]);
    expect(fieldNode('course').node.childCount).toBe(0);
    editor.commands.setTextSelection(caretAfter('Better'));
    editor.commands.insertContent('!');
    const typed = json();
    applyChanges(editor, undo);
    expect(json().content[0]).toEqual(first);
    editor.commands.undo();
    expect(json()).toEqual(typed);
  });

  it('changes the field the cursor is in, and moves no other field', () => {
    open();
    editor.commands.setTextSelection(fieldNode('course').pos + 3);
    expect(applyChanges(editor, [{ ...course, content: [t('Fell.')] }]).applied).toBe(true);
    expect(fieldNode('course').node.textContent).toBe('Fell.');
    expect(fieldNode('course', 1).node.textContent).toBe('Second.');
  });

  it('leaves no source ids in the copied note', () => {
    open();
    applyChanges(editor, [{ ...line, content: [marked(t('Coughs.'), c1)] }]);
    expect(toDocumentHtml(json())).not.toContain('n-c7');
    expect(toDocumentText(json())).toContain('Coughs.');
  });
});

describe('placesAt', () => {
  const at = (from, to = from) => {
    editor.commands.setTextSelection({ from, to });
    return placesAt(editor);
  };

  it('is the field or line of a caret, and nothing outside one', () => {
    open();
    expect(at(caretAfter('Fell'))).toEqual([{ field: { key: 'course', index: 0 } }]);
    expect(at(caretAfter('Seen'))).toEqual([{ block: { id: 'b2', index: 1 } }]);
    expect(at(caretAfter('Calm'))).toEqual([{ field: { key: 'mood', index: 0 } }]);
    expect(at(caretAfter('Cour'))).toEqual([]);
    expect(at(caretAfter('Exa'))).toEqual([]);
  });

  it('is the one place a range inside it touches', () => {
    open();
    expect(at(caretAfter('Fell'), caretAfter('Walks'))).toEqual([{ field: { key: 'course', index: 0 } }]);
  });

  it('is every place a range touches, in order, skipping dropdowns and headings', () => {
    open();
    expect(at(caretAfter('Eats'), caretAfter('Res'))).toEqual([
      { field: { key: 'course', index: 0 } },
      { block: { id: 'b2', index: 1 } },
      { field: { key: 'plan', index: 0 } },
    ]);
    expect(at(caretAfter('Exa'), caretAfter('Sec'))).toEqual([
      { field: { key: 'mood', index: 0 } },
      { field: { key: 'course', index: 1 } },
    ]);
  });

  it('does not take a line the range only ends at', () => {
    open();
    const { node, pos } = fieldNode('course');
    expect(at(caretAfter('Fell'), pos + node.nodeSize + 2)).toEqual([{ field: { key: 'course', index: 0 } }]);
  });
});
