// @emedscribe/editor/document — the Word-like editor. Needs the @tiptap extension packages listed in package.json.

export { createDocumentEditor, documentExtensions } from './createDocumentEditor.js';
export { DocumentVariable, DocumentTemplateVariable, FIELD_KINDS } from './DocumentVariable.js';
export { DocumentHighlight, FontSize, SourceMark } from './marks.js';
export { BlankHighlight, SourceGuard } from './plugins.js';
export { goToBlank } from '../plugins/tabNavigation.js';
export { countBlanks, fillDocument } from './fill.js';
export { toDocumentHtml, toDocumentText } from './output.js';
export { BLANK, CHECKED, UNCHECKED } from './values.js';
export { default as DocumentToolbar } from './DocumentToolbar.vue';
