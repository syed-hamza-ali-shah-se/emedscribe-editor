// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import {
  BLANK, CHECKED, UNCHECKED, applyChanges, blocksText, checkChanges, checkUndo, createDocumentEditor, placesAt,
  toDocumentHtml, toDocumentText, undoChanges,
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

  it.each([[undefined, [{ index: 0, reason: 'invalid' }]], ['x', [{ index: 0, reason: 'invalid' }]], [[null], [{ index: 0, reason: 'invalid' }]]])('refuses %j as changes', (changes, failed) => {
    open();
    expect(applyChanges(editor, changes)).toEqual({ applied: false, failed });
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

  it('refuses everything in a template', () => {
    editor = createDocumentEditor({ content: note(), mode: 'template' });
    const before = json();
    expect(applyChanges(editor, [{ ...line, content: [] }, { ...course, content: [] }])).toEqual({
      applied: false, failed: [{ index: 0, reason: 'not_editable' }, { index: 1, reason: 'not_editable' }],
    });
    expect(json()).toEqual(before);
  });

  it('matches before against stored text holding \\r', () => {
    open(doc(p('b1', field('x', {}, t('One\r\nTwo\rThree')))));
    const x = { field: { key: 'x', index: 0 } };
    expect(applyChanges(editor, [{ ...x, before: 'One\r\nTwo\rThree', content: [t('Done.')] }]).applied).toBe(true);
    expect(fieldNode('x').node.textContent).toBe('Done.');
  });

  it('leaves a place that would stay as it is, and with nothing to change adds no step', () => {
    open();
    let updates = 0;
    editor.on('update', () => { updates += 1; });
    const same = [{ ...line, content: [t(line.before)] }, { field: { key: 'plan', index: 0 }, before: 'Rest.', source: r1, content: [t('Rest.')] }];
    expect(applyChanges(editor, same)).toEqual({ applied: true, undo: [] });
    expect(updates).toBe(0);
    expect(editor.can().undo()).toBe(false);
    const { undo } = applyChanges(editor, [...same, { ...course, content: [t('Fell.')] }]);
    expect(undo).toEqual([expect.objectContaining({ field: course.field, before: 'Fell.' })]);
    editor.commands.undo();
    expect(editor.can().undo()).toBe(false);
  });

  it('refuses its undo after a later edit in the place, and touches nothing', () => {
    open();
    const { undo } = applyChanges(editor, [{ ...line, content: [t('Short.')] }]);
    editor.commands.setTextSelection(caretAfter('Short'));
    editor.commands.insertContent('er');
    const edited = json();
    expect(applyChanges(editor, undo)).toEqual({ applied: false, failed: [{ index: 0, reason: 'changed' }] });
    expect(json()).toEqual(edited);
  });

  it('addresses lines by index and before in a document loaded without block ids', () => {
    const bare = doc(...note().content.map(block => ({ ...block, attrs: { ...block.attrs, blockId: null } })));
    open(bare);
    expect(json().content.map(block => block.attrs.blockId)).toEqual(Array(6).fill(null));
    expect(applyChanges(editor, [{ block: { id: null, index: 0 }, before: '', content: [] }]).failed[0].reason).toBe('not_a_place');
    expect(applyChanges(editor, [{ block: { id: null, index: 1 }, before: 'Other.', content: [] }]).failed[0].reason).toBe('changed');
    expect(applyChanges(editor, [{ block: { id: null, index: 1 }, before: line.before, content: [t('Short.')] }]).applied).toBe(true);
    expect(editor.state.doc.child(1).textContent).toBe('Short.');
  });

  it('leaves no source ids in the copied note', () => {
    open();
    applyChanges(editor, [{ ...line, content: [marked(t('Coughs.'), c1)] }]);
    expect(toDocumentHtml(json())).not.toContain('n-c7');
    expect(toDocumentText(json())).toContain('Coughs.');
  });
});

