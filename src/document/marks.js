import { Extension, Mark, mergeAttributes } from '@tiptap/core';
import { HighlightMark } from '../schema/HighlightMark.js';

export const DocumentHighlight = HighlightMark.extend({
  addAttributes() {
    return {
      color: {
        default: null,
        parseHTML: el => el.style?.backgroundColor || null,
        renderHTML: attrs => (attrs.color ? { style: `background-color: ${attrs.color}` } : {}),
      },
    };
  },
});

export const FontSize = Extension.create({
  name: 'fontSize',

  addGlobalAttributes() {
    return [
      {
        types: ['textStyle'],
        attributes: {
          fontSize: {
            default: null,
            parseHTML: el => el.style.fontSize || null,
            renderHTML: attrs => (attrs.fontSize ? { style: `font-size: ${attrs.fontSize}` } : {}),
          },
        },
      },
    ];
  },

  addCommands() {
    return {
      setFontSize: fontSize => ({ chain }) =>
        chain().setMark('textStyle', { fontSize: fontSize || null }).removeEmptyTextStyle().run(),
    };
  },
});

/** Where one statement inside a field came from. A field with a single source has it in its `source` attribute. */
export const SourceMark = Mark.create({
  name: 'source',
  inclusive: false,

  addAttributes() {
    return {
      id: {
        default: null,
        parseHTML: el => el.getAttribute('data-source-id'),
        renderHTML: attrs => ({ 'data-source-id': attrs.id }),
      },
      kind: {
        default: 'file',
        parseHTML: el => el.getAttribute('data-source-kind'),
        renderHTML: attrs => ({ 'data-source-kind': attrs.kind }),
      },
    };
  },

  parseHTML() {
    return [{ tag: 'span[data-source-id]' }, { tag: 'span[data-source-kind="doctor"]' }]; // the doctor's has no id
  },

  renderHTML({ HTMLAttributes }) {
    return ['span', mergeAttributes({ class: 'emeds-source' }, HTMLAttributes), 0];
  },
});
