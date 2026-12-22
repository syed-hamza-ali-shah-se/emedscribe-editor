// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import {
  BLANK, CHECKED, UNCHECKED, applyChanges, blocksText, checkChanges, checkUndo, createDocumentEditor, previewChanges, sectionsOf, toDocumentHtml, toDocumentText, undoChanges,
} from '../src/document/index.js';
import { b, br, doc, guarded, p, t } from './helpers.js';

const file = { id: 'n-1', kind: 'file' };
const field = (key, attrs = {}, ...content) => ({
  type: 'variable', attrs: { key, kind: 'text', options: [], default: BLANK, ...attrs }, content,
});
const marked = (node, source) => ({ ...node, marks: [{ type: 'source', attrs: source }] });
const h = (id, text, level = 2) => ({ type: 'heading', attrs: { level, blockId: id, textAlign: 'center' }, content: text ? [t(text)] : [] });
const cell = (...inline) => ({ type: 'tableCell', content: [{ type: 'paragraph', content: inline }] });

const note = () => doc(
  h('title', 'Visit note', 1),
  h('a', 'Allergies'), p('a1', field('allergies', { source: file }, t('None.'))), p('a2'),
  h('m', 'Medications'), p('m1', t('Drug: '), field('drug', {}, marked(t('One'), file), br(), b('Two'))),
  h('f', 'Function'), p('f1', t('Walks.')),
  h('g', 'Gait', 3),
  { type: 'table', attrs: { blockId: 'g1' }, content: [
    { type: 'tableRow', content: [cell(t('Aid')), cell(field('aid', { kind: 'select', options: ['Cane', 'Walker'], source: file, followup: 'ask', previous: 'Cane' }, t('Walker')))] },
    { type: 'tableRow', content: [cell(t('Alone')), cell(field('alone', { kind: 'checkbox' }, t(UNCHECKED)))] },
  ] },
  h('p', 'Plan'), p('p1', t('Again: '), field('drug', {}, t('Three'))), { type: 'horizontalRule', attrs: { blockId: 'p2' } },
);

let editor = null;
afterEach(() => { editor?.destroy(); editor = null; });
const open = (content = note(), options = {}) => { editor = createDocumentEditor({ content, ...options }); return editor; };
const json = () => editor.getJSON();
const ids = () => json().content.map(block => block.attrs.blockId);
const at = id => ({ id, index: ids().indexOf(id) });
const textIn = block => {
  const found = [];
  const inline = node => (node.type === 'hardBreak' ? '\n' : node.text ?? (node.content || []).map(inline).join(''));
  const visit = node => (['paragraph', 'heading'].includes(node.type) ? found.push(inline(node)) : (node.content || []).forEach(visit));
  visit(block);
  return found.join('\u001f');
};
const before = names => names.map(id => textIn(json().content.find(block => block.attrs.blockId === id))).join('\u001f');
const move = (names, after) => ({ do: 'move', blocks: names.map(at), after: after && at(after), content: null, before: before(names) });
const remove = names => ({ do: 'remove', blocks: names.map(at), after: null, content: null, before: before(names) });
const insert = (after, ...content) => ({ do: 'insert', blocks: [], after: after && at(after), content, before: '' });
const rename = (id, text) => ({ do: 'heading', blocks: [at(id)], after: null, content: [{ type: 'heading', content: [t(text)] }], before: before([id]) });
const apply = (changes, steps) => applyChanges(editor, changes, guarded(ids(), steps));
const stored = value => JSON.parse(JSON.stringify(value));

