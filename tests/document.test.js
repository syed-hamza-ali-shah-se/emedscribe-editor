// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import {
  BLANK, CHECKED, countBlanks, createDocumentEditor, goToBlank, toDocumentHtml, toDocumentText,
} from '../src/document/index.js';
import { sectionMenu } from '../src/document/SectionControls.js';
import { fillDocument } from '../demo/fill.js';
import { b, br, doc, p, t } from './helpers.js';

const field = (key, attrs = {}) => ({ type: 'variable', attrs: { key, kind: 'text', options: [], default: BLANK, ...attrs } });
const record = { id: 'r1', kind: 'file' };
const cell = (type, text) => ({ type, content: [p(null, t(text))] });
const item = (...content) => ({ type: 'listItem', content: [p(null, ...content)] });

const fillOne = (node, answer) => {
  const filled = fillDocument(doc(p('b1', node)), { [node.attrs.key]: answer });
  return { ...filled, text: toDocumentText(filled.doc) };
};

describe('fillDocument', () => {
  it('leaves fields without an answer blank, never their first choice', () => {
    const { doc: note } = fillDocument(doc(p('b1', field('lungs', { kind: 'select', options: ['Clear', 'Wheezes'] }))), {});
    expect(toDocumentText(note)).toBe(BLANK);
    expect(countBlanks(note)).toEqual({ fields: 1, blanks: 1 });
  });

  it.each([
    ['select', ['Poor', 'Good'], 'Very good'],
    ['multiselect', ['PT', 'OT'], ['PT', 'Yoga']],
    ['multiselect', ['PT', 'OT'], []],
    ['checkbox', [], 'yes'],
    ['date', [], 'last week'],
  ])('rejects an answer a %s field cannot hold', (kind, options, value) => {
    const { text, rejected } = fillOne(field('x', { kind, options }), { value });
    expect(rejected).toEqual(['x']);
    expect(text).toBe(BLANK);
  });

  it('fills every kind of field', () => {
    expect(fillOne(field('x'), { value: 'one\ntwo' }).text).toBe('one\ntwo');
    expect(fillOne(field('x', { kind: 'select', options: ['A', 'B'] }), { value: 'B' }).text).toBe('B');
    expect(fillOne(field('x', { kind: 'multiselect', options: ['A', 'B', 'C'] }), { value: ['C', 'A'] }).text).toBe('A, C');
    expect(fillOne(field('x', { kind: 'checkbox' }), { value: true }).text).toBe(CHECKED);
    expect(fillOne(field('x', { kind: 'date' }), { value: '12/05/2026' }).text).toBe('12/05/2026');
  });

  it('does not change the template', () => {
    const template = doc(p('b1', field('x')));
    const before = structuredClone(template);
    fillDocument(template, { x: { value: 'new' } });
    expect(template).toEqual(before);
  });
});

