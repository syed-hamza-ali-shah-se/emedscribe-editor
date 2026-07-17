import { describe, it, expect } from 'vitest';
import {
  formatVariableDisplay,
  parseVariableValue,
  composeVariableValue,
} from '../src/core/values.js';
import {
  templateTextToDoc,
  matchBlockIds,
  normalizeBlock,
  inlineText,
  textToInline,
  extractVariables,
  extractVariableKeys,
} from '../src/core/doc.js';
import { instantiate } from '../src/core/instantiate.js';
import { extractValues } from '../src/core/extract.js';
import { toPlainText, toClipboardHtml } from '../src/core/serialize.js';
import { doc, p, t, b, br, v } from './helpers.js';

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

describe('templateTextToDoc (mirror of backend converter)', () => {
  it('converts variables, options, bold and paragraph structure', () => {
    let n = 0;
    const ids = () => `id-${n++}`;
    const converted = templateTextToDoc(
      "**ALLERGIES:** {{ allergies | 'NKDA' }}\nBM: {{ bowel | 'Normal BM||Diarrhea' }}",
      ids
    );
    expect(converted.content).toHaveLength(2);
    const [line1, line2] = converted.content;
    expect(line1.attrs.blockId).toBe('id-0');
    expect(line1.content[0]).toEqual(b('ALLERGIES:'));
    expect(line1.content[2].type).toBe('variable');
    expect(line1.content[2].attrs).toMatchObject({
      key: 'allergies', kind: 'text', options: [], default: 'NKDA',
    });
    const bowel = line2.content.find(node => node.type === 'variable');
    expect(bowel.attrs).toMatchObject({
      key: 'bowel', kind: 'multiselect',
      options: ['Normal BM', 'Diarrhea'], default: 'Normal BM',
    });
  });

  it('unescapes \\\' inside defaults and every {{ }} becomes one variable node', () => {
    const text = "{{ a | 'it\\'s fine' }} and {{ b }} and {{ c | 'x||y||z' }}";
    const converted = templateTextToDoc(text);
    const variables = extractVariables(converted);
    expect(variables.map(x => x.key)).toEqual(['a', 'b', 'c']);
    expect(variables[0].default).toBe("it's fine");
    expect(variables[2].options).toEqual(['x', 'y', 'z']);
  });

  it('empty lines become empty paragraphs with blockIds', () => {
    const converted = templateTextToDoc('one\n\ntwo');
    expect(converted.content).toHaveLength(3);
    expect(converted.content[1].content).toBeUndefined();
    expect(converted.content.every(block => block.attrs.blockId)).toBe(true);
  });
});

describe('matchBlockIds', () => {
  it('aligns identical blocks and pairs repeats positionally', () => {
    const source = doc(
      p('s1', t('SUBJECTIVE:')),
      p('s2', t('---')),
      p('s3', t('---')),
      p('s4', t('unique to source'))
    );
    const target = doc(
      p('x1', t('---')),
      p('x2', t('SUBJECTIVE:')),
      p('x3', t('---')),
      p('x4', t('only in target'))
    );
    const matched = matchBlockIds(source, target);
    expect(matched.content.map(block => block.attrs.blockId))
      .toEqual(['s2', 's1', 's3', 'x4']);
  });

  it('normalizeBlock distinguishes bold, options and defaults', () => {
    expect(normalizeBlock(p('a', t('x')))).not.toBe(normalizeBlock(p('a', b('x'))));
    expect(normalizeBlock(p('a', v('k', { default: '1' }))))
      .not.toBe(normalizeBlock(p('a', v('k', { default: '2' }))));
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