describe('fields that are chosen, not typed', () => {
  const doctor = { id: null, kind: 'doctor' };
  const chosen = () => doc(p('b1',
    field('code', { kind: 'select', options: ['Full code', 'DNR'], source: r1 }, t('Full code')),
    field('aids', { kind: 'multiselect', options: ['Cane', 'Walker'] }, t('Walker, Cane')),
    field('seen', { kind: 'checkbox' }, t(UNCHECKED)),
    field('on', { kind: 'date' }, t(BLANK)),
  ));
  const line = `Full codeWalker, Cane${UNCHECKED}${BLANK}`;
  const change = (key, before, value, source) => ({ field: { key, index: 0 }, count: 1, in: 'b1', block_before: line, before, content: value ? [t(value)] : [], source });

  it('are all set in one step, which Undo and undoChanges take back exactly', () => {
    open(chosen());
    const before = json();
    const { applied, undo } = applyChanges(editor, [
      change('code', 'Full code', 'DNR', doctor), change('aids', 'Walker, Cane', 'Cane, Crutch', c1),
      change('seen', UNCHECKED, CHECKED, doctor), change('on', BLANK, '02/29/2024', doctor),
    ]);
    expect(applied).toBe(true);
    expect(toDocumentText(json())).toBe(`DNRCane, Crutch${CHECKED}02/29/2024`);
    expect(['code', 'aids', 'seen', 'on'].map(key => fieldNode(key).node.attrs.source)).toEqual([doctor, c1, doctor, doctor]);
    editor.commands.undo();
    expect(json()).toEqual(before);
    editor.commands.redo();
    expect(undoChanges(editor, JSON.parse(JSON.stringify(undo))).applied).toBe(true);
    expect(json()).toEqual(before);
  });

  it.each([
    ['a dropdown with choices out of order', 'aids', 'Walker, Cane', [t('Walker, Cane')]],
    ['a dropdown with a line break', 'code', 'Full code', [t('DNR'), br()]],
    ['a dropdown with a source inside', 'code', 'Full code', [marked(t('DNR'), c1)]],
    ['a dropdown in bold', 'code', 'Full code', [b('DNR')]],
    ['a checkbox in bold', 'seen', UNCHECKED, [b(CHECKED)]],
    ['a checkbox with a word', 'seen', UNCHECKED, [t('Yes')]],
    ['a date that is none', 'on', BLANK, [t('02/30/2024')]],
    ['a date written otherwise', 'on', BLANK, [t('2024-02-01')]],
  ])('refuse %s', (_name, key, before, content) => {
    open(chosen());
    expect(applyChanges(editor, [{ ...change(key, before), content }])).toEqual({ applied: false, failed: [{ index: 0, reason: 'invalid' }] });
  });

  it('need the number of fields with their key, and are refused once it differs', () => {
    const box = id => p(id, field('box', { kind: 'checkbox' }, t(UNCHECKED)));
    const second = { field: { key: 'box', index: 1 }, in: 'y', block_before: UNCHECKED, before: UNCHECKED, content: [t(CHECKED)] };
    open(doc(box('x'), box('y'), box('z')));
    expect(applyChanges(editor, [second]).failed).toEqual([{ index: 0, reason: 'invalid' }]);
    editor.commands.deleteRange({ from: 0, to: editor.state.doc.child(0).nodeSize });
    expect(applyChanges(editor, [{ ...second, count: 3 }]).failed).toEqual([{ index: 0, reason: 'changed' }]);
    const { undo } = applyChanges(editor, [{ ...second, in: 'z', count: 2 }]);
    expect(undo).toEqual([expect.objectContaining({ count: 2, in: 'z' })]);
    expect(undoChanges(editor, undo).applied).toBe(true);
  });

  describe('with the same key and value in two sections', () => {
    const section = (id, node) => [{ type: 'heading', attrs: { level: 2, blockId: id }, content: [t(id)] }, p(`${id}1`, node)];
    const twice = (kind, value) => doc(...['a', 'b'].flatMap(id => section(id, field('x', { kind, options: ['Clear'] }, t(value)))));
    const moveUp = () => editor.chain().setTextSelection(editor.state.doc.child(0).nodeSize + editor.state.doc.child(1).nodeSize + 1).moveSection(-1).run();

    it.each([
      ['select', 'Clear', BLANK], ['checkbox', UNCHECKED, CHECKED], ['date', '01/02/2024', '01/03/2024'], ['text', 'Same', 'New'],
    ])('a %s change is refused once its section was moved by hand, and else undone exactly', (kind, value, next) => {
      open(twice(kind, value));
      const before = json();
      const change = { field: { key: 'x', index: 1 }, count: 2, in: 'b1', block_before: value, before: value, content: [t(next)] };
      const { undo } = applyChanges(editor, [change]);
      expect(undo).toEqual([expect.objectContaining({ in: 'b1' })]);
      expect(json().content[3].content[0].content).toEqual([t(next)]);
      expect(undoChanges(editor, undo).applied).toBe(true);
      expect(json()).toEqual(before);

      expect(moveUp()).toBe(true);
      const moved = json();
      expect(moved.content.map(block => block.attrs.blockId)).toEqual(['b', 'b1', 'a', 'a1']);
      expect(applyChanges(editor, [change])).toEqual({ applied: false, failed: [{ index: 0, reason: 'changed' }] });
      expect(json()).toEqual(moved);
    });

    it('an undo is refused as well once the section was moved', () => {
      open(twice('checkbox', UNCHECKED));
      const change = index => ({ field: { key: 'x', index }, count: 2, in: ['a1', 'b1'][index], block_before: UNCHECKED, before: UNCHECKED, content: [t(CHECKED)] });
      const { undo } = applyChanges(editor, [change(0), change(1)]);
      moveUp();
      expect(undoChanges(editor, undo).failed).toEqual([{ index: 0, reason: 'changed' }, { index: 1, reason: 'changed' }]);
    });

    it('a chosen field needs the id of its block, and a note with ids', () => {
      open(twice('checkbox', UNCHECKED));
      const change = { field: { key: 'x', index: 1 }, count: 2, block_before: UNCHECKED, before: UNCHECKED, content: [t(CHECKED)] };
      expect(applyChanges(editor, [change]).failed).toEqual([{ index: 0, reason: 'invalid' }]);
      open(doc(p(null, field('x', { kind: 'checkbox' }, t(UNCHECKED)))));
      expect(applyChanges(editor, [{ ...change, field: { key: 'x', index: 0 }, count: 1, in: 'b1' }]).failed).toEqual([{ index: 0, reason: 'no_ids' }]);
    });
  });

  describe('with the same key and value in one block', () => {
    const row = name => ({ type: 'tableRow', content: [cell(t(name)), cell(field('done', { kind: 'checkbox' }, t(UNCHECKED)))] });
    const rows = [row('Bed'), row('Gait'), row('Stairs')];
    const table = (...content) => doc({ type: 'table', attrs: { blockId: 'T' }, content });
    const aid = field('aid', { kind: 'select', options: ['Cane', 'Walker'] }, t('Cane'));

    it.each([
      ['a checkbox once the rows of its table changed places', table(...rows), table(rows[1], rows[2], rows[0]),
        { field: { key: 'done', index: 1 }, before: UNCHECKED, count: 3, in: 'T', content: [t(CHECKED)] }],
      ['a dropdown once the two in its line changed places', doc(p('1', t('Left: '), aid, t(' Right: '), aid)), doc(p('1', t(' Right: '), aid, t('Left: '), aid)),
        { field: { key: 'aid', index: 1 }, before: 'Cane', count: 2, in: '1', content: [t('Walker')] }],
    ])('refuse %s, and without the text of that block', (_name, was, now, change) => {
      open(was);
      expect(applyChanges(editor, [change]).failed).toEqual([{ index: 0, reason: 'invalid' }]);
      const full = { ...change, block_before: blocksText(was.content) };
      const { undo } = applyChanges(editor, [full]);
      expect(undo).toEqual([expect.objectContaining({ block_before: blocksText(json().content) })]);
      expect(undoChanges(editor, undo).applied).toBe(true);
      expect(json()).toEqual(open(was).getJSON());

      open(now);
      const before = json();
      expect(applyChanges(editor, [full])).toEqual({ applied: false, failed: [{ index: 0, reason: 'changed' }] });
      expect(json()).toEqual(before);
    });
  });

  it('are counted for a text field only when the change says how many there were', () => {
    open(doc(p('1', field('x', {}, t('Same'))), p('2', field('x', {}, t('Same')))));
    const change = { field: { key: 'x', index: 1 }, before: 'Same', content: [t('New')] };
    expect(applyChanges(editor, [{ ...change, count: 3 }]).failed).toEqual([{ index: 0, reason: 'changed' }]);
    expect(applyChanges(editor, [{ ...change, count: null }]).applied).toBe(true);
  });

  it.each(['', BLANK])('can be made blank with "%s"', value => {
    open(chosen());
    expect(applyChanges(editor, [change('code', 'Full code', value), change('seen', UNCHECKED, value), change('on', BLANK, value)]).applied).toBe(true);
    expect(fieldNode('code').node.textContent).toBe(value);
  });
});

