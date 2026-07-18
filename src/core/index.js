// Pure-JSON core: no ProseMirror/TipTap/Vue imports. Safe to use from tests,
// background workers, or any non-editor context.

export {
  formatVariableDisplay,
  initialVariableFill,
  parseVariableValue,
  composeVariableValue,
} from './values.js';

export {
  newBlockId,
  clone,
  walk,
  blocksOf,
  blockIdOf,
  inlineText,
  textToInline,
  normalizeNewlines,
  extractVariables,
  extractVariableKeys,
} from './doc.js';

export { instantiate } from './instantiate.js';
export { extractValues } from './extract.js';
export { mergeFollowup } from './merge.js';
export { toPlainText, toClipboardHtml } from './serialize.js';
