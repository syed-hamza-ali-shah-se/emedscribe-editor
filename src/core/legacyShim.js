// One-time legacy-note shim (§2.5 "Legacy notes"): pre-rollout notes stored
// edits to static template text under synthetic `__static_<hash>` keys in
// updated_note. On first open of such a note we replay those edits onto the
// template, align blockIds with the server's template JSON, instantiate, and
// the __static_* keys are never written back.

import { templateTextToDoc, matchBlockIds, VARIABLE_RE } from './doc.js';
import { instantiate } from './instantiate.js';

/**
 * Deterministic key for a static run — byte-for-byte port of generateHash()
 * from the legacy noteEditorStore.js (32-bit JS string hash, base36).
 */
export function legacyStaticHash(str) {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    const char = str.charCodeAt(i);
    hash = ((hash << 5) - hash) + char;
    hash = hash & hash;
  }
  return `__static_${Math.abs(hash).toString(36)}`;
}

/**
 * Port of the legacy parsedTemplate computed: splits template text into
 * static runs (keyed by legacyStaticHash of `${prevVarKey}_${content}`) and
 * variable parts. `raw` keeps the exact matched `{{ ... }}` source so the
 * template can be reassembled faithfully.
 */
export function parseLegacyTemplate(content) {
  const parts = [];
  const source = content || '';
  const re = new RegExp(VARIABLE_RE.source, 'g');
  let lastIndex = 0;
  let prevVarKey = 'START';
  let match;

  while ((match = re.exec(source)) !== null) {
    if (match.index > lastIndex) {
      const staticContent = source.substring(lastIndex, match.index);
      parts.push({
        type: 'static',
        key: legacyStaticHash(`${prevVarKey}_${staticContent}`),
        originalContent: staticContent,
      });
    }
    const rawDefault = match[2]?.replace(/\\'/g, "'") || '';
    const options = rawDefault.split('||').map(s => s.trim()).filter(Boolean);
    parts.push({
      type: 'variable',
      key: match[1],
      default: options[0] || '',
      options,
      raw: match[0],
    });
    prevVarKey = match[1];
    lastIndex = re.lastIndex;
  }
  if (lastIndex < source.length) {
    const staticContent = source.substring(lastIndex);
    parts.push({
      type: 'static',
      key: legacyStaticHash(`${prevVarKey}_${staticContent}`),
      originalContent: staticContent,
    });
  }
  return parts;
}

export function hasLegacyStaticEdits(values) {
  return Object.keys(values || {}).some(k => k.startsWith('__static_'));
}

export function stripLegacyStaticKeys(values) {
  return Object.fromEntries(
    Object.entries(values || {}).filter(([k]) => !k.startsWith('__static_'))
  );
}

/**
 * Instantiates a legacy note:
 *  1. re-parses the legacy template text exactly as the old renderer did;
 *  2. replaces each static run with its `__static_*` edit when one exists;
 *  3. converts the resulting text to a document and aligns blockIds with the
 *     server-side template JSON (unedited blocks keep the template's ids so
 *     the follow-up merge still recognizes them);
 *  4. instantiates with the remaining (non-synthetic) values.
 *
 * Without static edits this degrades to plain instantiate(templateDoc, values).
 */
export function instantiateLegacy(templateDoc, templateText, values = {}) {
  const cleanValues = stripLegacyStaticKeys(values);
  if (!hasLegacyStaticEdits(values)) {
    return instantiate(templateDoc, cleanValues);
  }

  const parts = parseLegacyTemplate(templateText || '');
  const rebuiltText = parts
    .map(p => (p.type === 'static' ? (values[p.key] ?? p.originalContent) : p.raw))
    .join('');

  let doc = templateTextToDoc(rebuiltText);
  if (templateDoc) doc = matchBlockIds(templateDoc, doc);
  return instantiate(doc, cleanValues);
}
