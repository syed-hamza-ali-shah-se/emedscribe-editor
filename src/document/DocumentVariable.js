import { Fragment } from '@tiptap/pm/model';
import { NodeSelection, Plugin, PluginKey, TextSelection } from '@tiptap/pm/state';
import { VueNodeViewRenderer } from '@tiptap/vue-3';
import { VariableNode } from '../schema/VariableNode.js';
import VariableChipView from '../views/VariableChipView.vue';
import VariablePickerView from '../views/VariablePickerView.vue';
import FieldInputView from './FieldInputView.vue';
import { BLANK } from './values.js';

export const FIELD_KINDS = ['text', 'select', 'multiselect', 'checkbox', 'date'];
/** What a follow-up does with a field. Not set: the server decides. */
export const FOLLOWUP_RULES = ['update', 'keep', 'ask'];
const FOLLOWUP_LABELS = { update: 'Update', keep: 'Keep', ask: 'Ask again' };
const VIEWS = {
  select: VariablePickerView,
  multiselect: VariablePickerView,
  checkbox: FieldInputView,
  date: FieldInputView,
};

function parseSource(value) {
  try {
    return JSON.parse(value || 'null');
  } catch {
    return null;
  }
}

/** Enter or Space on a selected dropdown, checkbox or date does what a click does. */
function openSelected({ state, view }) {
  const { selection } = state;
  if (!(selection instanceof NodeSelection) || selection.node.type.name !== 'variable') return false;
  if (!view.editable || (selection.node.attrs.kind === 'text' && !selection.node.type.spec.atom)) return false;
  view.nodeDOM(selection.from)?.click();
  return true;
}

/** A checkbox stays selected, so Space can change it again. What is typed next goes after it, not over it. */
function typeAfterCheckbox(view, _from, _to, text) {
  const { node, to } = view.state.selection;
  if (node?.attrs.kind !== 'checkbox' || node.type.spec.atom) return false;
  const tr = view.state.tr.insertText(text, to);
  view.dispatch(tr.setSelection(TextSelection.create(tr.doc, to + text.length)));
  return true;
}

/** The variable node with checkboxes, dates, formatting inside values and a source. */
export const DocumentVariable = VariableNode.extend({
  marks: '_',

  addOptions() {
    // Every dropdown takes several choices, so one is offered; a field that is 'multiselect' still shows as it is.
    return {
      kinds: FIELD_KINDS.filter(kind => kind !== 'multiselect'),
      kindLabels: { select: 'Dropdown' },
      blank: BLANK,
      followupRules: FOLLOWUP_LABELS,
    };
  },

  // The three below default to undefined, which a saved document leaves out: a document without them saves as it was.
  addAttributes() {
    return {
      ...this.parent?.(),
      source: {
        default: null,
        parseHTML: el => parseSource(el.getAttribute('data-variable-source')),
        renderHTML: attrs => (attrs.source ? { 'data-variable-source': JSON.stringify(attrs.source) } : {}),
      },
      followup: {
        default: undefined,
        parseHTML: el => (FOLLOWUP_RULES.includes(el.getAttribute('data-variable-followup')) ? el.getAttribute('data-variable-followup') : null),
        renderHTML: attrs => (attrs.followup ? { 'data-variable-followup': attrs.followup } : {}),
      },
      // Never copied out: the last visit's answer of an Ask again field, and the doctor's request to the AI.
      previous: { default: undefined, rendered: false, parseHTML: () => null },
      request: { default: undefined, rendered: false, parseHTML: () => null },
    };
  },

  // Ctrl+C writes `***` into a blank field (see clipboard.js). Pasted back here, the field is blank again.
  parseHTML() {
    return [{ tag: 'span[data-variable-blank]', getContent: () => Fragment.empty }, ...this.parent()];
  },

  addKeyboardShortcuts() {
    const parent = this.parent();
    return {
      ...parent,
      Enter: props => openSelected(props.editor) || parent.Enter(props),
      Space: ({ editor }) => openSelected(editor),
    };
  },

  addProseMirrorPlugins() {
    return [
      ...this.parent(),
      new Plugin({ key: new PluginKey('typeAfterCheckbox'), props: { handleTextInput: typeAfterCheckbox } }),
    ];
  },

  addNodeView() {
    const textView = this.parent();
    return props => {
      const { key, kind } = props.node.attrs;
      if (!VIEWS[kind]) return textView(props);
      // Without this TipTap reuses the view for any other field, whatever its kind.
      const update = ({ newNode, updateProps }) => {
        if (newNode.type !== props.node.type || newNode.attrs.kind !== kind || newNode.attrs.key !== key) return false;
        updateProps();
        return true;
      };
      return VueNodeViewRenderer(VIEWS[kind], { update })(props);
    };
  },
});

export const DocumentTemplateVariable = DocumentVariable.extend({
  atom: true,

  addNodeView() {
    return VueNodeViewRenderer(VariableChipView);
  },
});
