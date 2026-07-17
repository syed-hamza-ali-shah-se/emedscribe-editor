import { describe, it, expect } from 'vitest';
import { filterVariableItems, sanitizeVariableKey } from '../src/plugins/variableInsert.js';

describe('sanitizeVariableKey', () => {
  it('lowercases and replaces separators with underscores', () => {
    expect(sanitizeVariableKey('Chief Complaint')).toBe('chief_complaint');
    expect(sanitizeVariableKey('  BP-Reading (sys/dia) ')).toBe('bp_reading_sys_dia');
  });

  it('keeps already-valid keys untouched', () => {
    expect(sanitizeVariableKey('hospital_course')).toBe('hospital_course');
  });

  it('returns empty string for unusable input', () => {
    expect(sanitizeVariableKey('')).toBe('');
    expect(sanitizeVariableKey('---')).toBe('');
    expect(sanitizeVariableKey(null)).toBe('');
  });
});

describe('filterVariableItems', () => {
  const vars = [
    'chief_complaint',
    { key: 'vitals', label: 'Vital Signs' },
    { key: 'pain_level', kind: 'multiselect', options: ['None', 'Mild'], default: 'None' },
  ];

  it('lists everything plus the new-variable item on empty query', () => {
    const items = filterVariableItems(vars, '');
    expect(items.map(i => i.key)).toEqual([
      'chief_complaint', 'vitals', 'pain_level', 'new_variable',
    ]);
    expect(items.at(-1).isNew).toBe(true);
    expect(items.slice(0, -1).every(i => !i.isNew)).toBe(true);
  });

  it('matches against key and label, case-insensitive', () => {
    expect(filterVariableItems(vars, 'PAIN').map(i => i.key)).toEqual(['pain_level', 'pain']);
    expect(filterVariableItems(vars, 'signs').map(i => i.key)).toEqual(['vitals', 'signs']);
  });

  it('offers the sanitized query as the new-variable key', () => {
    const items = filterVariableItems(vars, 'Wound Care');
    const created = items.find(i => i.isNew);
    expect(created.key).toBe('wound_care');
  });

  it('suppresses the new-variable item when the query is an exact existing key', () => {
    const items = filterVariableItems(vars, 'vitals');
    expect(items.map(i => i.key)).toEqual(['vitals']);
    expect(items.some(i => i.isNew)).toBe(false);
  });

  it('normalizes string entries and preserves object metadata', () => {
    const items = filterVariableItems(vars, 'pain_level');
    expect(items[0]).toMatchObject({
      key: 'pain_level', kind: 'multiselect', options: ['None', 'Mild'], default: 'None',
    });
  });
});