describe('lines in tables and lists', () => {
  const list = (...lines) => ({ type: 'bulletList', attrs: { blockId: 'b2' }, content: lines.map(content => ({ type: 'listItem', content })) });
  const nested = () => doc(
    { type: 'table', attrs: { blockId: 'b1' }, content: [
      { type: 'tableRow', content: [cell(t('Bed')), cell(t('Needs help'))] },
      { type: 'tableRow', content: [cell(t('Gait')), cell(field('gait', {}, t('Slow')))] },
    ] },
    list([p(null, t('One'))], [p(null, t('Two')), { type: 'bulletList', content: [{ type: 'listItem', content: [p(null, t('Two a'))] }] }]),
  );
  const inTable = { block: { id: 'b1', index: 0, path: [0, 1, 0] }, before: 'Needs help', block_before: 'Bed\u001fNeeds help\u001fGait\u001fSlow' };
  const inList = { block: { id: 'b2', index: 1, path: [1, 1, 0, 0] }, before: 'Two a', block_before: 'One\u001fTwo\u001fTwo a' };

  it('are changed by path in one step, taken back exactly', () => {
    open(nested());
    const before = json();
    const { undo } = applyChanges(editor, [{ ...inTable, content: [marked(t('Walks alone'), c1)] }, { ...inList, content: [t('Two b')] }]);
    expect(toDocumentText(json())).toBe('Bed | Walks alone\nGait | Slow\n- One\n- Two\n  - Two b');
    const after = json();
    editor.commands.undo();
    expect(json()).toEqual(before);
    editor.commands.redo();
    expect(json()).toEqual(after);
    expect(undoChanges(editor, undo).applied).toBe(true);
    expect(json()).toEqual(before);
  });

  it.each([
    ['a row that is not there', { ...inTable.block, path: [5, 0, 0] }, 'missing'],
    ['a cell itself', { ...inTable.block, path: [0, 1] }, 'not_a_place'],
    ['a line holding a field', { ...inTable.block, path: [1, 1, 0] }, 'not_a_place'],
    ['a path that is none', { ...inTable.block, path: ['0'] }, 'invalid'],
    ['a line that reads otherwise', { ...inTable.block, path: [0, 0, 0] }, 'changed'],
  ])('refuse %s', (_name, block, reason) => {
    open(nested());
    expect(applyChanges(editor, [{ ...inTable, block, content: [] }]).failed).toEqual([{ index: 0, reason }]);
  });

  it('have the address that placesAt gives', () => {
    open(nested());
    editor.commands.setTextSelection(caretAfter('Needs'));
    expect(placesAt(editor)).toEqual([]);
    expect(placesAt(editor, { all: true })).toEqual([{ block: inTable.block }]);
    editor.commands.setTextSelection(caretAfter('Two a'));
    expect(placesAt(editor, { all: true })).toEqual([{ block: inList.block }]);
  });

  it.each([
    ['list, a line break became an item', doc(list([p(null, t('PT daily'), br(), t('continue'))], [p(null, t('continue'))])),
      doc(list([p(null, t('PT daily'))], [p(null, t('continue'))], [p(null, t('continue'))])), { block: { id: 'b2', index: 0, path: [1, 0] }, before: 'continue' }],
    ['table, a line break became a cell', doc({ type: 'table', attrs: { blockId: 'b1' }, content: [{ type: 'tableRow', content: [cell(t('Gait'), br(), t('ok')), cell(t('ok'))] }] }),
      doc({ type: 'table', attrs: { blockId: 'b1' }, content: [{ type: 'tableRow', content: [cell(t('Gait')), cell(t('ok')), cell(t('ok'))] }] }), { block: { id: 'b1', index: 0, path: [0, 1, 0] }, before: 'ok' }],
  ])('refuse the change when, in the %s', (_name, was, now, place) => {
    open(now);
    expect(applyChanges(editor, [{ ...place, block_before: blocksText(was.content), content: [t('stop')] }]).failed).toEqual([{ index: 0, reason: 'changed' }]);
    expect(applyChanges(editor, [{ ...place, block_before: blocksText(now.content), content: [t('stop')] }]).applied).toBe(true);
  });

  describe('when a row was added or removed above', () => {
    const row = (...cells) => ({ type: 'tableRow', content: cells.map(text => cell(...(text ? [t(text)] : []))) });
    const table = (...rows) => doc({ type: 'table', attrs: { blockId: 'b1' }, content: rows });
    const rows = [row('Bed', 'Needs help'), row('Gait', 'Needs help'), row('Stairs', ''), row('Bath', '')];
    const all = ['Bed', 'Needs help', 'Gait', 'Needs help', 'Stairs', '', 'Bath', ''].join('\u001f');
    const at = (path, before) => ({ block: { id: 'b1', index: 0, path }, before, block_before: all, content: [t('Alone')] });

    it.each([
      ['with the same text', [row('Toilet', 'Needs help'), ...rows], at([1, 1, 0], 'Needs help')],
      ['with a blank cell', [row('Toilet', ''), ...rows], at([3, 1, 0], '')],
      ['and the next one is blank too', rows.slice(1), at([2, 1, 0], '')],
    ])('refuse the change: one %s', (_name, now, change) => {
      open(table(...now));
      const before = json();
      expect(applyChanges(editor, [change])).toEqual({ applied: false, failed: [{ index: 0, reason: 'changed' }] });
      expect(json()).toEqual(before);
    });

    it('refuse a change without the text of the whole table', () => {
      open(table(...rows));
      const { block_before: _none, ...change } = at([1, 1, 0], 'Needs help');
      expect(applyChanges(editor, [change]).failed).toEqual([{ index: 0, reason: 'invalid' }]);
    });

    it('refuse the undo as well', () => {
      open(table(...rows));
      const { undo } = applyChanges(editor, [at([0, 1, 0], 'Needs help'), at([1, 1, 0], 'Needs help')]);
      expect(undo.map(change => change.block_before)).toEqual(Array(2).fill(all.replaceAll('Needs help', 'Alone')));
      editor.commands.insertContentAt(1, row('Toilet', 'Alone'));
      expect(undoChanges(editor, undo).failed).toEqual([{ index: 0, reason: 'changed' }, { index: 1, reason: 'changed' }]);
      editor.commands.undo();
      expect(undoChanges(editor, undo).applied).toBe(true);
      expect(json()).toEqual(open(table(...rows)).getJSON());
    });
  });
});

