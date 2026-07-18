import { describe, it, expect } from 'vitest';
import {
  formatVariableDisplay,
  parseVariableValue,
  composeVariableValue,
} from '../src/core/values.js';
import {
  clone,
  inlineText,
  textToInline,
  normalizeNewlines,
  extractVariables,
  extractVariableKeys,
} from '../src/core/doc.js';
import { instantiate } from '../src/core/instantiate.js';
import { mergeFollowup } from '../src/core/merge.js';
import { extractValues } from '../src/core/extract.js';
import { toPlainText, toClipboardHtml } from '../src/core/serialize.js';
import { doc, p, t, b, br, v } from './helpers.js';

describe('doc helpers', () => {
  it('clone deep-copies documents wrapped in a Proxy (Vue reactive)', () => {
    // structuredClone throws DataCloneError on proxies; consumers hand us
    // content_json straight out of reactive stores, so clone must survive it.
    const wrap = value => typeof value === 'object' && value !== null
      ? new Proxy(value, { get: (t2, k) => wrap(t2[k]) })
      : value;
    const source = doc(p('b1', t('Hello '), v('name', {}, 'World')));
    const copy = clone(wrap(source));
    expect(copy).toEqual(source);
    copy.content[0].attrs.blockId = 'changed';
    expect(source.content[0].attrs.blockId).toBe('b1');
  });

  it('normalizeNewlines expands literal \\n text nodes into hardBreak runs', () => {
    const input = doc(p('b1',
      { type: 'text', text: 'bold\nrun', marks: [{ type: 'bold' }] },
      v('vitals', {}, ''),
    ));
    input.content[0].content[1].content = [{ type: 'text', text: 'BP: 120\n- Temp: 98' }];

    const out = normalizeNewlines(input);
    const [para] = out.content;
    expect(para.content.slice(0, 3)).toEqual([
      { type: 'text', text: 'bold', marks: [{ type: 'bold' }] },
      { type: 'hardBreak' },
      { type: 'text', text: 'run', marks: [{ type: 'bold' }] },
    ]);
    expect(para.content[3].content).toEqual([
      { type: 'text', text: 'BP: 120' },
      { type: 'hardBreak' },
      { type: 'text', text: '- Temp: 98' },
    ]);
    // untouched input, idempotent output
    expect(input.content[0].content[0].text).toBe('bold\nrun');
    expect(normalizeNewlines(out)).toEqual(out);
  });

  it('instantiate renders multi-line values as hardBreak runs', () => {
    const template = doc(p('b1', v('vitals')));
    const note = instantiate(template, { vitals: 'BP: 120\n- Temp: 98' });
    expect(note.content[0].content[0].content).toEqual([
      { type: 'text', text: 'BP: 120' },
      { type: 'hardBreak' },
      { type: 'text', text: '- Temp: 98' },
    ]);
    // round-trip: extraction sees the newline again
    expect(inlineText(note.content[0].content[0])).toBe('BP: 120\n- Temp: 98');
  });

  it('dropdowns preselect their first option when value and default are empty', () => {
    const template = doc(p('b1',
      v('risk', { options: ['High', 'Moderate', '***'] }),
      t(' / '),
      v('resp', { options: ['Room air', 'O2 via NC'] }),
      t(' / '),
      v('allergies', { default: 'NKDA' }),
    ));
    const note = instantiate(template, { resp: 'O2 via NC' });
    const [riskNode, , respNode, , allergiesNode] = note.content[0].content;
    expect(inlineText(riskNode)).toBe('High');       // first option preselected
    expect(inlineText(respNode)).toBe('O2 via NC');  // explicit value wins
    expect(inlineText(allergiesNode)).toBe('NKDA');  // default wins over options fallback

    // Follow-up refresh of a regenerated key behaves the same
    const snapshot = clone(template);
    const followup = clone(template);
    const merged = mergeFollowup(note, snapshot, followup, {}, ['risk']);
    expect(inlineText(merged.content[0].content[0])).toBe('High');
  });

  it('toClipboardHtml emits highlights as inline background-color', () => {
    const d = doc(p('b1',
      { type: 'text', text: 'flagged', marks: [{ type: 'highlight' }] },
      t(' plain'),
      { type: 'text', text: 'both', marks: [{ type: 'bold' }, { type: 'highlight' }] },
    ));
    const html = toClipboardHtml(d);
    expect(html).toContain('<span style="background-color:#ffff00">flagged</span>');
    expect(html).toContain('<span style="background-color:#ffff00"><b>both</b></span>');
    expect(toPlainText(d)).toBe('flagged plainboth');
  });
});

