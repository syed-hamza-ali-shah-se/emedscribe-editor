// @emedscribe/editor — public API. Everything the extension and the admin
// portal use comes through here (architecture doc §2.13).
//
// Pure-JSON helpers (no TipTap/Vue imports) are also available standalone via
// '@emedscribe/editor/core'.

export * from './core/index.js';

export { VariableNode } from './schema/VariableNode.js';
export { BlockIdExtension } from './schema/BlockIdExtension.js';
export { TabNavigation } from './plugins/tabNavigation.js';
export { DotPhrases, filterPhrases } from './plugins/dotPhrases.js';
export { createNoteEditor, noteEditorExtensions } from './createNoteEditor.js';
export { default as VariablePickerView } from './views/VariablePickerView.vue';
