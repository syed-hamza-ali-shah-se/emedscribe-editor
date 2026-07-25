// Pure-JSON core: no ProseMirror/TipTap/Vue imports. Safe to use from tests,
// background workers, or any non-editor context.

export {
  formatVariableDisplay,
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

// Document *construction* — instantiate and the follow-up carry-forward merge —
// lives in the backend (emedscribe-backend/src/service/note_document.py). Notes
// arrive built; templates are previewed through POST /templates/preview.
export { extractValues } from './extract.js';
export { toPlainText, toClipboardHtml } from './serialize.js';
