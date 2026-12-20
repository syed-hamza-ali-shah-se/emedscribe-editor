import { Editor } from '@tiptap/vue-3';
import StarterKit from '@tiptap/starter-kit';
import Underline from '@tiptap/extension-underline';
import TextAlign from '@tiptap/extension-text-align';
import TextStyle from '@tiptap/extension-text-style';
import Color from '@tiptap/extension-color';
import FontFamily from '@tiptap/extension-font-family';
import Table from '@tiptap/extension-table';
import TableRow from '@tiptap/extension-table-row';
import TableHeader from '@tiptap/extension-table-header';
import TableCell from '@tiptap/extension-table-cell';
import { BlockIdExtension } from '../schema/BlockIdExtension.js';
import { TabNavigation } from '../plugins/tabNavigation.js';
import { DotPhrases } from '../plugins/dotPhrases.js';
import { VariableInsert } from '../plugins/variableInsert.js';
import { DocumentHighlight, FontSize, SourceMark } from './marks.js';
import { BlankHighlight, SourceGuard } from './plugins.js';
import { DocumentTemplateVariable, DocumentVariable } from './DocumentVariable.js';

const BLOCKS = ['paragraph', 'heading', 'bulletList', 'orderedList', 'table', 'horizontalRule'];

const DocumentBlockId = BlockIdExtension.extend({
  addGlobalAttributes() {
    return this.parent().map(group => ({ ...group, types: BLOCKS }));
  },
});

export function documentExtensions({ mode = 'note', phrases = () => [], variables = () => [] } = {}) {
  const isTemplate = mode === 'template';
  return [
    StarterKit.configure({ heading: { levels: [1, 2, 3] }, blockquote: false, codeBlock: false, code: false }),
    Underline,
    TextStyle,
    Color,
    FontFamily,
    FontSize,
    DocumentHighlight,
    TextAlign.configure({ types: ['paragraph', 'heading'] }),
    Table.configure({ resizable: true }),
    TableRow,
    TableHeader,
    TableCell,
    SourceMark,
    SourceGuard,
    BlankHighlight,
    isTemplate ? DocumentTemplateVariable : DocumentVariable,
    DocumentBlockId,
    ...(isTemplate ? [VariableInsert.configure({ variables })] : [TabNavigation, DotPhrases.configure({ phrases })]),
  ];
}

/** A Word-like editor. `mode` is 'note', where fields hold values, or 'template', where they are set up. */
export function createDocumentEditor({ mode, phrases, variables, ...editorOptions } = {}) {
  return new Editor({ extensions: documentExtensions({ mode, phrases, variables }), ...editorOptions });
}
