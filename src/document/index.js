// @emedscribe/editor/document — the Word-like editor. Needs the @tiptap extension packages listed in package.json.

export { applyChanges, checkChanges, checkUndo, undoChanges } from './changes.js';
export { createDocumentEditor } from './createDocumentEditor.js';
export { FIELD_KINDS, FOLLOWUP_RULES } from './DocumentVariable.js';
export { fillFields } from './fill.js';
export { blocksText, placesAt } from './places.js';
export { goToBlank, selectSource, sourceAt } from './plugins.js';
export { previewChanges, showPreviewPart } from './preview.js';
export { missingSections, sectionsOf } from './sections.js';
export { toDocumentHtml, toDocumentText } from './output.js';
export { BLANK, CHECKED, UNCHECKED, countBlanks } from './values.js';
export { default as DocumentToolbar } from './DocumentToolbar.vue';
