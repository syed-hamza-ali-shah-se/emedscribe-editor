// The `variable` inline node — the heart of the design (§2.3).
//
// kind: 'text'                 -> highlighted inline span, content editable
//                                 in place (plain node view with contentDOM).
// kind: 'select'/'multiselect' -> Vue node view rendering the picker popover;
//                                 the committed value is written into the
//                                 node's text content so serialization needs
//                                 no special casing.

import { Node, mergeAttributes } from '@tiptap/core';
import { TextSelection } from '@tiptap/pm/state';
import { VueNodeViewRenderer } from '@tiptap/vue-3';
import VariablePickerView from '../views/VariablePickerView.vue';

const PICKER_KINDS = new Set(['select', 'multiselect']);

export const VariableNode = Node.create({
  name: 'variable',
  group: 'inline',
  inline: true,
  // hardBreak is allowed so multi-line values (vitals, med lists) are real
  // line breaks instead of literal '\n' text, which DOM re-parsing collapses.
  content: '(text | hardBreak)*',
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

  addKeyboardShortcuts() {
    const insideVariable = editor => {
      const { $from } = editor.state.selection;
      for (let depth = $from.depth; depth > 0; depth--) {
        if ($from.node(depth).type.name === this.name) return true;
      }
      return false;
    };
    return {
      // Inside a variable, Enter means "new line in this value". The schema
      // forbids block splits here, so without this the key does nothing.
      Enter: ({ editor }) => {
        if (insideVariable(editor)) return editor.commands.setHardBreak();

        // Caret sitting just AFTER a text variable is visually "the end of
        // the value" — continue the value on a new line instead of splitting
        // the surrounding template paragraph.
        const { selection } = editor.state;
        const before = selection.$from.nodeBefore;
        if (
          selection.empty &&
          before?.type.name === this.name &&
          !PICKER_KINDS.has(before.attrs.kind)
        ) {
          const inside = selection.from - 1; // just inside the closing edge
          // tr.insert (not insertContentAt): replaceRange's depth fitting
          // can hoist the break out into the paragraph at this boundary.
          return editor.commands.command(({ tr, state }) => {
            tr.insert(inside, state.schema.nodes.hardBreak.create());
            tr.setSelection(TextSelection.create(tr.doc, inside + 1));
            return true;
          });
        }
        return false;
      },
    };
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
      if (props.node.attrs.default) {
        dom.setAttribute('data-variable-default', props.node.attrs.default);
      }
      if (props.node.attrs.label) dom.title = props.node.attrs.label;
      // An empty variable shows its default as a dimmed placeholder (via CSS)
      // — that IS what copy/save will emit for it (see serialize.js).
      const reflectEmpty = node =>
        dom.classList.toggle('is-empty', node.content.size === 0);
      reflectEmpty(props.node);
      return {
        dom,
        contentDOM: dom,
        update: node => {
          if (node.type !== props.node.type) return false;
          if (node.attrs.key !== props.node.attrs.key) return false;
          reflectEmpty(node);
          return true;
        },
      };
    };
  },
});
