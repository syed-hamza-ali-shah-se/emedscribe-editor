// Tiny JSON doc builders for tests.

export function doc(...blocks) {
  return { type: 'doc', content: blocks };
}

export function p(blockId, ...inline) {
  const block = { type: 'paragraph', attrs: { blockId } };
  if (inline.length) block.content = inline;
  return block;
}

export function t(text) {
  return { type: 'text', text };
}

export function b(text) {
  return { type: 'text', text, marks: [{ type: 'bold' }] };
}

export function br() {
  return { type: 'hardBreak' };
}

/** Layout steps with the `next` and `after_next` each one needs, worked out by running them on the list of block ids. */
export function guarded(ids, steps) {
  const order = [...ids];
  return steps.map((step, s) => {
    const names = (step.blocks || []).map(block => block.id);
    const from = order.indexOf(names[0]);
    const target = step.after ? order.indexOf(step.after.id) + 1 : 0;
    const follows = index => order[index] ?? null;
    const full = {
      ...(['move', 'remove'].includes(step.do) ? { next: follows(from + names.length) } : {}),
      ...(['move', 'insert'].includes(step.do) ? { after_next: follows(target) } : {}),
      ...step,
    };
    if (step.do === 'insert') order.splice(target, 0, ...(step.content || []).map((block, i) => block.attrs?.blockId ?? `new-${s}-${i}`));
    if (['move', 'remove'].includes(step.do) && from !== -1) order.splice(from, names.length);
    if (step.do === 'move' && from !== -1) order.splice(step.after ? order.indexOf(step.after.id) + 1 : 0, 0, ...names);
    return full;
  });
}

export function v(key, attrs = {}, value = '') {
  return {
    type: 'variable',
    attrs: {
      key,
      kind: attrs.kind || (attrs.options && attrs.options.length > 1 ? 'multiselect' : 'text'),
      options: attrs.options || [],
      default: attrs.default || '',
      label: attrs.label ?? null,
    },
    content: value ? [{ type: 'text', text: value }] : [],
  };
}
