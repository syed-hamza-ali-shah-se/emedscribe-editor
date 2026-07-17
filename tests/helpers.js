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
