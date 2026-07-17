// The `variable` inline node — the heart of the design (§2.3).
//
// kind: 'text'                 -> highlighted inline span, content editable
//                                 in place (plain node view with contentDOM).
// kind: 'select'/'multiselect' -> Vue node view rendering the picker popover;
//                                 the committed value is written into the
//                                 node's text content so serialization needs
//                                 no special casing.

import { Node, mergeAttributes } from '@tiptap/core';
import { VueNodeViewRenderer } from '@tiptap/vue-3';
import VariablePickerView from '../views/VariablePickerView.vue';

const PICKER_KINDS = new Set(['select', 'multiselect']);

export const VariableNode = Node.create({
  name: 'variable',
  group: 'inline',
  inline: true,
  content: 'text*',
  marks: '',
  selectable: true,

  addAttributes() {
    return {
      key: {
        default: null,
        parseHTML: el => el.getAttribute('data-variable-key'),
        renderHTML: attrs => ({ 'data-variable-key': attrs.key ?? '' }),
      },
      kind: {
        default: 'text',
        parseHTML: el => el.getAttribute('data-variable-kind') || 'text',
        renderHTML: attrs => ({ 'data-variable-kind': attrs.kind || 'text' }),
      },
      options: {
        default: [],
        parseHTML: el => {
          try {
            return JSON.parse(el.getAttribute('data-variable-options') || '[]');
          } catch {
            return [];
          }
        },
        renderHTML: attrs =>
          attrs.options && attrs.options.length
            ? { 'data-variable-options': JSON.stringify(attrs.options) }
            : {},
      },
      default: {
        default: '',
        parseHTML: el => el.getAttribute('data-variable-default') || '',
        renderHTML: attrs =>
          attrs.default ? { 'data-variable-default': attrs.default } : {},
      },
      label: {
        default: null,
        parseHTML: el => el.getAttribute('data-variable-label'),
        renderHTML: attrs =>
          attrs.label ? { 'data-variable-label': attrs.label } : {},
      },
    };
  },

  parseHTML() {
    return [{ tag: 'span[data-variable-key]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ['span', mergeAttributes({ class: 'emeds-variable' }, HTMLAttributes), 0];
  },

  addNodeView() {
    return props => {
      if (PICKER_KINDS.has(props.node.attrs.kind)) {
        return VueNodeViewRenderer(VariablePickerView)(props);
      }
      // text kind: a plain span that IS the content DOM — the caret flows into
      // it naturally and the value is edited like any other document text.
      const dom = document.createElement('span');
      dom.classList.add('emeds-variable', 'emeds-variable-text');
      dom.setAttribute('data-variable-key', props.node.attrs.key ?? '');
      if (props.node.attrs.label) dom.title = props.node.attrs.label;
      return { dom, contentDOM: dom };
    };
  },
});
