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
import { TabNavigation } from '../plugins/tabNavigation.js';
import { DotPhrases } from '../plugins/dotPhrases.js';
import { VariableInsert } from '../plugins/variableInsert.js';
import { DocumentHighlight, FontSize, SourceMark } from './marks.js';
import { BlankHighlight, SourceFocus, SourceGuard } from './plugins.js';
import { DocumentBlockId } from './DocumentBlockId.js';
import { DocumentClipboard } from './clipboard.js';
import { SectionControls } from './SectionControls.js';
import { DocumentTemplateVariable, DocumentVariable } from './DocumentVariable.js';
import { FollowupFields } from './followup.js';
import { ChangePreview } from './preview.js';
import { BLANK } from './values.js';
import { normalizeNewlines } from '../core/doc.js';

export function documentExtensions({ mode = 'note', template = null, phrases = () => [], variables = () => [], requests = false } = {}) {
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
    SourceFocus,
    BlankHighlight,
    isTemplate ? DocumentTemplateVariable : DocumentVariable,
    DocumentBlockId,
    DocumentClipboard,
    SectionControls.configure({ template, requests: !isTemplate && requests }),
    ...(isTemplate
      ? [VariableInsert.configure({ variables, blank: BLANK })]
      : [TabNavigation.configure({ insideFields: true }), DotPhrases.configure({ phrases }), FollowupFields.configure({ requests }), ChangePreview]),
  ];
}

/**
 * A Word-like editor. `mode` is 'note', where fields hold values, or 'template', where they are set up. `template` is
 * the document a note was made from: its sections can be added back once they are removed. Throws when the content has
 * parts this editor doesn't know: TipTap would open an empty document, and saving that would lose the note. With
 * `requests`, a section the doctor starts in a note has a line to tell the AI what to write there.
 */
export function createDocumentEditor({ content = null, mode, template, phrases, variables, requests, ...editorOptions } = {}) {
  return new Editor({
    content: content?.content?.length === 0 ? null : normalizeNewlines(content), // the server's document without a template
    extensions: documentExtensions({ mode, template, phrases, variables, requests }),
    enableContentCheck: true,
    ...editorOptions,
  });
}