describe('values helpers', () => {
  it('formatVariableDisplay falls back to default when empty', () => {
    expect(formatVariableDisplay('', 'NKDA')).toBe('NKDA');
    expect(formatVariableDisplay('   ', 'NKDA')).toBe('NKDA');
    expect(formatVariableDisplay('shellfish', 'NKDA')).toBe('shellfish');
    expect(formatVariableDisplay(undefined, undefined)).toBe('');
  });

  it('formatVariableDisplay replaces "not in records" with the default', () => {
    expect(formatVariableDisplay('Not in Records', 'NKDA')).toBe('NKDA');
    expect(formatVariableDisplay('BP not in records today', '120/80'))
      .toBe('BP 120/80 today');
  });

  it('parse/compose round-trip selected options and custom text', () => {
    const options = ['Normal BM', 'Diarrhea', 'Constipation'];
    const parsed = parseVariableValue('Diarrhea, mild cramping', options);
    expect(parsed.selected).toEqual(['Diarrhea']);
    expect(parsed.custom).toBe('mild cramping');
    expect(composeVariableValue(parsed.selected, parsed.custom, options))
      .toBe('Diarrhea, mild cramping');
  });

  it('compose keeps template option order and drops empties', () => {
    const options = ['A', 'B', 'C'];
    expect(composeVariableValue(['C', 'A'], '', options)).toBe('A, C');
    expect(composeVariableValue([], '', options)).toBe('');
  });
});

describe('instantiate + extractValues', () => {
  const template = doc(
    p('b1', b('ALLERGIES: '), v('allergies', { default: 'NKDA' })),
    p('b2', t('BM: '), v('bowel', { options: ['Normal BM', 'Diarrhea'], default: 'Normal BM' })),
    p('b3', t('HPI: '), v('hpi'))
  );

  it('fills variables from values with default fallback', () => {
    const note = instantiate(template, { hpi: 'Feels well.' });
    const values = extractValues(note);
    expect(values).toEqual({
      allergies: 'NKDA',       // empty -> default
      bowel: 'Normal BM',      // empty -> default
      hpi: 'Feels well.',
    });
  });

  it('round-trips: extract(instantiate(t, v)) preserves provided values', () => {
    const provided = { allergies: 'shellfish', bowel: 'Diarrhea, cramping', hpi: 'Tired.' };
    expect(extractValues(instantiate(template, provided))).toEqual(provided);
  });

  it('preserves blockIds and assigns missing ones', () => {
    const withMissing = doc(p(null, t('x')), p('keep', t('y')));
    const note = instantiate(withMissing, {});
    expect(note.content[0].attrs.blockId).toBeTruthy();
    expect(note.content[1].attrs.blockId).toBe('keep');
  });

  it('first non-empty occurrence wins for duplicate keys', () => {
    const dupes = doc(
      p('b1', v('x', {}, '')),
      p('b2', v('x', {}, 'second')),
      p('b3', v('x', {}, 'third'))
    );
    expect(extractValues(dupes).x).toBe('second');
  });

  it('reports previously-present deleted keys as empty string, never __static_*', () => {
    const note = doc(p('b1', v('kept', {}, 'v')));
    const values = extractValues(note, ['kept', 'deleted', '__static_abc']);
    expect(values).toEqual({ kept: 'v', deleted: '' });
  });
});

describe('serializers', () => {
  const note = doc(
    p('b1', b('ALLERGIES:'), t(' '), v('allergies', { default: 'NKDA' })),
    p('b2', t('a < b'), br(), t('x & y'))
  );

  it('toPlainText joins blocks with \\n, defaults empty variables, keeps raw chars', () => {
    expect(toPlainText(note)).toBe('ALLERGIES: NKDA\na < b\nx & y');
  });

  it('toPlainText renders multi-line variable values verbatim', () => {
    const labs = doc(p('b1', t('LABS: '), v('labs', {}, 'WBC 9\nHGB 13')));
    expect(toPlainText(labs)).toBe('LABS: WBC 9\nHGB 13');
  });

  it('toClipboardHtml escapes, bolds and <br>s', () => {
    expect(toClipboardHtml(note)).toBe(
      '<div style="font-family:Georgia,serif">' +
      '<b>ALLERGIES:</b> NKDA<br>a &lt; b<br>x &amp; y' +
      '</div>'
    );
  });

  it('empty paragraphs become blank lines', () => {
    const gaps = doc(p('b1', t('one')), p('b2'), p('b3', t('two')));
    expect(toPlainText(gaps)).toBe('one\n\ntwo');
    expect(toClipboardHtml(gaps)).toContain('one<br><br>two');
  });
});

describe('misc doc utilities', () => {
  it('inlineText flattens nested content with hardBreaks', () => {
    expect(inlineText(p('x', t('a'), br(), v('k', {}, 'b')))).toBe('a\nb');
  });

  it('textToInline splits on newlines into hardBreaks', () => {
    expect(textToInline('a\nb')).toEqual([t('a'), br(), t('b')]);
    expect(textToInline('')).toEqual([]);
  });

  it('extractVariableKeys dedupes in document order', () => {
    const d = doc(p('1', v('b'), v('a')), p('2', v('b')));
    expect(extractVariableKeys(d)).toEqual(['b', 'a']);
  });
});
