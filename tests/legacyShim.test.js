import { describe, it, expect } from 'vitest';
import {
  legacyStaticHash,
  parseLegacyTemplate,
  hasLegacyStaticEdits,
  stripLegacyStaticKeys,
  instantiateLegacy,
} from '../src/core/legacyShim.js';
import { templateTextToDoc } from '../src/core/doc.js';
import { extractValues } from '../src/core/extract.js';
import { toPlainText } from '../src/core/serialize.js';

const TEMPLATE_TEXT =
  "**CHIEF COMPLAINT**\n{{ cc }}\nPlan reviewed with staff.\nBM: {{ bowel | 'Normal BM||Diarrhea' }}";

describe('legacyStaticHash', () => {
  it('is the exact legacy generateHash (32-bit, base36, __static_ prefix)', () => {
    // Reference values computed with the original noteEditorStore.js function.
    expect(legacyStaticHash('abc')).toBe(`__static_${Math.abs(96354).toString(36)}`);
    expect(legacyStaticHash('')).toBe('__static_0');
    // stability: same input -> same key
    expect(legacyStaticHash('START_x')).toBe(legacyStaticHash('START_x'));
  });
});

describe('parseLegacyTemplate', () => {
  it('splits statics and variables with legacy hash keys and raw sources', () => {
    const parts = parseLegacyTemplate(TEMPLATE_TEXT);
    expect(parts.map(part => part.type))
      .toEqual(['static', 'variable', 'static', 'variable']);

    const [head, cc, middle, bowel] = parts;
    expect(head.key).toBe(legacyStaticHash('START_**CHIEF COMPLAINT**\n'));
    expect(cc.key).toBe('cc');
    expect(cc.raw).toBe('{{ cc }}');
    expect(middle.key).toBe(legacyStaticHash('cc_\nPlan reviewed with staff.\nBM: '));
    expect(bowel.options).toEqual(['Normal BM', 'Diarrhea']);
    expect(bowel.default).toBe('Normal BM');
  });
});

describe('static-key utilities', () => {
  it('detects and strips __static_* keys', () => {
    const values = { cc: 'cough', __static_abc: 'edited' };
    expect(hasLegacyStaticEdits(values)).toBe(true);
    expect(hasLegacyStaticEdits({ cc: 'cough' })).toBe(false);
    expect(stripLegacyStaticKeys(values)).toEqual({ cc: 'cough' });
  });
});

describe('instantiateLegacy', () => {
  const templateDoc = templateTextToDoc(TEMPLATE_TEXT);

  it('without static edits it is a plain instantiation of the template doc', () => {
    const note = instantiateLegacy(templateDoc, TEMPLATE_TEXT, { cc: 'cough' });
    expect(extractValues(note)).toEqual({ cc: 'cough', bowel: 'Normal BM' });
    expect(note.content.map(block => block.attrs.blockId))
      .toEqual(templateDoc.content.map(block => block.attrs.blockId));
  });

  it('replays a __static_* edit onto the rebuilt document', () => {
    const middleKey = legacyStaticHash('cc_\nPlan reviewed with staff.\nBM: ');
    const note = instantiateLegacy(templateDoc, TEMPLATE_TEXT, {
      cc: 'cough',
      bowel: 'Diarrhea',
      [middleKey]: '\nPlan updated per family meeting.\nBM: ',
    });

    const text = toPlainText(note);
    expect(text).toContain('Plan updated per family meeting.');
    expect(text).not.toContain('Plan reviewed with staff.');
    expect(extractValues(note)).toEqual({ cc: 'cough', bowel: 'Diarrhea' });
  });

  it('unedited blocks keep the server template blockIds (matchBlockIds alignment)', () => {
    const middleKey = legacyStaticHash('cc_\nPlan reviewed with staff.\nBM: ');
    const note = instantiateLegacy(templateDoc, TEMPLATE_TEXT, {
      [middleKey]: '\nEDITED LINE\nBM: ',
    });

    // First block ("**CHIEF COMPLAINT**") was untouched -> same id as template.
    expect(note.content[0].attrs.blockId).toBe(templateDoc.content[0].attrs.blockId);
    // Second block ({{ cc }}) untouched -> same id.
    expect(note.content[1].attrs.blockId).toBe(templateDoc.content[1].attrs.blockId);
    // The edited middle line got a fresh id (content no longer matches).
    const templateIds = new Set(templateDoc.content.map(block => block.attrs.blockId));
    const editedBlock = note.content.find(block =>
      (block.content || []).some(node => node.type === 'text' && node.text === 'EDITED LINE')
    );
    expect(editedBlock).toBeTruthy();
    expect(templateIds.has(editedBlock.attrs.blockId)).toBe(false);
  });

  it('never leaks __static_* keys into extracted values', () => {
    const note = instantiateLegacy(templateDoc, TEMPLATE_TEXT, {
      cc: 'cough',
      __static_zzz: 'whatever',
    });
    const keys = Object.keys(extractValues(note));
    expect(keys.every(key => !key.startsWith('__static_'))).toBe(true);
  });
});
