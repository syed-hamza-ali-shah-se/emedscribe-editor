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
    doc.js            walk, inlineText, extractVariables and friends
    extract.js        noteDoc → flat values map                 (§2.6)
    serialize.js      toPlainText / toClipboardHtml             (§2.12)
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
  extractValues,                                   // noteDoc → values
  toPlainText, toClipboardHtml,                    // clipboard
  formatVariableDisplay, parseVariableValue, composeVariableValue,
} from '@emedscribe/editor';
import '@emedscribe/editor/styles.css';
```

Pure-JSON helpers only (no TipTap/Vue in the import graph — e.g. background
workers, tests): `import { extractValues } from '@emedscribe/editor/core'`.

## Typical note flow (extension)

```js
// open — the backend builds note_document at generation time, so there is
// nothing to assemble client-side
const editor = createNoteEditor({
  content: note.note_document,
  phrases: () => store.dotPhrases,
});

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
const editor = createTemplateEditor({
  content: template.content_json,   // null starts an empty template
  variables: () => knownVariableRows,   // [{ key, kind?, options?, default?, label? } | 'key']
});
// Bold toolbar button: editor.chain().focus().toggleBold().run()
// Preview: POST /templates/preview { content_json } -> toClipboardHtml(note_document)
// Save: PUT/POST { template_name, template_type, content_json: editor.getJSON() }
```

Typing `{{` or `/` in the editor opens the variable suggestion (known keys +
"new variable…"); clicking a chip opens the inspector (key, label, kind,
options, default). Duplicating a template = POST the same `content_json`
verbatim — blockIds are preserved, which is what powers §2.7 cross-template
block matching.

## Document construction lives in the backend

Building a document — instantiating a template with values, and the follow-up
carry-forward merge — is **not** in this package. It runs server-side in
`emedscribe-backend/src/service/note_document.py` at generation time, so every
note is born with a `note_document` and clients just load it. Templates are
previewed through `POST /templates/preview`.

The one rule that still exists on both sides is `formatVariableDisplay`
(empty → default, "not in records" → default), because the variable picker
applies it live while a user works a dropdown. Its server-side twin is
`_variable_text` in that module — change one, change the other.

## Development

```bash
npm install
npm test        # vitest — pure-JSON core suite
```

Release: bump `version` in package.json, commit, `git tag v0.x.y`, push the
tag; consumers update their pinned tag.