describe('checkChanges', () => {
  it('answers for what is no list, a note that can\'t be edited and a template as applyChanges does', () => {
    open(note());
    expect(checkChanges(editor, [])).toEqual({ applied: true });
    expect(checkChanges(editor, {}, 'x')).toEqual(applyChanges(editor, {}, 'x'));
    const change = { block: { id: 'b2', index: 1 }, before: 'Seen for a cough. Better today.', content: [] };
    editor.setEditable(false);
    expect(checkChanges(editor, [change], [{}])).toEqual(applyChanges(editor, [change], [{}]));
    editor.setEditable(true);
    expect(checkChanges(editor, [change], null)).toEqual({ applied: true });
  });

  it('and checkUndo answer for a locked note as if it could be edited, for a template never', () => {
    open(note());
    const change = { block: { id: 'b2', index: 1 }, before: 'Seen for a cough. Better today.', content: [] };
    const { undo } = applyChanges(editor, [change]);
    const refused = reason => ({ applied: false, failed: [{ index: 0, reason }] });
    editor.setEditable(false);
    expect(checkUndo(editor, undo)).toEqual(refused('not_editable'));
    expect(checkUndo(editor, undo, [], { locked: true })).toEqual({ applied: true });
    expect(checkChanges(editor, undo, [], { locked: true })).toEqual({ applied: true });
    expect(checkChanges(editor, [change], [], { locked: true })).toEqual(refused('changed'));
    expect(undoChanges(editor, undo)).toEqual(refused('not_editable'));
    expect(editor.isEditable).toBe(false);
    editor.destroy();
    editor = createDocumentEditor({ content: note(), mode: 'template' });
    expect(checkChanges(editor, [change], [], { locked: true })).toEqual(refused('not_editable'));
    expect(checkUndo(editor, undo, [], { locked: true })).toEqual(refused('not_editable'));
  });
});

