// Variable value helpers — pure string logic for the node views.

// Display rule for a variable value: empty -> default, and any literal
// "not in records" phrase is replaced by the default. The variable picker
// applies this live as the user works a dropdown, which is why it stays here;
// the same rule runs server-side in note_document.py's _variable_text when a
// document is built. Change one, change the other.
export function formatVariableDisplay(raw, defaultValue) {
  const value = raw || '';
  if (!value.trim()) return defaultValue || '';
  return value.toLowerCase().includes('not in records')
    ? value.replace(/not in records/ig, defaultValue || '')
    : value;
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