/** One history step, taken back exactly by Undo, by undoChanges, and brought again by applying what that returns. */
function expectExact(changes, steps) {
  const [was, start] = [json(), JSON.stringify(json())];
  const result = apply(changes, steps);
  expect(result).toMatchObject({ applied: true });
  const [now, end] = [json(), JSON.stringify(json())];
  toDocumentHtml(now);
  toDocumentText(now);
  editor.state.doc.check();
  if (start !== end) {
    editor.commands.undo();
    expect(JSON.stringify(json())).toBe(start);
    editor.commands.redo();
    expect(JSON.stringify(json())).toBe(end);
  }
  const back = undoChanges(editor, stored(result.undo), stored(result.undoSteps));
  expect(back).toMatchObject({ applied: true });
  expect(JSON.stringify(json())).toBe(start);
  expect(applyChanges(editor, stored(back.undo), stored(back.undoSteps ?? []))).toMatchObject({ applied: true });
  expect(JSON.stringify(json())).toBe(end);
  return { was, now, ...result };
}

describe('layout steps', () => {
  it.each([
    ['down', ['a', 'a1', 'a2'], 'm1', 'title m m1 a a1 a2 f f1 g g1 p p1 p2'],
    ['up', ['f', 'f1', 'g', 'g1'], 'title', 'title f f1 g g1 a a1 a2 m m1 p p1 p2'],
    ['to the start', ['p', 'p1', 'p2'], null, 'p p1 p2 title a a1 a2 m m1 f f1 g g1'],
    ['to the end', ['a', 'a1', 'a2'], 'p2', 'title m m1 f f1 g g1 p p1 p2 a a1 a2'],
    ['to where they are', ['m', 'm1'], 'a2', 'title a a1 a2 m m1 f f1 g g1 p p1 p2'],
  ])('move blocks %s', (_name, names, after, order) => {
    open();
    const { was, now } = expectExact([], [move(names, after)]);
    expect(ids().join(' ')).toBe(order);
    const sorted = document => document.content.map(block => JSON.stringify(block)).sort();
    expect(sorted(now)).toEqual(sorted(was));
  });

  it('move every section to every place', () => {
    open();
    const sections = sectionsOf(json()).map(({ index, end }) => ids().slice(index, end));
    sections.forEach(names => [null, ...ids()].filter(after => !names.includes(after) && after !== 'a1').forEach(after => {
      editor.destroy();
      open();
      expectExact([], [move(names, after)]);
    }));
  });

  it('remove a section holding a table, a dropdown and a checkbox', () => {
    open();
    expectExact([], [remove(['f', 'f1', 'g', 'g1'])]);
    expect(ids()).toEqual(['title', 'a', 'a1', 'a2', 'm', 'm1', 'p', 'p1', 'p2']);
  });

  it('insert headings and lines, which keep the ids they come with or get one', () => {
    open();
    const { undoSteps } = expectExact([], [insert('g1', h('new', 'Speech', 3), { type: 'paragraph', content: [marked(t('Slow speech.'), file)] })]);
    expect(ids().slice(10, 12)).toEqual(['new', expect.stringMatching(/^[0-9a-f-]{36}$/)]);
    expect(undoSteps).toEqual([{ do: 'remove', blocks: [{ id: 'new', index: 10 }, { id: ids()[11], index: 11 }], after: null, content: null, before: 'Speech\u001fSlow speech.', next: 'p' }]);
    expect(json().content[11].content).toEqual([marked(t('Slow speech.'), file)]);
  });

  it('replace only the text of a heading', () => {
    open();
    expectExact([], [rename('p', 'Assessment and Plan')]);
    expect(json().content[10]).toEqual({ ...h('p', 'Assessment and Plan') });
  });

  it('run after the changes, in order, on what the steps before them made', () => {
    open();
    const line = { block: at('f1'), before: 'Walks.', content: [t('Runs.')] };
    const drug = { field: { key: 'drug', index: 1 }, before: 'Three', content: [t('Four')] };
    const { was } = expectExact([line, drug, { field: { key: 'alone', index: 0 }, count: 1, in: 'g1', block_before: before(['g1']), before: UNCHECKED, content: [t(CHECKED)] }], [
      move(['p', 'p1', 'p2'], 'title'),
      rename('f', 'Mobility'),
      remove(['f', 'f1', 'g', 'g1']),
      { ...insert('m1', h('s', 'Speech')) },
      { ...insert(null, p('s1', t('Clear.'))), after: { id: 's', index: 0 } },
      { do: 'move', blocks: [{ id: 's', index: 0 }, { id: 's1', index: 0 }], after: null, content: null, before: 'Speech\u001fClear.' },
    ]);
    expect(ids()).toEqual(['s', 's1', 'title', 'p', 'p1', 'p2', 'a', 'a1', 'a2', 'm', 'm1']);
    expect(toDocumentText(json())).toContain('Again: Four');
    expect(was.content).toHaveLength(13);
  });

  it.each([
    ['blocks that read otherwise', () => ({ ...remove(['f1']), before: 'Sits.' }), 'changed'],
    ['blocks with one between them', () => remove(['a', 'a2']), 'changed'],
    ['a block that is gone', () => ({ ...remove(['a']), blocks: [{ id: 'x', index: 1 }] }), 'missing'],
    ['a place that is gone', () => ({ ...move(['a']), after: { id: 'x', index: 1 } }), 'missing'],
    ['a move into itself', () => move(['a', 'a1'], 'a'), 'invalid'],
    ['a move to nowhere said', () => ({ ...move(['a']), after: undefined }), 'invalid'],
    ['no blocks', () => remove([]), 'invalid'],
    ['an unknown step', () => ({ do: 'sort' }), 'invalid'],
    ['a table inserted', () => insert('a', note().content[9]), 'invalid'],
    ['a line with a field inserted', () => insert('a', p('n', field('x'))), 'invalid'],
    ['a line break in text inserted', () => insert('a', p('n', t('a\nb'))), 'invalid'],
    ['nothing inserted', () => insert('a'), 'invalid'],
    ['a block that is there already', () => insert('a', p('f1', t('x'))), 'changed'],
    ['a new title for a line', () => rename('f1', 'x'), 'not_a_place'],
    ['a new title that is no heading', () => ({ ...rename('f', 'x'), content: [p('f', t('x'))] }), 'invalid'],
  ])('refuse %s, and nothing of the call is applied', (_name, step, reason) => {
    open();
    const was = json();
    const line = { block: at('f1'), before: 'Walks.', content: [t('Runs.')] };
    expect(apply([line], [move(['a', 'a1', 'a2'], 'm1'), step()])).toEqual({ applied: false, failed: [{ step: 1, reason }] });
    expect(json()).toEqual(was);
    expect(editor.can().undo()).toBe(false);
  });

  it('never remove the whole note', () => {
    open();
    expect(apply([], [remove(ids())])).toEqual({ applied: false, failed: [{ step: 0, reason: 'invalid' }] });
  });

  it('say which change and which step fail, and refuse all in a note that can\'t be edited', () => {
    open();
    const stale = { block: at('f1'), before: 'Sits.', content: [] };
    expect(apply([stale], [{ ...remove(['a']), before: '' }]).failed).toEqual([{ index: 0, reason: 'changed' }, { step: 0, reason: 'changed' }]);
    editor.setEditable(false);
    expect(apply([stale], [remove(['a'])]).failed).toEqual([{ index: 0, reason: 'not_editable' }, { step: 0, reason: 'not_editable' }]);
  });

  it('are taken back after an edit elsewhere, and not after one in what they made', () => {
    open();
    const { undo, undoSteps } = apply([], [move(['a', 'a1', 'a2'], 'g1'), insert('g1', p('n', t('New.')))]);
    editor.commands.insertContentAt(editor.state.doc.content.size - 1, { type: 'paragraph', content: [t('Typed.')] });
    expect(undoChanges(editor, undo, undoSteps).applied).toBe(true);
    expect(ids().slice(0, 12)).toEqual(note().content.map(block => block.attrs.blockId).slice(0, 12));
    expect(toDocumentText(json())).toContain('Typed.');

    editor.destroy();
    open();
    const added = apply([], [insert(null, p('n', t('New.')))]);
    editor.commands.insertContentAt(1, 'x');
    expect(undoChanges(editor, added.undo, added.undoSteps)).toEqual({ applied: false, failed: [{ step: 0, reason: 'changed' }] });
  });

  it('are refused in a note whose blocks don\'t each have an id, and without the id of a block', () => {
    const step = { do: 'move', blocks: [{ id: null, index: 2 }], after: null, content: null, before: 'Three', next: null, after_next: null };
    [[null, null, null], ['x', 'x', 'y']].forEach(([one, two, three]) => {
      open(doc(p(one, t('One')), p(two, t('Two')), p(three, t('Three'))));
      expect(applyChanges(editor, [], [step, step])).toEqual({ applied: false, failed: [{ step: 0, reason: 'no_ids' }] });
      editor.destroy();
    });
    open();
    expect(applyChanges(editor, [], [step]).failed).toEqual([{ step: 0, reason: 'no_ids' }]);
    expect(apply([], [{ ...insert('a', p('n', t('x'))), after: { id: null, index: 1 } }]).failed).toEqual([{ step: 0, reason: 'no_ids' }]);
  });

  it('are refused when they are no list', () => {
    open();
    expect(applyChanges(editor, [], 'x')).toEqual({ applied: false, failed: [{ step: 0, reason: 'invalid' }] });
    expect(applyChanges(editor, {}, {})).toEqual({ applied: false, failed: [{ index: 0, reason: 'invalid' }, { step: 0, reason: 'invalid' }] });
    expect(applyChanges(editor, [], null)).toEqual({ applied: true, undo: [] });
  });

  describe('beside a blank line', () => {
    const allergies = ['a', 'a1'];
    const typeInBlank = () => {
      let start = 0;
      editor.state.doc.forEach((block, pos) => { if (block.attrs.blockId === 'a2') start = pos + 1; });
      editor.commands.insertContentAt(start, 'Latex too.');
    };

    it.each([
      ['a move that leaves it behind', () => move(allergies, 'f1')],
      ['a removal that leaves it behind', () => remove(allergies)],
      ['a move to above it', () => move(['f', 'f1'], 'a1')],
      ['new blocks above it', () => insert('a1', p('n', t('New.')))],
    ])('refuse %s', (_name, step) => {
      open();
      const was = json();
      expect(apply([], [step()])).toEqual({ applied: false, failed: [{ step: 0, reason: 'invalid' }] });
      expect(json()).toEqual(was);
    });

    it.each([
      ['a move that takes it along', () => move([...allergies, 'a2'], 'f1')],
      ['a removal that takes it along', () => remove([...allergies, 'a2'])],
      ['a move to after it', () => move(['f', 'f1'], 'a2')],
    ])('%s is exact, its undo names no blank line either, and it is refused or kept in place once typed in', (_name, step) => {
      open();
      const steps = guarded(ids(), [step()]);
      const { undoSteps } = expectExact([], [step()]);
      undoSteps.forEach(({ next, after_next: after }) => { expect(next).not.toBe('a2'); expect(after).not.toBe('a2'); });
      editor.destroy();
      open();
      typeInBlank();
      const result = applyChanges(editor, [], steps);
      if (steps[0].after?.id === 'a2') expect(ids().slice(0, 6)).toEqual(['title', 'a', 'a1', 'a2', 'f', 'f1']);
      else expect(result.failed).toEqual([{ step: 0, reason: 'changed' }]);
    });

    it('refuse a blank table or list as the block that follows, and take an empty heading or a rule', () => {
      const blank = {
        table: { type: 'table', attrs: { blockId: 'x' }, content: [{ type: 'tableRow', content: [cell(), cell(t(' '))] }] },
        list: { type: 'bulletList', attrs: { blockId: 'x' }, content: [{ type: 'listItem', content: [p(null)] }] },
        heading: h('x', ''),
        rule: { type: 'horizontalRule', attrs: { blockId: 'x' } },
      };
      const applied = Object.entries(blank).map(([name, block]) => {
        editor?.destroy();
        open(doc(p('1', t('One')), p('2', t('Two')), block, p('3', t('Three'))));
        return [name, apply([], [remove(['2'])]).applied];
      });
      expect(applied).toEqual([['table', false], ['list', false], ['heading', true], ['rule', true]]);
    });

    it('is the line as it was before the call, whether a change fills or empties it', () => {
      open();
      const empty = { block: at('f1'), before: 'Walks.', content: [] };
      expectExact([empty], [insert('f', p('n', t('New.')))]);
      editor.destroy();
      open();
      const fill = { block: at('a2'), before: '', content: [t('Latex.')] };
      expect(apply([fill], [insert('a1', p('n', t('New.')))]).failed).toEqual([{ step: 0, reason: 'invalid' }]);
    });
  });

  it('read a line break otherwise than the next line', () => {
    open(doc(p('1', t('One'), br(), t('Two')), p('2', t('Two')), p('3', t('Three'))));
    const step = remove(['1', '2']);
    expect(apply([], [{ ...step, before: 'One\nTwo\nTwo' }]).failed).toEqual([{ step: 0, reason: 'changed' }]);
    expect(apply([], [step]).applied).toBe(true);
  });

  it('take the text blocksText gives', () => {
    open();
    ids().forEach(id => expect(blocksText(json().content.filter(block => block.attrs.blockId === id))).toBe(before([id])));
    expect(blocksText(json().content)).toBe(before(ids()));
    expect(blocksText([p('1', t('A'), br(), field('x', {}, t('B'))), p('2'), { type: 'horizontalRule' }, p('3', t('C'))])).toBe('A\nB\u001f\u001f\u001fC');
  });

  describe('when the doctor typed a line meanwhile', () => {
    const addAfter = id => {
      let end = 0;
      editor.state.doc.forEach((block, pos) => { if (block.attrs.blockId === id) end = pos + block.nodeSize; });
      editor.commands.insertContentAt(end, { type: 'paragraph', content: [t('Typed.')] });
    };
    const medications = ['m', 'm1'];

    it.each([
      ['a move, at the end of what moves', () => move(medications, 'title'), 'm1'],
      ['a move, after the place it goes to', () => move(medications, 'f1'), 'f1'],
      ['a removal, at the end of what goes', () => remove(medications), 'm1'],
      ['new blocks, where they go', () => insert('m1', p('n', t('New.'))), 'm1'],
      ['a move of the last section, at the end of the note', () => move(['p', 'p1', 'p2'], 'title'), 'p2'],
    ])('refuse %s', (_name, step, after) => {
      open();
      const steps = guarded(ids(), [step()]);
      addAfter(after);
      const typed = json();
      expect(applyChanges(editor, [], steps)).toEqual({ applied: false, failed: [{ step: 0, reason: 'changed' }] });
      expect(json()).toEqual(typed);
    });

    it.each([
      ['a move, at the end of what moved', () => move(medications, 'g1'), 'm1'],
      ['a move, where it was', () => move(medications, 'g1'), 'a2'],
      ['a removal, where it was', () => remove(medications), 'a2'],
      ['new blocks, after them', () => insert('m1', p('n', t('New.'))), 'n'],
    ])('refuse the undo of %s', (_name, step, after) => {
      open();
      const { undo, undoSteps } = apply([], [step()]);
      addAfter(after);
      const typed = json();
      expect(undoChanges(editor, undo, undoSteps)).toEqual({ applied: false, failed: [{ step: 0, reason: 'changed' }] });
      expect(json()).toEqual(typed);
    });

    it('is noticed for a line made with Enter too', () => {
      open();
      const steps = guarded(ids(), [remove(['f', 'f1'])]);
      let end = 0;
      editor.state.doc.forEach((block, pos) => { if (block.attrs.blockId === 'f1') end = pos + block.nodeSize - 1; });
      editor.commands.setTextSelection(end);
      editor.commands.splitBlock();
      editor.commands.insertContent('Typed.');
      expect(applyChanges(editor, [], steps).failed).toEqual([{ step: 0, reason: 'changed' }]);
    });

    it('need the ids of the blocks that follow', () => {
      open();
      [move(medications, 'title'), remove(medications), insert('a', p('n', t('New.')))].forEach(step => {
        expect(applyChanges(editor, [], [step]).failed).toEqual([{ step: 0, reason: 'invalid' }]);
      });
    });
  });

  it('are exact for 150 random mixed proposals', () => {
    let seed = 7;
    const random = n => { seed = (seed * 48271) % 2147483647; return seed % n; };
    for (let round = 0; round < 150; round += 1) {
      open();
      const changes = [
        { field: { key: 'drug', index: random(2) }, content: [t(`Drug ${round}`)] },
        { block: at('f1'), before: 'Walks.', content: [] },
        { field: { key: 'aid', index: 0 }, count: 1, in: 'g1', block_before: before(['g1']), before: 'Walker', content: [t('Cane, Walker')] },
        { block: { ...at('g1'), path: [1, 0, 0] }, before: 'Alone', block_before: `Aid\u001fWalker\u001fAlone\u001f${UNCHECKED}`, content: [t('Solo')] },
      ].slice(random(4));
      changes.forEach(change => { if (change.field?.key === 'drug') change.before = change.field.index ? 'Three' : 'One\nTwo'; });

      // The order the blocks will be in, to make steps that fit each other.
      const texts = new Map(ids().map(id => [id, before([id])]));
      const order = ids();
      const steps = Array.from({ length: 1 + random(5) }, (_none, i) => {
        // A step takes in the blank line that follows, a2.
        let from = random(order.length - 1);
        if (order[from] === 'a2') from = from ? from - 1 : 1;
        const names = order.slice(from, from + 1 + random(3));
        if (order[from + names.length] === 'a2') names.push('a2');
        const address = id => ({ id, index: 0 });
        const said = names.map(id => texts.get(id)).join('\u001f');
        const kind = random(4);
        if (kind === 0 && order.length > names.length + 2) {
          order.splice(from, names.length);
          return { do: 'remove', blocks: names.map(address), after: null, content: null, before: said };
        }
        if (kind === 1) {
          const id = `n${i}`;
          if (order[from + 1] === 'a2') from += 1;
          order.splice(from + 1, 0, id);
          texts.set(id, 'New');
          return { do: 'insert', blocks: [], after: address(order[from]), content: [random(2) ? h(id, 'New', 3) : p(id, t('New'))], before: '' };
        }
        const title = order.find(id => ['a', 'm', 'f', 'p'].includes(id));
        if (kind === 2 && title) return { do: 'heading', blocks: [address(title)], after: null, content: [h(title, `Title ${i}`)], before: texts.get(title) };
        const moved = order.splice(from, names.length);
        let target = random(order.length + 1);
        if (order[target] === 'a2') target += 1;
        const after = target ? address(order[target - 1]) : null;
        order.splice(target, 0, ...moved);
        return { do: 'move', blocks: names.map(address), after, content: null, before: said };
      });
      const full = guarded(ids(), steps);
      if (round % 3 === 1) full[random(full.length)].before = 'Stale';
      if (round % 3 === 2 && changes.length) changes[0].before = 'Stale';
      previewChanges(editor, { values: changes, steps: full });
      const { state } = editor;
      const checked = checkChanges(editor, stored(changes), stored(full));
      expect(editor.state).toBe(state);
      const copy = createDocumentEditor({ content: json() });
      const { applied, failed, undo, undoSteps } = applyChanges(copy, changes, full);
      expect(checked).toEqual(applied ? { applied } : { applied, failed });
      if (applied) {
        if (round % 2) copy.commands.insertContentAt(random(copy.state.doc.content.size), 'x');
        const { state: after } = copy;
        const undoable = checkUndo(copy, stored(undo), stored(undoSteps));
        expect(copy.state).toBe(after);
        const undone = undoChanges(copy, undo, undoSteps);
        expect(undoable).toEqual(undone.applied ? { applied: true } : undone);
      }
      copy.destroy();
      if (!applied) {
        editor.destroy();
        continue;
      }
      expectExact(changes, steps);
      expect(ids()).toEqual(order);
      editor.destroy();
    }
  }, 60000);
});