describe('undoChanges', () => {
  it('puts back what applyChanges would refuse: text as it was stored', () => {
    open(doc(p('b1', field('seen', { kind: 'checkbox' }, t('yes')), field('x', {}, t('One\rTwo')))));
    const before = json();
    const { undo } = applyChanges(editor, [
      { field: { key: 'seen', index: 0 }, count: 1, in: 'b1', block_before: 'yesOne\nTwo', before: 'yes', content: [t(CHECKED)] },
      { field: { key: 'x', index: 0 }, before: 'One\nTwo', content: [t('Three')] },
    ]);
    expect(applyChanges(editor, undo).applied).toBe(false);
    expect(undoChanges(editor, undo).applied).toBe(true);
    expect(json()).toEqual(before);
  });
});

describe('the doctor\'s value', () => {
  const doctor = { id: null, kind: 'doctor' };
  it('is named "Your value" in the note and nowhere in the copy, until it is edited by hand', () => {
    open();
    applyChanges(editor, [{ ...course, content: [marked(t('BP 130/80.'), doctor), t(' Rest.')] }]);
    const shown = editor.view.dom.querySelector('.emeds-your-value');
    expect([shown.textContent, shown.title]).toEqual(['BP 130/80.', 'Your value']);
    editor.commands.selectAll();
    const { dom, text } = editor.view.serializeForClipboard(editor.state.selection.content());
    expect(dom.innerHTML + text + toDocumentHtml(json())).not.toMatch(/your.value/i);
    editor.commands.setTextSelection(caretAfter('BP 13'));
    editor.commands.insertContent('5');
    expect(editor.view.dom.querySelector('.emeds-your-value')).toBeNull();
  });

  it('stays the doctor\'s when it is cut and pasted', () => {
    open();
    applyChanges(editor, [{ ...line, content: [marked(t('BP 130/80.'), doctor)] }]);
    const from = caretAfter('BP 130/80.') - 10;
    editor.commands.setTextSelection({ from, to: from + 10 });
    const { dom } = editor.view.serializeForClipboard(editor.state.selection.content());
    editor.view.pasteHTML(dom.innerHTML, new Event('paste'));
    expect(json().content[1].content).toEqual([marked(t('BP 130/80.'), doctor)]);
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

  it('with `all` also lists dropdowns and lines in tables, still no headings', () => {
    open();
    editor.commands.selectAll();
    expect(placesAt(editor, { all: true })).toEqual([
      { field: { key: 'course', index: 0 } },
      { block: { id: 'b2', index: 1 } },
      { field: { key: 'lungs', index: 0 } },
      { field: { key: 'plan', index: 0 } },
      { block: { id: 'b5', index: 4, path: [0, 0, 0] } },
      { field: { key: 'mood', index: 0 } },
      { field: { key: 'course', index: 1 } },
    ]);
  });

  it('skips blank lines but not blank fields, and is nothing in a template', () => {
    const page = doc(p('b1', t('Top')), p('b2'), p('b3', t('  ')), p('b4', t('Seen: '), field('seen')), p('b5', t('End')));
    open(page);
    editor.commands.selectAll();
    expect(placesAt(editor)).toEqual([
      { block: { id: 'b1', index: 0 } }, { field: { key: 'seen', index: 0 } }, { block: { id: 'b5', index: 4 } },
    ]);
    editor.destroy();
    editor = createDocumentEditor({ content: page, mode: 'template' });
    editor.commands.selectAll();
    expect(placesAt(editor)).toEqual([]);
  });

  it('does not take a line the range only ends at', () => {
    open();
    const { node, pos } = fieldNode('course');
    expect(at(caretAfter('Fell'), pos + node.nodeSize + 2)).toEqual([{ field: { key: 'course', index: 0 } }]);
  });
});
