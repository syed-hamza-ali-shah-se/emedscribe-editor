import { VueNodeViewRenderer } from '@tiptap/vue-3';
import { VariableNode } from '../schema/VariableNode.js';
import VariableChipView from '../views/VariableChipView.vue';
import FieldInputView from './FieldInputView.vue';

export const FIELD_KINDS = ['text', 'select', 'multiselect', 'checkbox', 'date'];
const INPUT_KINDS = new Set(['checkbox', 'date']);

/** The variable node with checkboxes, dates, formatting inside values and an instruction for the AI. */
export const DocumentVariable = VariableNode.extend({
  marks: '_',

  addOptions() {
    return { kinds: FIELD_KINDS, instructions: true };
  },

  addAttributes() {
    return {
      ...this.parent?.(),
      instruction: {
        default: null,
        parseHTML: el => el.getAttribute('data-variable-instruction'),
        renderHTML: attrs => (attrs.instruction ? { 'data-variable-instruction': attrs.instruction } : {}),
      },
      source: {
        default: null,
        parseHTML: el => JSON.parse(el.getAttribute('data-variable-source') || 'null'),
        renderHTML: attrs => (attrs.source ? { 'data-variable-source': JSON.stringify(attrs.source) } : {}),
      },
    };
  },

  addNodeView() {
    const parent = this.parent?.();
    return props =>
      INPUT_KINDS.has(props.node.attrs.kind) ? VueNodeViewRenderer(FieldInputView)(props) : parent(props);
  },
});

export const DocumentTemplateVariable = DocumentVariable.extend({
  atom: true,

  addNodeView() {
    return VueNodeViewRenderer(VariableChipView);
  },
});
