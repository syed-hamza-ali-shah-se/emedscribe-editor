import { describe, it, expect } from 'vitest';
import { mergeFollowup } from '../src/core/merge.js';
import { instantiate } from '../src/core/instantiate.js';
import { extractValues } from '../src/core/extract.js';
import { toPlainText } from '../src/core/serialize.js';
import { clone } from '../src/core/doc.js';
import { doc, p, t, b, v } from './helpers.js';

// Fixtures modeled on the production INITIAL / FOLLOW_UP pair: shared body
// blocks (same blockIds via duplicate-template / migration matching), but
// DIFFERENT title lines with their own ids.

const initialTemplate = doc(
  p('title-initial', b('INITIAL NOTE')),
  p('b-allergies', t('ALLERGIES: '), v('allergies', { default: 'NKDA' })),
  p('b-pain', t('PAIN: '), v('pain', { default: 'denies pain' })),
  p('b-vitals', t('VITALS: '), v('vitals')),
);

const followupTemplate = doc(
  p('title-followup', b('FOLLOW UP NOTE')),
  p('b-allergies', t('ALLERGIES: '), v('allergies', { default: 'NKDA' })),
  p('b-pain', t('PAIN: '), v('pain', { default: 'denies pain' })),
  p('b-vitals', t('VITALS: '), v('vitals')),
  p('b-radiology', t('RADIOLOGY: '), v('radiology')),   // added to template later
);

const newValues = { vitals: 'BP 118/76 HR 72', radiology: 'CXR clear' };
const regeneratedKeys = ['vitals', 'radiology'];

function ids(mergedDoc) {
  return mergedDoc.content.map(block => block.attrs.blockId);
}

describe('mergeFollowup (template-centric three-way merge)', () => {
  it('carries user edits, refreshes regenerated keys, inserts template-new blocks', () => {
    const priorDoc = instantiate(initialTemplate, {
      allergies: 'shellfish',
      pain: '4/10 knee pain',
      vitals: 'BP 140/90',
    });

    const merged = mergeFollowup(priorDoc, initialTemplate, followupTemplate, newValues, regeneratedKeys);
    const values = extractValues(merged);

    expect(values.allergies).toBe('shellfish');        // user value carried
    expect(values.pain).toBe('4/10 knee pain');        // user value carried
    expect(values.vitals).toBe('BP 118/76 HR 72');     // regenerated -> refreshed
    expect(values.radiology).toBe('CXR clear');        // new block instantiated
    expect(ids(merged)).toEqual([
      'title-followup', 'b-allergies', 'b-pain', 'b-vitals', 'b-radiology',
    ]);
  });

  it('replaces the title line: follow-up title once, initial title gone', () => {
    const priorDoc = instantiate(initialTemplate, {});
    const merged = mergeFollowup(priorDoc, initialTemplate, followupTemplate, newValues, regeneratedKeys);
    const text = toPlainText(merged);
    expect(text).toContain('FOLLOW UP NOTE');
    expect(text).not.toContain('INITIAL NOTE');
    expect(ids(merged).filter(id => id.startsWith('title-'))).toEqual(['title-followup']);
  });

  it('a section the user deleted stays deleted', () => {
    const priorDoc = instantiate(initialTemplate, {});
    priorDoc.content = priorDoc.content.filter(block => block.attrs.blockId !== 'b-pain');

    const merged = mergeFollowup(priorDoc, initialTemplate, followupTemplate, newValues, regeneratedKeys);
    expect(ids(merged)).not.toContain('b-pain');
    expect(toPlainText(merged)).not.toContain('PAIN:');
    // ...but genuinely-new template blocks still appear
    expect(ids(merged)).toContain('b-radiology');
  });

  it('carries user-added blocks anchored after the nearest surviving block', () => {
    const priorDoc = instantiate(initialTemplate, {});
    const userBlock = p('user-added-1', t('Discussed goals of care with family.'));
    const allergyIdx = priorDoc.content.findIndex(bl => bl.attrs.blockId === 'b-allergies');
    priorDoc.content.splice(allergyIdx + 1, 0, userBlock);

    const merged = mergeFollowup(priorDoc, initialTemplate, followupTemplate, newValues, regeneratedKeys);
    const order = ids(merged);
    expect(order.indexOf('user-added-1')).toBe(order.indexOf('b-allergies') + 1);
    expect(toPlainText(merged)).toContain('Discussed goals of care with family.');
  });

  it('user-added blocks before any surviving block land at the top', () => {
    const priorDoc = instantiate(initialTemplate, {});
    priorDoc.content.unshift(p('user-top', t('Addendum first line')));

    const merged = mergeFollowup(priorDoc, initialTemplate, followupTemplate, newValues, regeneratedKeys);
    expect(ids(merged)[0]).toBe('user-top');
  });

  it('edited block content (including structural text edits) is carried verbatim', () => {
    const priorDoc = instantiate(initialTemplate, {});
    const painBlock = priorDoc.content.find(bl => bl.attrs.blockId === 'b-pain');
    painBlock.content = [t('Pain controlled on current regimen. '), v('pain', { default: 'denies pain' }, 'stable')];

    const merged = mergeFollowup(priorDoc, initialTemplate, followupTemplate, newValues, regeneratedKeys);
    expect(toPlainText(merged)).toContain('Pain controlled on current regimen. stable');
  });

  it('dropdown selections persist into the follow-up', () => {
    const withDropdown = doc(
      p('title-initial', b('INITIAL NOTE')),
      p('b-bm', t('BM: '), v('bowel', { options: ['Normal BM', 'Diarrhea'], default: 'Normal BM' })),
    );
    const followup = doc(
      p('title-followup', b('FOLLOW UP NOTE')),
      p('b-bm', t('BM: '), v('bowel', { options: ['Normal BM', 'Diarrhea'], default: 'Normal BM' })),
    );
    const priorDoc = instantiate(withDropdown, { bowel: 'Diarrhea, mild cramping' });
    const merged = mergeFollowup(priorDoc, withDropdown, followup, {}, []);
    expect(extractValues(merged).bowel).toBe('Diarrhea, mild cramping');
  });

  it('falls back to plain instantiation without priorDoc or priorSnapshot', () => {
    const expected = instantiate(followupTemplate, newValues);
    const noPrior = mergeFollowup(null, null, followupTemplate, newValues, regeneratedKeys);
    expect(extractValues(noPrior)).toEqual(extractValues(expected));
    expect(ids(noPrior)).toEqual(ids(expected));

    const noSnapshot = mergeFollowup(instantiate(initialTemplate, {}), null, followupTemplate, newValues, regeneratedKeys);
    expect(ids(noSnapshot)).toEqual(ids(expected));
  });

  it('falls back when the templates share no blockIds (unrelated templates)', () => {
    const unrelated = doc(p('z1', t('Something else '), v('other')));
    const priorDoc = instantiate(unrelated, { other: 'edited' });
    const merged = mergeFollowup(priorDoc, unrelated, followupTemplate, newValues, regeneratedKeys);
    expect(ids(merged)).toEqual(ids(instantiate(followupTemplate, newValues)));
    expect(toPlainText(merged)).not.toContain('edited');
  });

  it('does not mutate its inputs', () => {
    const priorDoc = instantiate(initialTemplate, { vitals: 'OLD' });
    const priorCopy = clone(priorDoc);
    const templateCopy = clone(followupTemplate);
    mergeFollowup(priorDoc, initialTemplate, followupTemplate, newValues, regeneratedKeys);
    expect(priorDoc).toEqual(priorCopy);
    expect(followupTemplate).toEqual(templateCopy);
  });
});
