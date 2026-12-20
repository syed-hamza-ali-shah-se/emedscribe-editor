import { describe, it, expect } from 'vitest';
import { blankSection, missingSections, neighbourOf, placeFor, sectionAt, sectionsOf } from '../src/document/sections.js';
import { doc, p, t, v } from './helpers.js';

const h = (level, id) => ({ type: 'heading', attrs: { level, blockId: id }, content: [t(id)] });
const line = id => p(id, t(id));

// Title; Course; Function > Walking, Dressing; Plan
const TEMPLATE = doc(
  h(1, 'title'), line('intro'),
  h(2, 'course'), line('course1'),
  h(2, 'function'), line('function1'),
  h(3, 'walking'), line('walking1'),
  h(3, 'dressing'), line('dressing1'),
  h(2, 'plan'), line('plan1'),
);
const without = (...ids) => doc(...TEMPLATE.content.filter(block => !ids.includes(block.attrs.blockId)));
const find = (document, id) => sectionsOf(document).find(section => section.id === id);
const missingIds = document => missingSections(document, TEMPLATE).map(section => section.id);
const insert = (document, id) => {
  const content = [...document.content];
  content.splice(placeFor(document, TEMPLATE, id), 0, ...blankSection(TEMPLATE, id));
  return content.map(block => block.attrs.blockId);
};
const ALL = TEMPLATE.content.map(block => block.attrs.blockId);
const COURSE = ['course', 'course1'];
const WALKING = ['walking', 'walking1'];
const DRESSING = ['dressing', 'dressing1'];
const FUNCTION = ['function', 'function1', ...WALKING, ...DRESSING];
const PLAN = ['plan', 'plan1'];

describe('sectionsOf', () => {
  it('runs each section to the next heading of the same or a higher level, and leaves the title out', () => {
    expect(sectionsOf(TEMPLATE).map(({ id, index, end }) => [id, index, end])).toEqual([
      ['course', 2, 4], ['function', 4, 10], ['walking', 6, 8], ['dressing', 8, 10], ['plan', 10, 12],
    ]);
  });

  it('finds the innermost section at a block, and none in the intro', () => {
    expect(sectionAt(TEMPLATE, 7).id).toBe('walking');
    expect(sectionAt(TEMPLATE, 5).id).toBe('function');
    expect(sectionAt(TEMPLATE, 1)).toBeNull();
  });
});

describe('neighbourOf', () => {
  it.each([
    ['course', -1, undefined], ['course', 1, 'function'],
    ['function', -1, 'course'], ['function', 1, 'plan'],
    ['walking', -1, undefined], ['walking', 1, 'dressing'],
    ['dressing', 1, undefined], ['plan', 1, undefined],
  ])('%s moving %i changes places with %s', (id, direction, other) => {
    expect(neighbourOf(TEMPLATE, find(TEMPLATE, id), direction)?.id).toBe(other);
  });
});

describe('missingSections', () => {
  it('lists removed sections, the outer one only', () => {
    expect(missingIds(TEMPLATE)).toEqual([]);
    expect(missingIds(without(...COURSE, ...FUNCTION))).toEqual(['course', 'function']);
    expect(missingIds(without(...DRESSING))).toEqual(['dressing']);
  });

  it('does not list a section while one of its lines is left, also inside a list', () => {
    expect(missingIds(without('course'))).toEqual([]);
    const listed = doc(...without(...COURSE).content, {
      type: 'bulletList', attrs: { blockId: 'own' }, content: [{ type: 'listItem', content: [line('course1')] }],
    });
    expect(missingIds(listed)).toEqual([]);
  });

  it.each([['without text', undefined], ['with only spaces', [t('  ')]]])('lists a section of which only lines %s are left', (_name, content) => {
    const emptied = { type: 'heading', attrs: { level: 2, blockId: 'course' }, content };
    expect(missingIds(doc(...without(...COURSE).content, emptied, { ...p('course1'), content }))).toEqual(['course']);
  });

  it('does not list a section while one of its fields is left, also a blank one', () => {
    expect(missingIds(doc(...without(...COURSE).content, p('course1', v('x'))))).toEqual([]);
  });

  it('ignores a template without ids', () => {
    const bare = doc({ type: 'heading', attrs: { level: 2 }, content: [t('A')] });
    expect(missingSections(doc(p('x')), bare)).toEqual([]);
  });
});

describe('adding a section back', () => {
  it.each([
    ['course', COURSE], ['function', FUNCTION], ['walking', WALKING], ['dressing', DRESSING], ['plan', PLAN],
  ])('puts %s back in its place with its own ids', (id, ids) => {
    expect(insert(without(...ids), id)).toEqual(ALL);
  });

  it('restores the order whichever section comes back first', () => {
    const none = without(...COURSE, ...FUNCTION, ...PLAN);
    for (const order of [['plan', 'course', 'function'], ['function', 'plan', 'course'], ['course', 'function', 'plan']]) {
      let current = none;
      for (const id of order) {
        const ids = insert(current, id);
        current = doc(...ids.map(blockId => TEMPLATE.content.find(block => block.attrs.blockId === blockId)));
      }
      expect(current.content.map(block => block.attrs.blockId)).toEqual(ALL);
    }
  });

  it('keeps the doctor\'s own lines and sections with what they follow', () => {
    const note = doc(...without(...FUNCTION, ...PLAN).content, line('own line'), h(2, 'own'), line('own1'));
    expect(insert(note, 'function')).toEqual([
      'title', 'intro', ...COURSE, 'own line', ...FUNCTION, 'own', 'own1',
    ]);
  });

  it('follows its neighbour when that has moved', () => {
    const block = id => TEMPLATE.content.find(({ attrs }) => attrs.blockId === id);
    const moved = doc(...['title', 'intro', ...PLAN, ...COURSE].map(block));
    expect(insert(moved, 'function')).toEqual(['title', 'intro', ...PLAN, ...COURSE, ...FUNCTION]);
  });

  it('never puts a small section at the end inside a larger one', () => {
    const template = doc(h(3, 'small'), line('small1'), h(2, 'big'), line('big1'));
    expect(placeFor(doc(h(2, 'big'), line('big1')), template, 'small')).toBe(0);
  });

  it('empties the fields and leaves the template as it was', () => {
    const template = doc(h(2, 'a'), p('a1', t('Pain: '), v('pain', { default: '' }, 'old')));
    const before = structuredClone(template);
    const [, { content: [, field] }] = blankSection(template, 'a');
    expect(field.content).toEqual([]);
    expect(field.attrs.default).toBe('***');
    expect(template).toEqual(before);
  });
});
