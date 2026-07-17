# @emedscribe/editor

Shared TipTap 2 (Vue 3) note/template editor for eMedScribe. Consumed by
`emedscribe-chrome-extension` and `emedscribe-admin-portal`; the design lives in
`docs/NOTE_EDITOR_ARCHITECTURE.md` / `docs/NOTE_EDITOR_IMPLEMENTATION_PLAN.md`
(committed in the backend, extension, and admin-portal repos).

The package is **source-published**: `main` points at `src/index.js`, Vue SFCs
ship uncompiled, and the consuming app's Vite build compiles everything. `vue`
and all `@tiptap/*` packages are peer dependencies — the app owns the versions.

## Install

```jsonc
// package.json of the consuming app
"dependencies": {
  "@emedscribe/editor": "github:syed-hamza-ali-shah-se/emedscribe-editor#v0.2.0",
  "@tiptap/core": "^2.4.0",
  "@tiptap/pm": "^2.4.0",
  "@tiptap/starter-kit": "^2.4.0",
  "@tiptap/suggestion": "^2.4.0",
  "@tiptap/vue-3": "^2.4.0"
}
```

Pin a tag, not a branch, so app builds are reproducible. See
`docs/LOCAL_DEVELOPMENT.md` for the local-development (symlink) workflow.

## What's inside

```
src/
  core/               pure JSON — no TipTap/Vue imports; usable anywhere
    values.js         formatVariableDisplay / parseVariableValue / composeVariableValue
    doc.js            walk, inlineText, templateTextToDoc (JS mirror of the
                      backend converter), normalizeBlock, matchBlockIds
    instantiate.js    templateDoc ⊕ values → noteDoc            (§2.5)
    extract.js        noteDoc → flat values map                 (§2.6)
    merge.js          mergeFollowup — template-centric 3-way merge (§2.7)
    serialize.js      toPlainText / toClipboardHtml             (§2.12)
    legacyShim.js     one-time __static_* edit replay for pre-rollout notes
  schema/
    VariableNode.js   inline `variable` node; node view dispatch by kind
    BlockIdExtension.js  stable per-block uuid attr + dedupe on edit/paste
  plugins/
    tabNavigation.js  Tab/Shift-Tab between *** wildcards and empty variables
    dotPhrases.js     `.trigger` autocomplete on @tiptap/suggestion
    variableInsert.js `{{`/`/` suggestion inserting variable nodes (template mode)
  views/
    VariablePickerView.vue  select/multiselect popover node view (note mode)
    VariableChipView.vue    key/label chip + inspector popover (template mode)
  createNoteEditor.js     editor factory with the minimal note schema
  createTemplateEditor.js template-mode factory: chips, inspector, variable insert
  styles.css          default styles (import once from the app)
```

Import surface:

```js
import {
  createNoteEditor, noteEditorExtensions,          // note editor
  createTemplateEditor, templateEditorExtensions,  // template editor
  instantiate, extractValues, mergeFollowup,       // document lifecycle
  toPlainText, toClipboardHtml,                    // clipboard
  instantiateLegacy, hasLegacyStaticEdits,         // legacy notes
  templateTextToDoc, matchBlockIds,                // conversion utilities
  formatVariableDisplay, parseVariableValue, composeVariableValue,
} from '@emedscribe/editor';
import '@emedscribe/editor/styles.css';
```

Pure-JSON helpers only (no TipTap/Vue in the import graph — e.g. background
workers, tests): `import { extractValues } from '@emedscribe/editor/core'`.

## Typical note flow (extension)

```js
// open
let docJson;
if (note.note_document) {
  docJson = note.note_document;
} else if (note.note_type === 'FOLLOW_UP' && prior?.note_document && prior?.template_snapshot) {
  docJson = mergeFollowup(prior.note_document, prior.template_snapshot,
                          followupTemplate, note.updated_note, note.regenerated_keys);
} else {
  docJson = hasLegacyStaticEdits(note.updated_note)
    ? instantiateLegacy(template.content_json, template.template_content, note.updated_note)
    : instantiate(note.template_snapshot ?? template.content_json, note.updated_note);
}
const editor = createNoteEditor({ content: docJson, phrases: () => store.dotPhrases });

// save
const noteDocument = editor.getJSON();
await api.updateNote(note.note_id, {
  note_document: noteDocument,
  updated_note: extractValues(noteDocument, Object.keys(note.updated_note || {})),
  template_id: templateId,
});
await navigator.clipboard.write([new ClipboardItem({
  'text/html': new Blob([toClipboardHtml(noteDocument)], { type: 'text/html' }),
  'text/plain': new Blob([toPlainText(noteDocument)], { type: 'text/plain' }),
})]);
```

## Template editing flow (extension settings / admin portal)

```js
const docJson = template.content_json ?? templateTextToDoc(template.template_content);
const editor = createTemplateEditor({
  content: docJson,
  variables: () => knownVariableRows,   // [{ key, kind?, options?, default?, label? } | 'key']
});
// Bold toolbar button: editor.chain().focus().toggleBold().run()
// Preview: toClipboardHtml(instantiate(editor.getJSON(), sampleValues))
// Save: PUT/POST { template_name, template_type, content_json: editor.getJSON() }
```

Typing `{{` or `/` in the editor opens the variable suggestion (known keys +
"new variable…"); clicking a chip opens the inspector (key, label, kind,
options, default). Duplicating a template = POST the same `content_json`
verbatim — blockIds are preserved, which is what powers §2.7 cross-template
block matching.

## Merge semantics (differs from an older doc revision)

`mergeFollowup` is **template-centric**: it walks the follow-up template's
blocks in order — a block found in the prior doc is carried with the user's
edits (regenerated keys refreshed), a block found only in the prior snapshot
was deleted by the user and stays deleted, anything else is new and is
instantiated fresh. Prior-doc blocks unknown to both templates are user
additions and are re-inserted after the nearest surviving block. Prior-doc
blocks that the follow-up template doesn't include (e.g. the INITIAL-only
title line) are dropped — this is what prevents duplicated/mismatched title
lines between initial and follow-up templates. Without a prior doc/snapshot
(legacy or pasted-prior-note bootstraps) it falls back to plain instantiation.

## Development

```bash
npm install
npm test        # vitest — pure-JSON core suite
```

Release: bump `version` in package.json, commit, `git tag v0.x.y`, push the
tag; consumers update their pinned tag.