describe('copying out', () => {
  const note = doc(
    { type: 'heading', attrs: { level: 2 }, content: [t('Function')] },
    { type: 'table', content: [
      { type: 'tableRow', content: [cell('tableHeader', 'Activity'), cell('tableHeader', 'Now')] },
      { type: 'tableRow', content: [cell('tableCell', 'Walking'), { type: 'tableCell', content: [p(null, t('<20 feet'), br(), t('walker'))] }] },
    ] },
    { type: 'orderedList', content: [item(t('first'), br(), t('more')), item(b('second'))] },
    { type: 'bulletList', content: [item(t('point'))] },
  );

  it('keeps tables and lists readable as plain text', () => {
    expect(toDocumentText(note)).toBe(
      'Function\nActivity | Now\nWalking | <20 feet; walker\n1. first\n   more\n2. second\n- point',
    );
  });

  it('writes real tables, lists and escaped text as HTML', () => {
    const html = toDocumentHtml(note);
    expect(html).toContain('<table');
    expect(html).toContain('&lt;20 feet');
    expect(html).toContain('<ol');
    expect(html).toContain('<b>second</b>');
  });

  it('never carries sources or field markup', () => {
    const { doc: filled } = fillDocument(doc(p('b1', field('x'))), { x: { value: 'Fracture', source: record } });
    expect(toDocumentHtml(filled)).not.toMatch(/source|data-|r1/);
  });

  const marked = (type, attrs) => ({ type: 'text', text: 'x', marks: [{ type, attrs }] });
  const aligned = textAlign => ({ type: 'paragraph', attrs: { textAlign }, content: [t('x')] });
  const hostile = ['"><img src=x onerror=alert(1)>', 'red;background:url(http://e/x)', 'expression(alert(1))', "'x' onclick='y'"];
  const tagCount = html => (html.match(/<[a-z]/g) || []).length;

  it('writes styles only from values the editor offers', () => {
    expect(toDocumentHtml(doc(aligned('center'), aligned('justify'), aligned('left')))).toBe(
      '<div style="font-family:Calibri,Arial,sans-serif;font-size:11pt"><p style="margin:0;text-align:center">x</p>'
      + '<p style="margin:0;text-align:justify">x</p><p style="margin:0">x</p></div>',
    );
    expect(toDocumentHtml(doc(p(null, marked('textStyle', { color: '#dc2626', fontSize: '12pt', fontFamily: 'Times New Roman' }))))).toContain(
      '<span style="color:#dc2626;font-size:12pt;font-family:Times New Roman">x</span>',
    );
    expect(toDocumentHtml(doc(p(null, marked('textStyle', { color: 'rgb(1, 2, 3)' }))))).toContain('<span style="color:rgb(1, 2, 3)">x</span>');
    expect(toDocumentHtml(doc(p(null, marked('highlight', { color: '#bbf7d0' }))))).toContain('<span style="background-color:#bbf7d0">x</span>');
  });

  it.each(hostile)('drops a crafted style value: %s', value => {
    const plain = toDocumentHtml(doc(p(null, t('x'))));
    const highlighted = toDocumentHtml(doc(p(null, marked('highlight', { color: '#fef08a' }))));
    expect(toDocumentHtml(doc(aligned(value)))).toBe(plain);
    expect(toDocumentHtml(doc(p(null, marked('textStyle', { color: value, fontSize: value, fontFamily: value })))))
      .toBe(plain);
    expect(toDocumentHtml(doc(p(null, marked('highlight', { color: value }))))).toBe(highlighted);
    const html = toDocumentHtml(doc(aligned(value), p(null, marked('textStyle', { color: value, fontSize: value, fontFamily: value }))));
    expect(tagCount(html)).toBe(3);
    expect(html).not.toMatch(/onerror|onclick|url\(|expression\(|background:/);
  });

  it.each(['transparent', 'TRANSPARENT', 'rgba(0, 0, 0, 0)', '#fff0', '#ffffff00'])('drops an invisible text colour: %s', color => {
    expect(toDocumentHtml(doc(p(null, marked('textStyle', { color }))))).toBe(toDocumentHtml(doc(p(null, t('x')))));
  });

  it('keeps white text, for shaded cells', () => {
    expect(toDocumentHtml(doc(p(null, marked('textStyle', { color: '#ffffff' }))))).toContain('<span style="color:#ffffff">x</span>');
  });

  it.each(['0pt', '0px', '5pt', '73pt', '200px', '10em', '1000%'])('drops a font size outside 6 to 72 points: %s', fontSize => {
    expect(toDocumentHtml(doc(p(null, marked('textStyle', { fontSize }))))).toBe(toDocumentHtml(doc(p(null, t('x')))));
  });

  it.each(['6pt', '8pt', '10.5pt', '24pt', '72pt', '15px', '1.5em', '120%'])('keeps a font size from the toolbar or Word: %s', fontSize => {
    expect(toDocumentHtml(doc(p(null, marked('textStyle', { fontSize }))))).toContain(`<span style="font-size:${fontSize}">x</span>`);
  });

  it('drops a style value too long to be real', () => {
    const fontFamily = `${'Arial, '.repeat(20)}sans-serif`;
    expect(toDocumentHtml(doc(p(null, marked('textStyle', { fontFamily }))))).toBe(toDocumentHtml(doc(p(null, t('x')))));
  });

  it.each([4, 0, 'constructor', '__proto__', undefined])('writes an unknown heading level %s at body size', level => {
    expect(toDocumentHtml(doc({ type: 'heading', attrs: { level }, content: [t('x')] }))).toContain('<span style="font-size:11pt">x</span>');
  });
});

describe('document editor', () => {
  const open = (content, mode) => createDocumentEditor({ content, mode });
  const sources = editor => {
    const ids = [];
    editor.state.doc.descendants(node => {
      ids.push(...node.marks.filter(mark => mark.type.name === 'source').map(mark => mark.attrs.id));
    });
    return ids;
  };
  const filled = () => fillDocument(doc(p('b1', t('Course: '), field('x'))), {
    x: { parts: [{ text: 'Fell at home.', source: record }, { text: ' ' }, { text: 'Had surgery.', source: { id: 'r2', kind: 'file' } }] },
  }).doc;

  it.each(['template', 'note'])('opens a %s whose field still has an instruction, and saves it without one', mode => {
    const editor = open(doc(p('b1', field('x', { instruction: 'Short.' })), p('b2', field('y', { instruction: null }))), mode);
    expect(editor.getJSON().content.map(block => block.content[0].attrs)).toEqual([
      { key: 'x', kind: 'text', options: [], default: BLANK, label: null, source: null },
      { key: 'y', kind: 'text', options: [], default: BLANK, label: null, source: null },
    ]);
    expect(editor.getHTML()).not.toContain('instruction');
    editor.destroy();
  });

  it('keeps fields and sources through a round trip', () => {
    const note = open(filled());
    expect(sources(note)).toEqual(['r1', 'r2']);
    note.destroy();
  });

  it.each([
    ['typing inside it', (editor, at) => editor.view.dispatch(editor.state.tr.insertText('X', at + 4))],
    ['deleting its last letter', (editor, at) => editor.view.dispatch(editor.state.tr.delete(at + 12, at + 13))],
    ['deleting its first letter', (editor, at) => editor.view.dispatch(editor.state.tr.delete(at, at + 1))],
  ])('drops only the edited statement\'s source after %s', (_name, edit) => {
    const editor = open(filled());
    let at = null;
    editor.state.doc.descendants((node, pos) => { if (node.text === 'Fell at home.') at = pos; });
    edit(editor, at);
    expect(sources(editor)).toEqual(['r2']);
    editor.commands.undo();
    expect(sources(editor)).toEqual(['r1', 'r2']);
    editor.destroy();
  });

  it('drops the whole statement\'s source when part of it is bold or on another line', () => {
    const source = { type: 'source', attrs: record };
    const editor = open(doc(p('b1', { ...field('x'), content: [
      { ...t('No '), marks: [source] }, { ...b('acute'), marks: [{ type: 'bold' }, source] }, br(), { ...t('fracture'), marks: [source] },
    ] })));
    editor.view.dispatch(editor.state.tr.delete(2, 5));
    expect(sources(editor)).toEqual([]);
    editor.destroy();
  });

  describe('a statement of several parts', () => {
    const source = { type: 'source', attrs: record };
    const note = () => open(doc(
      p('b1', { ...field('x'), content: [
        { ...t('No '), marks: [source] }, { ...b('acute'), marks: [{ type: 'bold' }, source] }, { ...t(' fracture'), marks: [source] },
        br(), { ...t('seen.'), marks: [source] }, t(' Stable.'),
      ] }),
      p('b2', { ...field('y', { source: record }), content: [t('Penicillin (rash)')] }),
      p('b3', t('End ')),
    ));
    const at = (editor, text) => caretAfter(editor, text) - text.length;
    const type = (editor, pos, text) => { editor.commands.setTextSelection(pos); editor.view.dispatch(editor.state.tr.insertText(text)); };
    const copy = (editor, from, to) => {
      editor.commands.setTextSelection({ from, to });
      return editor.view.serializeForClipboard(editor.state.selection.content());
    };
    const fieldSources = editor => {
      const ids = [];
      editor.state.doc.descendants(node => { if (node.type.name === 'variable') ids.push(node.attrs.source?.id); });
      return ids;
    };
    const WHOLE = ['r1', 'r1', 'r1', 'r1'];

    it.each([
      ['typing where bold starts', editor => type(editor, at(editor, 'acute'), 'x')],
      ['typing where bold ends', editor => type(editor, at(editor, ' fracture'), 'x')],
      ['deleting the text of its first line', editor => editor.view.dispatch(editor.state.tr.delete(at(editor, 'No '), at(editor, 'seen.') - 1))],
      ['deleting its first line', editor => editor.view.dispatch(editor.state.tr.delete(at(editor, 'No '), at(editor, 'seen.')))],
      ['deleting its last line', editor => editor.view.dispatch(editor.state.tr.delete(at(editor, 'seen.') - 1, at(editor, 'seen.') + 5))],
      ['joining its lines', editor => editor.view.dispatch(editor.state.tr.delete(at(editor, 'seen.') - 1, at(editor, 'seen.')))],
      ['pasting a blank field into it', editor => { editor.commands.setContent(doc(p('b1', { ...t('No fracture'), marks: [source] }))); editor.view.dispatch(editor.state.tr.insert(4, editor.schema.nodes.variable.create({ key: 'z' }))); }],
      ['typing over all of it', editor => { editor.commands.setTextSelection({ from: at(editor, 'No '), to: at(editor, ' Stable') }); editor.view.dispatch(editor.state.tr.insertText('x')); }],
    ])('loses its source after %s', (_name, edit) => {
      const editor = note();
      edit(editor);
      expect(sources(editor)).toEqual([]);
      editor.destroy();
    });

    it.each([
      ['typing after it', editor => type(editor, at(editor, ' Stable'), 'x')],
      ['typing before it', editor => type(editor, at(editor, 'No '), 'x')],
      ['splitting another line', editor => editor.chain().setTextSelection(at(editor, 'End ') + 1).splitBlock().run()],
      ['making its line a list', editor => editor.chain().setTextSelection(at(editor, 'acute')).toggleBulletList().run()],
    ])('keeps it after %s', (_name, edit) => {
      const editor = note();
      edit(editor);
      expect(sources(editor)).toEqual(WHOLE);
      editor.destroy();
    });

    it.each([['fracture', []], ['acute fracture\nseen.', []], ['No acute fracture\nseen.', WHOLE]])(
      'is copied with its source only as a whole: %j', (text, expected) => {
        const editor = note();
        const start = editor.state.doc.textBetween(0, editor.state.doc.content.size, '', '\n').indexOf(text) + 2;
        const { dom, text: copied } = copy(editor, start, start + text.length);
        expect(copied).toBe(text);
        editor.commands.setTextSelection(caretAfter(editor, 'End '));
        editor.view.pasteHTML(dom.innerHTML, new Event('paste'));
        expect(sources(editor)).toEqual([...WHOLE, ...expected]);
        editor.destroy();
      },
    );

    it.each([['fracture', []], ['No acute fracture\nseen.', WHOLE]])('is dragged with its source only as a whole: %j', (text, expected) => {
      const editor = note();
      const from = editor.state.doc.textBetween(0, editor.state.doc.content.size, '', '\n').indexOf(text) + 2;
      const { slice } = copy(editor, from, from + text.length);
      const end = caretAfter(editor, 'End ');
      const tr = editor.state.tr.deleteSelection();
      editor.view.dispatch(tr.replaceRange(tr.mapping.map(end), tr.mapping.map(end), slice));
      expect(sources(editor)).toEqual(expected);
      expect(editor.state.doc.lastChild.textContent).toContain(text.slice(-4));
      editor.destroy();
    });

    it('keeps it when cut and pasted as a whole', () => {
      const editor = note();
      const { dom } = copy(editor, at(editor, 'No '), at(editor, ' Stable'));
      editor.commands.deleteSelection();
      expect(sources(editor)).toEqual([]);
      editor.commands.setTextSelection(caretAfter(editor, 'End '));
      editor.view.pasteHTML(dom.innerHTML, new Event('paste'));
      expect(sources(editor)).toEqual(WHOLE);
      editor.destroy();
    });

    it('works the same for a field with one source', () => {
      const editor = note();
      const start = at(editor, 'Penicillin');
      const paste = (from, to) => {
        const { dom } = copy(editor, from, to);
        editor.commands.setTextSelection(editor.state.doc.content.size - 1);
        editor.view.pasteHTML(dom.innerHTML, new Event('paste'));
      };
      paste(start - 1, start + 18);
      expect(fieldSources(editor)).toEqual([undefined, 'r1', 'r1']);
      paste(start - 1, start + 10);
      expect(fieldSources(editor).slice(0, 3)).toEqual([undefined, 'r1', 'r1']);
      expect(fieldSources(editor)[3]).toBeUndefined();
      editor.commands.setNodeSelection(start - 1);
      editor.view.dispatch(editor.state.tr.insertText('x'));
      expect(fieldSources(editor).slice(0, 2)).toEqual([undefined, 'r1']);
      editor.destroy();
    });
  });

  it.each([[{}], [{ preserveWhitespace: 'full' }]])('keeps the sources of what setContent loads %j', options => {
    const editor = open(filled());
    const other = fillDocument(doc(p('b1', field('x')), p('b2', field('y'))), {
      x: { parts: [{ text: 'Walks with help.', source: record }] }, y: { value: 'one', source: record },
    }).doc;
    editor.commands.setContent(other, true, options);
    expect(sources(editor)).toEqual(['r1']);
    expect(editor.getJSON().content[1].content[0].attrs.source).toEqual(record);
    editor.commands.insertContentAt(4, 'x');
    expect(sources(editor)).toEqual([]);
    editor.destroy();
  });

  it('drops a field\'s source when its value changes, and only that field\'s', () => {
    const editor = open(fillDocument(doc(p('b1', field('x'), t(' and '), field('y'))), {
      x: { value: 'one', source: record }, y: { value: 'two', source: record },
    }).doc);
    const fieldSources = () => editor.getJSON().content[0].content.filter(node => node.attrs).map(node => node.attrs.source?.id);
    expect(fieldSources()).toEqual(['r1', 'r1']);
    editor.view.dispatch(editor.state.tr.insertText('X', 3));
    expect(fieldSources()).toEqual([undefined, 'r1']);
    editor.destroy();
  });

  it('keeps sources when text is only formatted', () => {
    const editor = open(filled());
    editor.chain().selectAll().setMark('bold').run();
    expect(sources(editor)).toEqual(['r1', 'r2']);
    editor.destroy();
  });

  it('gives each block its own id', () => {
    const editor = open(doc(p('b1', t('a'))));
    editor.chain().selectAll().insertTable({ rows: 2, cols: 2 }).run();
    editor.state.doc.forEach(node => expect(node.attrs.blockId).toBeTruthy());
    editor.destroy();
  });
});

const h = (level, id, ...content) => ({ type: 'heading', attrs: { level, blockId: id }, content });
const idsOf = editor => editor.getJSON().content.map(node => node.attrs.blockId);
const caretAfter = (editor, text) => {
  let at = null;
  editor.state.doc.descendants((node, pos) => { if (node.isText && node.text.includes(text)) at = pos + node.text.indexOf(text) + text.length; });
  return at;
};

describe('block ids', () => {
  const open = () => createDocumentEditor({ content: doc(p('b1', t('one')), p('b2', t('two')), p('b3', t('three'))) });

  it('survive a style set on several lines', () => {
    const editor = open();
    editor.chain().selectAll().setHeading({ level: 2 }).run();
    expect(idsOf(editor)).toEqual(['b1', 'b2', 'b3']);
    editor.chain().selectAll().setParagraph().run();
    expect(idsOf(editor)).toEqual(['b1', 'b2', 'b3']);
    editor.destroy();
  });

  it('survive "## " typed at the start of a line', () => {
    const editor = open();
    const at = caretAfter(editor, 'two') - 3;
    editor.view.dispatch(editor.state.tr.insertText('##', at));
    editor.commands.setTextSelection(at + 2);
    editor.view.someProp('handleTextInput', handle => handle(editor.view, at + 2, at + 2, ' '));
    expect(editor.getJSON().content[1].type).toBe('heading');
    expect(idsOf(editor)).toEqual(['b1', 'b2', 'b3']);
    editor.destroy();
  });

  it('stay with the text after Enter at the start of a line', () => {
    const editor = open();
    editor.chain().setTextSelection(caretAfter(editor, 'two') - 3).splitBlock().run();
    const [first, blank, second, third] = idsOf(editor);
    expect([first, second, third]).toEqual(['b1', 'b2', 'b3']);
    expect(blank).toBeTruthy();
    editor.commands.undo();
    expect(idsOf(editor)).toEqual(['b1', 'b2', 'b3']);
    editor.destroy();
  });

  it('are gone once the line is deleted', () => {
    const editor = open();
    editor.view.dispatch(editor.state.tr.delete(0, editor.state.doc.child(0).nodeSize));
    expect(idsOf(editor)).toEqual(['b2', 'b3']);
    editor.destroy();
  });
});

describe('a block id when its line is split or joined', () => {
  const bp = (value = '120/80') => ({ ...field('bp'), content: value ? [t(value)] : [] });
  const open = (...blocks) => createDocumentEditor({ content: doc(...blocks) });
  const at = (editor, text, offset = 0) => editor.commands.setTextSelection(caretAfter(editor, text) - text.length + offset);
  const enter = editor => editor.view.someProp('handleKeyDown', handle => handle(editor.view, new KeyboardEvent('keydown', { key: 'Enter' })));
  const backspace = editor => editor.commands.joinBackward();
  const paste = (editor, html) => editor.view.pasteHTML(html, new Event('paste'));
  const lineOf = (editor, id) => editor.getJSON().content.filter(node => node.attrs.blockId === id).map(node => toDocumentText(doc(node)));
  const unique = editor => {
    const ids = idsOf(editor);
    expect(ids.every(Boolean)).toBe(true);
    expect(new Set(ids).size).toBe(ids.length);
  };

  // [name, blocks, what the doctor does, the text of the line that has the id `b1` afterwards]
  it.each([
    ['text typed before it', [p('b1', t('BP '), bp())], editor => {
      at(editor, 'BP ');
      editor.view.dispatch(editor.state.tr.insertText('Today'));
      enter(editor);
    }, 'BP 120/80'],
    ['Enter between label and field', [p('b1', t('Blood pressure, sitting '), bp())], editor => { at(editor, 'sitting ', 8); enter(editor); }, '120/80'],
    ['Enter between label and blank field', [p('b1', t('Blood pressure '), bp(''))], editor => { at(editor, 'pressure ', 9); enter(editor); }, '***'],
    ['Enter between a field and two more', [p('b1', bp(), t(' then '), bp(), bp())], editor => { at(editor, 'then '); enter(editor); }, 'then 120/80120/80'],
    ['Enter between two fields', [p('b1', bp('1'), t(' and later '), bp('2'))], editor => { at(editor, 'later '); enter(editor); }, '1 and'],
    ['Enter at the end', [p('b1', bp(), t(' mmHg'))], editor => { at(editor, 'mmHg', 4); enter(editor); }, '120/80 mmHg'],
    ['Enter after the first word', [p('b1', t('No acute distress'))], editor => { at(editor, 'acute'); enter(editor); }, 'acute distress'],
    ['Enter before the last word', [p('b1', t('No acute distress today'))], editor => { at(editor, 'today'); enter(editor); }, 'No acute distress'],
    ['Enter in the middle', [p('b1', t('aabb'))], editor => { at(editor, 'bb'); enter(editor); }, 'aa'],
    ['several lines pasted at its start', [p('b1', t('BP '), bp())], editor => { at(editor, 'BP '); paste(editor, '<p>one long line</p><p>two</p><p>three</p>'); }, 'threeBP 120/80'],
    ['several lines with ids pasted at its start', [p('b1', t('BP '), bp()), p('b2', t('x'))], editor => {
      at(editor, 'BP ');
      paste(editor, '<p data-block-id="b2">one</p><p data-block-id="b3">two</p>');
    }, 'twoBP 120/80'],
    ['several lines pasted at its end', [p('b1', bp(), t(' mmHg'))], editor => { at(editor, 'mmHg', 4); paste(editor, '<p>, one</p><p>two</p>'); }, '120/80 mmHg, one'],
    ['several lines pasted before its field', [h(2, 'b1', t('Exam '), bp())], editor => { at(editor, 'Exam ', 5); paste(editor, '<p>one</p><p>two</p>'); }, 'two120/80'],
    ['Enter before the field of a heading', [h(2, 'b1', t('Exam '), bp())], editor => { at(editor, 'Exam ', 5); enter(editor); }, '120/80'],
    ['a line through it', [p('b1', t('Blood pressure '), bp())], editor => { at(editor, 'pressure ', 9); editor.commands.setHorizontalRule(); }, '120/80'],
    ['a table inserted in it', [p('b1', t('Blood pressure '), bp())], editor => { at(editor, 'pressure ', 9); editor.commands.insertTable({ rows: 1, cols: 1 }); }, '120/80'],
    ['leaving a list in the middle', [{ type: 'bulletList', attrs: { blockId: 'b1' }, content: [item(t('General: fine')), item(), item(t('BP '), bp())] }], editor => {
      editor.commands.setTextSelection(caretAfter(editor, 'fine') + 4);
      enter(editor);
    }, '- BP 120/80'],
    ['being made a list item', [p('b0', t('General')), p('b1', t('BP '), bp())], editor => { editor.chain().selectAll().toggleBulletList().run(); }, '- General\n- BP 120/80'],
    ['joining a longer line of the doctor\'s', [p('own', t('A long remark of the doctor. ')), p('b1', t('BP '), bp())], editor => { at(editor, 'BP '); backspace(editor); }, 'A long remark of the doctor. BP 120/80'],
  ])('stays with the larger part: %s', (_name, blocks, edit, expected) => {
    const editor = open(...blocks);
    const before = editor.getJSON();
    edit(editor);
    expect(lineOf(editor, 'b1')).toEqual([expected]);
    unique(editor);
    const after = editor.getJSON();
    while (editor.can().undo()) editor.commands.undo();
    expect(editor.getJSON()).toEqual(before);
    while (editor.can().redo()) editor.commands.redo();
    expect(editor.getJSON()).toEqual(after);
    editor.destroy();
  });

  it('is undone with the split, in one step', () => {
    const editor = open(p('b1', t('BP '), bp()));
    const before = editor.getJSON();
    at(editor, 'BP ', 3);
    enter(editor);
    editor.commands.undo();
    expect(editor.getJSON()).toEqual(before);
    expect(editor.can().undo()).toBe(false);
    editor.destroy();
  });

  it('is back where it was after Enter and Backspace', () => {
    for (const word of ['No', 'acute', 'distress']) {
      const editor = open(p('b1', t('No acute distress')));
      at(editor, word);
      enter(editor);
      backspace(editor);
      expect(idsOf(editor)).toEqual(['b1']);
      editor.destroy();
    }
  });

  it('comes back for every line when a list is made and undone by hand', () => {
    const editor = open(p('b1', bp()), p('b2', bp(), bp()), p('b3', t('text')));
    editor.chain().selectAll().toggleBulletList().run();
    expect(idsOf(editor)).toEqual(['b2']);
    editor.chain().setTextSelection({ from: 4, to: caretAfter(editor, 'text') }).toggleBulletList().run();
    expect(idsOf(editor)).toEqual(['b1', 'b2', 'b3']);
    editor.destroy();
  });

  it('is left alone in tables and in other lines', () => {
    const editor = open(
      { type: 'table', attrs: { blockId: 'table' }, content: [{ type: 'tableRow', content: [cell('tableCell', 'Walking')] }] },
      p('b1', t('BP '), bp()), p('b2', t('end')),
    );
    at(editor, 'Walking', 4);
    enter(editor);
    expect(idsOf(editor)).toEqual(['table', 'b1', 'b2']);
    at(editor, 'BP ', 3);
    enter(editor);
    expect([idsOf(editor)[0], ...idsOf(editor).slice(2)]).toEqual(['table', 'b1', 'b2']);
    editor.destroy();
  });

  it('stays with a line when a copy of it is pasted above', () => {
    const editor = open(p('b0', t('start')), p('b1', bp(), t(' first')));
    at(editor, 'start', 5);
    paste(editor, '<p>.</p><p data-block-id="b1">copy</p><p>end</p>');
    expect(lineOf(editor, 'b1')).toEqual(['120/80 first']);
    unique(editor);
    editor.destroy();
  });

  describe('when lines are moved or copied', () => {
    const hr = { ...field('hr'), content: [t('70')] };
    const note = () => [p('top', t('Lungs clear')), p('b1', t('BP '), bp()), p('b2', t('Pulse '), hr), p('end', t('end'))];
    const clipboardEvent = (type, data) => {
      const event = new Event(type, { bubbles: true, cancelable: true });
      event.clipboardData = {
        clearData: () => Object.keys(data).forEach(key => delete data[key]),
        setData: (key, value) => { data[key] = value; },
        getData: key => data[key] || '',
        files: [],
      };
      return event;
    };
    const take = (editor, type, from, to) => {
      const data = {};
      const start = caretAfter(editor, from) - from.length;
      editor.commands.setTextSelection({ from: start, to: caretAfter(editor, to) + (/\d$/.test(to) ? 1 : 0) });
      editor.view.dom.dispatchEvent(clipboardEvent(type, data));
      return data;
    };
    const put = (editor, data) => editor.view.dom.dispatchEvent(clipboardEvent('paste', data));
    const newLine = editor => { at(editor, 'end', 3); enter(editor); };
    const lines = editor => editor.getJSON().content.map(node => [node.attrs.blockId, toDocumentText(doc(node))]);
    const known = editor => lines(editor).filter(([id]) => /^(top|b\d|end)$/.test(id));

    it.each([
      ['a line with the step to the next one, in front of another', editor => {
        const data = {};
        editor.commands.setTextSelection({ from: caretAfter(editor, 'BP ') - 3, to: caretAfter(editor, 'Pulse ') - 6 });
        editor.view.dom.dispatchEvent(clipboardEvent('cut', data));
        at(editor, 'end');
        put(editor, data);
      }, ['top', 'b2', 'b1', 'end']],
      ['two lines, in front of an earlier one', editor => {
        const data = take(editor, 'cut', 'BP ', '70');
        at(editor, 'Lungs clear');
        put(editor, data);
      }, ['b1', 'top', 'end'], 'Pulse 70Lungs clear'],
      ['two lines with the step to the next one, in front of an earlier one', editor => {
        const data = {};
        editor.commands.setTextSelection({ from: caretAfter(editor, 'BP ') - 3, to: caretAfter(editor, 'end') - 3 });
        editor.view.dom.dispatchEvent(clipboardEvent('cut', data));
        at(editor, 'Lungs clear');
        put(editor, data);
      }, ['b1', 'b2', 'top', 'end']],
      ['the text of a line, on a new line', editor => {
        const data = take(editor, 'cut', 'BP ', '120/80');
        newLine(editor);
        put(editor, data);
      }, ['top', 'b2', 'end', 'b1']],
      ['only the field, on a new line', editor => {
        const data = {};
        editor.commands.setNodeSelection(caretAfter(editor, 'BP '));
        editor.view.dom.dispatchEvent(clipboardEvent('cut', data));
        newLine(editor);
        put(editor, data);
      }, ['top', 'b2', 'end', 'b1']],
      ['a copy, after which the original is deleted', editor => {
        const data = take(editor, 'copy', 'BP ', '120/80');
        newLine(editor);
        put(editor, data);
        const first = editor.state.doc.child(0).nodeSize;
        editor.view.dispatch(editor.state.tr.delete(first, first + editor.state.doc.child(1).nodeSize));
      }, ['top', 'b2', 'end', 'b1']],
    ])('follows its field: %s', (_name, move, expected, pulse = 'Pulse 70') => {
      const editor = open(...note());
      const before = editor.getJSON();
      move(editor);
      expect(known(editor).map(([id]) => id)).toEqual(expected);
      const text = Object.fromEntries(lines(editor));
      expect([text.b1, text.b2 ?? text.top, text.end]).toEqual([expect.stringMatching(/120\/80$/), pulse, 'end']);
      unique(editor);
      while (editor.can().undo()) editor.commands.undo();
      expect(editor.getJSON()).toEqual(before);
      editor.destroy();
    });

    it('is back with one Undo of the paste', () => {
      const editor = open(...note());
      const data = take(editor, 'cut', 'BP ', '70');
      const cut = editor.getJSON();
      at(editor, 'Lungs clear');
      put(editor, data);
      editor.commands.undo();
      expect(editor.getJSON()).toEqual(cut);
      editor.destroy();
    });

    it.each([['above', 'Lungs clear'], ['below', 'end']])('is not taken by a copy %s the original, also when that is edited', (_name, target) => {
      const editor = open(...note());
      const data = take(editor, 'copy', 'BP ', '70');
      at(editor, target);
      put(editor, data);
      const originals = () => known(editor).map(([id]) => id);
      expect(originals()).toEqual(['top', 'b1', 'b2', 'end']);
      const index = idsOf(editor).indexOf('b1');
      let pos = 0;
      for (let i = 0; i < index; i += 1) pos += editor.state.doc.child(i).nodeSize;
      editor.view.dispatch(editor.state.tr.insertText('Today ', pos + 1));
      editor.view.dispatch(editor.state.tr.setNodeMarkup(pos + 10, null, { ...editor.state.doc.nodeAt(pos + 10).attrs, label: 'BP' }));
      expect(originals()).toEqual(['top', 'b1', 'b2', 'end']);
      expect(idsOf(editor).indexOf('b1')).toBe(index);
      unique(editor);
      editor.destroy();
    });

    it('is the right one when several lines have the same field', () => {
      const editor = open(p('b1', t('First '), bp('1')), p('b2', t('Second '), bp('2')), p('b3', t('Third '), bp('3')), p('end', t('end')));
      const data = take(editor, 'cut', 'First ', '1');
      newLine(editor);
      put(editor, data);
      expect(known(editor)).toEqual([['b2', 'Second 2'], ['b3', 'Third 3'], ['end', 'end'], ['b1', 'First 1']]);
      editor.destroy();
    });

    it.each([
      ['a table cell', { type: 'table', attrs: { blockId: 'own' }, content: [{ type: 'tableRow', content: [cell('tableCell', 'Walking')] }] }, 'Walking'],
      ['a list item', { type: 'bulletList', attrs: { blockId: 'own' }, content: [item(t('General'))] }, 'General'],
      ['a heading', h(2, 'own', t('Exam')), 'Exam'],
      ['another template line', p('own', t('Temp 98')), 'Temp 98'],
      ['an empty template line', p('own'), ''],
    ])('does not take the id of a template block it is pasted into: %s', (_name, block, text) => {
      const editor = open(...note(), block);
      const before = editor.getJSON();
      const data = {};
      editor.commands.setNodeSelection(caretAfter(editor, 'BP '));
      editor.view.dom.dispatchEvent(clipboardEvent('cut', data));
      if (text) at(editor, text, text.length);
      else editor.commands.setTextSelection(editor.state.doc.content.size - 1);
      put(editor, data);
      const after = editor.getJSON();
      expect(idsOf(editor)).toEqual(['top', 'b1', 'b2', 'end', 'own']);
      expect(lineOf(editor, 'b1')).toEqual(['BP']);
      expect(lineOf(editor, 'own')[0]).toMatch(/120\/80$/);
      unique(editor);
      editor.commands.undo();
      editor.commands.undo();
      expect(editor.getJSON()).toEqual(before);
      editor.commands.redo();
      editor.commands.redo();
      expect(editor.getJSON()).toEqual(after);
      editor.destroy();
    });

    it('takes the id of a template line along onto the doctor\'s own line', () => {
      const editor = open(...note());
      const data = {};
      editor.commands.setNodeSelection(caretAfter(editor, 'BP '));
      editor.view.dom.dispatchEvent(clipboardEvent('cut', data));
      newLine(editor);
      editor.view.dispatch(editor.state.tr.insertText('Own '));
      put(editor, data);
      expect(known(editor)).toEqual([['top', 'Lungs clear'], ['b2', 'Pulse 70'], ['end', 'end'], ['b1', 'Own 120/80']]);
      unique(editor);
      editor.destroy();
    });

    it('does not go to text, or to a field the note did not have', () => {
      const editor = open(...note());
      take(editor, 'cut', 'BP ', '120/80');
      newLine(editor);
      paste(editor, '<p>BP 110/70</p><p>Temp <span data-variable-key="temp" data-variable-kind="text">98</span></p>');
      expect(known(editor)).toEqual([['top', 'Lungs clear'], ['b1', ''], ['b2', 'Pulse 70'], ['end', 'end']]);
      unique(editor);
      editor.destroy();
    });

    it('does not stay on a pasted line when the text of its own line joined another', () => {
      const editor = open(p('b1', t('Vitals')), p('b2', t('Pulse '), hr), h(2, 'h1', t('Meds')), p('end', t('end')));
      const data = take(editor, 'cut', 'Vitals', '70');
      at(editor, 'Meds');
      put(editor, data);
      expect(lines(editor).filter(([id]) => id === 'b2' || id === 'h1')).toEqual([['h1', 'Pulse 70Meds']]);
      unique(editor);
      editor.destroy();
    });

    it('is known after setContent too', () => {
      const editor = open(p('x', t('x')));
      editor.commands.setContent(doc(...note()));
      const data = take(editor, 'cut', 'BP ', '120/80');
      newLine(editor);
      put(editor, data);
      expect(known(editor).at(-1)).toEqual(['b1', 'BP 120/80']);
      editor.destroy();
    });

    it('comes back when two lines are joined and split again', () => {
      const blocks = note();
      blocks[1].content.push(t(' mmHg')); // right after a text field, Enter is a line break in its value
      const editor = open(...blocks);
      at(editor, 'Pulse ');
      backspace(editor);
      expect(known(editor).map(([id]) => id)).toEqual(['top', 'b1', 'end']);
      enter(editor);
      expect(known(editor)).toEqual(blocks.map(line => [line.attrs.blockId, toDocumentText(doc(line))]));
      editor.destroy();
    });

    it('comes back when a list is made over a heading and lines, and undone by button', () => {
      const editor = open(h(2, 'h1', t('Exam '), bp()), p('b2', t('Pulse '), hr), p('end', t('end')));
      const all = () => editor.chain().setTextSelection({ from: caretAfter(editor, 'Exam '), to: caretAfter(editor, 'Pulse ') });
      all().toggleBulletList().run();
      all().toggleBulletList().run();
      expect(known(editor).length + lines(editor).filter(([id]) => id === 'h1').length).toBe(3);
      expect(Object.fromEntries(lines(editor))).toMatchObject({ h1: 'Exam 120/80', b2: 'Pulse 70' });
      editor.destroy();
    });
  });

  it('is the loaded one after setContent', () => {
    const editor = open(p('b1', t('one')), p('b2', t('two')));
    editor.commands.setContent(doc(p('b2', t('one')), p('b3', t('two')), p('b1', t('three'))));
    expect(idsOf(editor)).toEqual(['b2', 'b3', 'b1']);
    editor.destroy();
  });
});

describe('blank fields', () => {
  it('are found by Tab when the server filled them with ***', () => {
    const editor = createDocumentEditor({
      content: doc(p('b1', { ...field('x'), content: [t(BLANK)] }, { ...field('y', { kind: 'select', options: ['A'] }), content: [t(BLANK)] })),
    });
    goToBlank(editor);
    expect(editor.state.doc.textBetween(editor.state.selection.from, editor.state.selection.to)).toBe(BLANK);
    goToBlank(editor);
    expect(editor.state.selection.node.attrs.key).toBe('y');
    editor.destroy();
  });

  it('do not take in what is typed after a checkbox', () => {
    const editor = createDocumentEditor({ content: doc(p('b1', { ...field('x', { kind: 'checkbox' }), content: [t(CHECKED)] })) });
    const after = 1 + editor.state.doc.child(0).child(0).nodeSize;
    expect(editor.view.someProp('handleTextInput', handle => handle(editor.view, after, after, 'x'))).toBeFalsy();
    editor.destroy();
  });
});

describe('Ctrl+C', () => {
  const copy = (editor, from, to) => {
    editor.commands.setTextSelection({ from, to });
    const { dom, text } = editor.view.serializeForClipboard(editor.state.selection.content());
    return { html: dom.innerHTML, text };
  };
  const note = () => createDocumentEditor({
    content: doc(p('b1', t('Pain: '), field('pain', { instruction: 'Short.' }), t(' today')), { type: 'bulletList', content: [item(t('Lungs clear'))] }),
  });

  it('copies a blank field as ***', () => {
    const editor = note();
    const { html, text } = copy(editor, 1, editor.state.doc.content.size);
    expect(text).toBe('Pain: *** today\n- Lungs clear');
    expect(html.replace(/<[^>]+>/g, '')).toBe('Pain: *** todayLungs clear');
    editor.destroy();
  });

  it('pastes it back as the same blank field', () => {
    const editor = note();
    const before = editor.getJSON().content[0].content[1];
    const { html } = copy(editor, 1, editor.state.doc.child(0).nodeSize - 1);
    editor.commands.setTextSelection(editor.state.doc.content.size - 3);
    editor.view.pasteHTML(html, new Event('paste'));
    const fields = [];
    editor.state.doc.descendants(node => { if (node.type.name === 'variable') fields.push(node.toJSON()); });
    expect(fields).toEqual([before, before]);
    editor.destroy();
  });

  it('copies a few words of a list without its bullet', () => {
    const editor = note();
    const end = caretAfter(editor, 'clear');
    expect(copy(editor, end - 5, end).text).toBe('clear');
    editor.destroy();
  });
});

describe('sections', () => {
  const record1 = { type: 'source', attrs: { id: 'r1', kind: 'file' } };
  const TEMPLATE = doc(
    h(1, 'title', t('Consult')),
    h(2, 'a', t('Course')), p('a1', field('course')),
    h(2, 'b', t('Exam')), p('b1', field('exam', { kind: 'select', options: ['Clear'] })),
    h(2, 'c', t('Plan')), p('c1', field('plan', { kind: 'checkbox' }), t(' agreed')),
  );
  const open = () => {
    const note = structuredClone(TEMPLATE);
    note.content[2].content[0].content = [{ ...t('Fell at home.'), marks: [record1] }];
    note.content[4].content[0].content = [t('Clear')];
    note.content[4].content[0].attrs.source = { id: 'r1', kind: 'file' };
    return createDocumentEditor({ content: note, template: TEMPLATE });
  };
  const inside = (editor, text) => editor.commands.setTextSelection(caretAfter(editor, text));

  it('moves one with everything in it, in one step of Undo', () => {
    const editor = open();
    const before = editor.getJSON();
    inside(editor, 'Exam');
    editor.commands.moveSection(-1);
    expect(idsOf(editor)).toEqual(['title', 'b', 'b1', 'a', 'a1', 'c', 'c1']);
    expect(editor.state.selection.$from.parent.textContent).toBe('Exam');
    editor.commands.moveSection(1);
    expect(editor.getJSON()).toEqual(before);
    editor.commands.undo();
    expect(idsOf(editor)).toEqual(['title', 'b', 'b1', 'a', 'a1', 'c', 'c1']);
    editor.commands.undo();
    expect(editor.getJSON()).toEqual(before);
    editor.destroy();
  });

  it('does not move past the first or last place', () => {
    const editor = open();
    inside(editor, 'Course');
    expect(editor.commands.moveSection(-1)).toBe(false);
    inside(editor, 'Plan');
    expect(editor.commands.moveSection(1)).toBe(false);
    editor.destroy();
  });

  it('removes one and adds it back blank, with the ids of the template', () => {
    const editor = open();
    const before = editor.getJSON();
    inside(editor, 'Course');
    editor.commands.removeSection();
    expect(idsOf(editor)).toEqual(['title', 'b', 'b1', 'c', 'c1']);
    expect(editor.commands.addSection('b')).toBe(false);
    editor.commands.addSection('a');
    expect(idsOf(editor)).toEqual(idsOf({ getJSON: () => TEMPLATE }));
    expect(toDocumentText(editor.getJSON())).toContain('Course\n***');
    editor.commands.undo();
    editor.commands.undo();
    expect(editor.getJSON()).toEqual(before);
    editor.destroy();
  });

  it.each([
    ['its heading and line', ['Course', 'Fell at home.'], []],
    ['the line and then the heading', ['Course'], ['a1']],
    ['the heading and then the line', ['Fell at home.'], ['a']],
  ])('adds one back after %s was emptied by hand, in the place of what is left', (_name, emptied, removed) => {
    const editor = open();
    removed.forEach(id => editor.state.doc.forEach((node, pos) => {
      if (node.attrs.blockId === id) editor.view.dispatch(editor.state.tr.delete(pos, pos + node.nodeSize));
    }));
    emptied.forEach(text => {
      const { $from } = editor.state.doc.resolve(caretAfter(editor, text)).blockRange();
      editor.view.dispatch(editor.state.tr.delete($from.start(1), $from.end(1)));
    });
    const before = editor.getJSON();
    expect(sectionMenu(editor).missing.map(section => section.id)).toEqual(['a']);
    editor.commands.addSection('a');
    expect(idsOf(editor)).toEqual(idsOf({ getJSON: () => TEMPLATE }));
    expect(toDocumentText(editor.getJSON())).toContain('Consult\n\nCourse\n***\n\nExam');
    expect(editor.state.selection.$from.parent.textContent).toBe('Course');
    expect(sectionMenu(editor).missing).toEqual([]);
    editor.commands.undo();
    expect(editor.getJSON()).toEqual(before);
    editor.destroy();
  });

  it('keeps the ids of one the note was opened without, also when another line had the same field', () => {
    const editor = createDocumentEditor({ content: doc(h(2, 'a', t('Course')), p('own', field('exam'))), template: TEMPLATE });
    editor.view.dispatch(editor.state.tr.delete(editor.state.doc.child(0).nodeSize, editor.state.doc.content.size));
    editor.commands.addSection('b');
    expect(idsOf(editor)).toEqual(['a', 'b', 'b1']);
    editor.destroy();
  });

  it('can remove every section, and the ids do not stay behind', () => {
    const editor = createDocumentEditor({ content: doc(h(2, 'a', t('Course')), p('a1', t('x'))), template: TEMPLATE });
    editor.commands.removeSection();
    expect(idsOf(editor)).not.toContain('a');
    expect(idsOf(editor)).not.toContain('a1');
    editor.commands.addSection('a');
    expect(idsOf(editor)).toEqual(expect.arrayContaining(['a', 'a1']));
    editor.destroy();
  });

  it('starts a new one after the section the cursor is in', () => {
    const editor = open();
    inside(editor, 'Course');
    editor.commands.newSection();
    expect(editor.getJSON().content.map(node => node.type).slice(3, 5)).toEqual(['heading', 'paragraph']);
    expect(idsOf(editor)[5]).toBe('b');
    expect(new Set(idsOf(editor)).size).toBe(9);
    expect(editor.state.selection.$from.parent.type.name).toBe('heading');
    editor.destroy();
  });
});

describe('opening content', () => {
  const unknown = {
    'a block': doc(p('b1', t('x')), { type: 'image', attrs: { src: 'x' } }),
    'a mark': doc(p('b1', { ...t('x'), marks: [{ type: 'link', attrs: { href: 'x' } }] })),
    'a nesting': doc(p('b1', p('b2', t('x')))),
  };

  it.each(Object.entries(unknown))('throws for %s it does not know, instead of showing an empty note', (_name, content) => {
    expect(() => createDocumentEditor({ content })).toThrow('Invalid JSON content');
    const editor = createDocumentEditor({ content: doc(p('b1', t('kept'))) });
    expect(() => editor.commands.setContent(content)).toThrow('Invalid JSON content');
    expect(editor.getText()).toBe('kept');
    editor.destroy();
  });

  it.each([['nothing', null], ['no blocks', doc()], ['an empty line', doc(p('b1'))]])('opens %s as an empty document', (_name, content) => {
    const editor = createDocumentEditor({ content });
    expect(editor.getJSON().content.map(node => node.type)).toEqual(['paragraph']);
    editor.destroy();
  });

  it('turns a newline inside text into a line break', () => {
    const editor = createDocumentEditor({ content: doc(p('b1', t('a\nb'))) });
    expect(editor.getJSON().content[0].content.map(node => node.type)).toEqual(['text', 'hardBreak', 'text']);
    editor.destroy();
  });

  it('reads pasted HTML with a broken source', () => {
    const editor = createDocumentEditor({ content: '<p><span data-variable-key="x" data-variable-source="{bad">v</span></p>' });
    expect(editor.getText()).toBe('v');
    editor.destroy();
  });
});
