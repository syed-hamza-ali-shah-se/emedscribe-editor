// Variable value helpers — pure string logic shared by the node views, the
// instantiate/extract/merge functions, and the consuming apps.
// Ported verbatim from the extension's noteEditorStore.js so behavior is
// identical to the legacy renderer.

// Display rule for a variable value: empty -> default, and any literal
// "not in records" phrase is replaced by the default.
export function formatVariableDisplay(raw, defaultValue) {
  const value = raw || '';
  if (!value.trim()) return defaultValue || '';
  return value.toLowerCase().includes('not in records')
    ? value.replace(/not in records/ig, defaultValue || '')
    : value;
}

// Fill text for a variable node when a document is (re)built:
// value -> default -> first dropdown option. The options fallback is what
// makes dropdowns open with their first option preselected instead of empty.
export function initialVariableFill(raw, attrs = {}) {
  const display = formatVariableDisplay(raw, attrs.default);
  if (display) return display;
  const options = attrs.options || [];
  return options.length ? options[0] : '';
}

// A multi-option variable's value is stored as a single ", "-joined string.
// Split it back into the options it contains (in template-defined order) plus
// whatever free text remains. Tokens that match no option (including options
// that themselves contain ", ") are treated as custom text.
export function parseVariableValue(raw, options) {
  const value = (raw || '').trim();
  if (!value) return { selected: [], custom: '' };
  const tokens = value.split(', ').map(t => t.trim());
  const selected = (options || []).filter(opt => tokens.includes(opt));
  const custom = tokens.filter(t => !selected.includes(t)).join(', ');
  return { selected, custom };
}

// Inverse of parseVariableValue: selected options in template order first,
// custom text last. Everything empty -> '' so the empty->default fallback
// still applies.
export function composeVariableValue(selected, custom, options) {
  const orderedSelected = (options || []).filter(opt => selected.includes(opt));
  return [...orderedSelected, (custom || '').trim()].filter(Boolean).join(', ');
}
