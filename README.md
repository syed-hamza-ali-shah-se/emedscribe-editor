# @emedscribe/editor

Shared TipTap 2 (Vue 3) note/template editor for eMedScribe. Consumed by
`emedscribe-chrome-extension`, `emedscribe-admin-portal` and `emedscribe-web`; the design lives in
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
  content: template.template_content,   // null starts an empty template
  variables: () => knownVariableRows,   // [{ key, kind?, options?, default?, label? } | 'key']
});
// Bold toolbar button: editor.chain().focus().toggleBold().run()
// Save: PUT/POST { template_name, template_type, template_content: editor.getJSON() }
```

Typing `{{` or `/` in the editor opens the variable suggestion (known keys +
"new variable…"); clicking a chip opens the inspector (key, label, kind,
options, default). Duplicating a template = POST the same `template_content`
verbatim — blockIds are preserved, which is what powers §2.7 cross-template
block matching.

## The document editor

`@emedscribe/editor/document` is the Word-like editor: headings, lists, tables, fonts, colors, and fields of five kinds
(text, select, multiselect, checkbox, date). The editors above don't import it and don't change with it. It needs more
packages, which are optional peer dependencies, so an app that uses it installs them itself:

```bash
npm install @lucide/vue "@tiptap/extension-color@^2.27.2" "@tiptap/extension-font-family@^2.27.2" "@tiptap/extension-table@^2.27.2" "@tiptap/extension-table-cell@^2.27.2" "@tiptap/extension-table-header@^2.27.2" "@tiptap/extension-table-row@^2.27.2" "@tiptap/extension-text-align@^2.27.2" "@tiptap/extension-text-style@^2.27.2" "@tiptap/extension-underline@^2.27.2"
```

```js
import { EditorContent } from '@tiptap/vue-3';
import {
  DocumentToolbar, createDocumentEditor, countBlanks, goToBlank, toDocumentHtml, toDocumentText,
} from '@emedscribe/editor/document';
import '@emedscribe/editor/styles.css';
import '@emedscribe/editor/document.css'; // after styles.css

const editor = createDocumentEditor({
  mode: 'note',                // 'template' sets fields up instead of filling them
  content: note.note_document,
  template: template.template_content, // optional: lets removed sections be added back
  phrases: () => store.dotPhrases,
});
```

```html
<DocumentToolbar :editor="editor" />
<div class="emeds-document"><EditorContent :editor="editor" /></div>
```

- **One editor per note.** Destroy it and create a new one for the next note. Never `setContent` another patient's note:
  Undo would bring the first one back. `setContent` on the same note keeps the ids and sources it loads.
- **Content it doesn't know** (a newer document format) makes `createDocumentEditor` and `setContent` throw. HTML given
  as content must be cleaned first: a link or a `div` in it throws too (pasted HTML is cleaned by the editor). Catch it, say
  that the note can't be opened here, and don't save. Don't pass `onContentError` unless it throws too: the editor would
  then open empty, and autosave would put that over the note.
- **Blank fields** are empty or hold `***`. New fields, and fields whose default is emptied, get `***` as default, or the
  server would fill an unanswered dropdown with its first choice. `countBlanks(doc)` counts them, `goToBlank(editor)`
  (Tab) goes to the next. A checkbox holds `☑` or `☐`, a date `MM/DD/YYYY`.
- **Copying out:** `toDocumentHtml` and `toDocumentText` for a Copy button. Ctrl+C also writes blank fields as `***`, and
  they are fields again when pasted into the editor.
- **Sections** are a level 2 or 3 heading with everything up to the next heading of the same or a higher level. Nothing
  about them is stored. The commands are `removeSection`, `moveSection(-1 | 1)`, `addSection(id)` and `newSection`.
  A section counts as removed when none of its template's blocks is left with text or a field, and comes back with the
  same `blockId`s: follow-ups match a note to its template by them. When a line is split, its id goes to the part with
  more of its fields or, without fields, more of its text. A field that is cut and pasted takes the id of its line along,
  but not into a block that was already there when the note was opened (a table, list, heading or other line, the
  doctor's own earlier lines included): that block keeps its own id. Whether such a field's value is refreshed at a
  follow-up is decided by the server.
- **Keyboard:** Tab to the next blank, Enter or Space to open a dropdown, checkbox or date, Alt+Shift+↑/↓ to move a
  section, Alt+F10 to the toolbar.
- **Sources:** a field keeps where its value came from in its `source` attribute, a statement inside a field in a
  `source` mark: `{ id, kind }`. Editing the text removes it, and a copy keeps it only when it is the whole statement.
  - `editor.on('source', source => …)`: `{ id, kind }` when the cursor moves into a statement or field with a source
    (by mouse or keyboard; a click on a dropdown, checkbox or date counts too), `null` when it moves out. Emitted only
    on a change. A statement's source wins over its field's. A cursor gets a statement's source inside it (on either
    side of a line break in it too) and at the start or end of a line it reaches; between it and other text (a space or
    another statement), only its field's. A selection gets the source of the text it covers: the one source if all of it has the
    same, `null` if it spans several or text with none; a selected field gets its own.
  - `sourceAt(editor.state)`: the same, read when needed.
  - `selectSource(editor, id)`: focuses the editor, selects the first statement or field with that source and scrolls
    to it. `false` when the note has no such id, as for a source pasted from another note. Call it from a button, so
    it works with the keyboard.
- **Filling while the doctor works:** `fillFields(editor, { [key]: { value, source } })`, or for a text field
  `{ parts: [{ text, source }] }` when its statements have different sources. Fields are found by key, as the server
  writes them: fields have no id of their own, and every field with that key is filled. One call is one Undo step,
  and the sources it writes stay on. Only a blank field (empty or `***`) is filled: text in it, the doctor's or an earlier
  fill's, is never replaced, so it is safe to call again with every answer so far. Nor is a field the doctor is in: the
  cursor is in or right after it, it is selected, or its menu is open. Nothing is filled in a template or in an editor
  that can't be edited (`setEditable(false)`, as for a tab that lost the note). A field the doctor or Undo emptied is
  blank again, so send each answer once. No value (`''`, `null`, `[]`) leaves the field as it is. A dropdown takes a
  choice or a list of strings or numbers: the template's choices in its order, then any other text, joined by `, `; its
  source is always the field's, never a mark (a mark closes the menu). A checkbox takes `true` or `false`, a date a real
  `MM/DD/YYYY`. Returns each key in one list: `filled` (at least one of its fields was), `rejected` (a blank field can't
  hold the value; it stays blank) or `kept` (its fields have text, the doctor is in them, or nothing can be filled).
- **Changes the doctor accepts:** `applyChanges(editor, changes)` replaces the text of places, all as one Undo step, or
  nothing. It runs on the doctor's Accept. A change is `{ field: { key, index }, before, content, source? }` (the
  `index`th field with that key, from 0, in document order) or `{ block: { id, index }, before, content }` (the
  top-level block with that `blockId`; by its `index` only when `id` is null). A line inside a table or list has its
  block's `id` and `index` and a `path` of child numbers down to it, `[row, cell, line]` or `[item, line]`, and the
  change must carry `block_before`, the text of the whole table or list now (`blocksText`, below), as a path can point
  at another row with the same words once a row is added above. A place is a field of any kind or a paragraph of only
  text and line breaks; headings, whole tables and lines holding fields are refused. A dropdown takes the text its menu
  would write (the template's choices in its order, then other text, joined by `, `), a checkbox `☑` or `☐`, a date a
  real `MM/DD/YYYY`; each also takes blank (`[]` or `***`), and no marks at all: its source is the field's. A change to
  one of these must carry `count`, how many fields with its key the note has now, `in`, the `blockId` of the top-level
  block that holds it, and that block's `block_before`, as another field with the same key often has the same value,
  also in the same table; without one of them it is `invalid`, and `no_ids` in a note whose blocks don't each have an id
  of their own. For a text field all three are optional and checked when given. `before` is the place's text now, line
  breaks as `\n`; `content` its new inline JSON, text and `hardBreak` only, each with its marks. Text with a `source`
  mark keeps it (the `fillFields` rule: written sources stay on); text without one has none, like typed text. A field's
  own `source` becomes the change's `source`, none when left out. Returns `{ applied: true, undo }`, `undo` being the
  changes that put the places back as they were (their content, marks and field sources), to apply with
  `undoChanges(editor, undo)` as a step of its own after later edits (it takes content as it was stored, where
  `applyChanges` refuses an old dropdown text its menu would not write); or `{ applied: false, failed: [{ index, reason
  }] }` when any place is `missing` or `changed` since (ask again), `not_a_place`, `invalid` content, a `duplicate`, or
  the editor is `not_editable` (also a template). A place that would stay as it is is left alone; with nothing to change
  there is no Undo step and `undo` is `[]`. Unlike `fillFields` it changes a field the cursor is in. A statement with a
  source mark `{ id: null, kind: 'doctor' }` is underlined blue and titled "Your value"; the look is not copied out.
- **Whether a change still fits:** `checkChanges(editor, changes, steps, options)` answers what `applyChanges` would for
  the same arguments, and `checkUndo(editor, undo, undoSteps, options)` what `undoChanges` would: `{ applied: true }` or
  `{ applied: false, failed }`. Both leave the document, the Undo history, the selection and the preview as they are.
  With `{ locked: true }` they answer as if the editor were editable, for a note that can't be edited just now, during a
  save; applying is still refused then. A template stays `not_editable`.
- **The text of blocks:** `blocksText(blocks)`, for top-level blocks as JSON, is the string `block_before` (of the one
  block) and a step's `before` (of its `blocks`) must equal. Take every paragraph and heading in document order, those
  in table cells and list items too, and join their texts with U+001F (`\u001f`), within a block and between blocks
  alike. The text of one is its text nodes and its fields' text as stored (`***`, `☐`), with `\n` for a `hardBreak`,
  nothing trimmed. An empty paragraph, a blank cell and a rule each add an empty text, so two separators follow each
  other.
- **Layout steps:** `applyChanges(editor, changes, steps)` also moves, removes and adds whole top-level blocks, after
  the changes and in the same Undo step. A step is `{ do, blocks: [{ id, index }], after: { id, index } | null, content,
  before, next, after_next }`: `move` puts `blocks`, which must be next to each other and in order, after the block
  `after` (`null`: the start); `remove` deletes them, but never the whole note; `insert` puts `content`, headings and
  paragraphs of only text, after `after` (an inserted block keeps the `blockId` it comes with, else gets one); `heading`
  replaces the text of one heading with that of the one heading in `content`. Steps run in order, each on what the one
  before left. Blocks go by `id` only (`index` is not read): a step in a note where a block has no `id` of its own, or
  naming a block without one, is refused as `no_ids`. So that no line typed meanwhile is left behind or ends up under
  another section, `move` and `remove` must carry `next`, the id of the block right after `blocks`, and `move` and
  `insert` must carry `after_next`, the id of the one right after `after` (the first block when `after` is `null`), both
  as the note is when that step runs, `null` when there is none; another block there now is `changed`, a guard left out
  is `invalid`. Neither may name a blank line (a paragraph, table or list with nothing but spaces in it, before the
  call's `changes`), as what is typed there belongs to the section above it: that is `invalid` too. So the sender puts
  the blank lines that follow a section in `blocks`, and takes the last blank line after the target section as `after`;
  a guard then names the next block with text, a heading or a rule. The editor can't tell that a line now typed in was
  blank when it was named, so this is for the sender to keep. `before` is the text (`blocksText`) of `blocks` as it was
  before the whole call, without its `changes`; for a block an earlier step inserted, its text as inserted. The result
  adds `undoSteps` when steps were given; a step that fails is `{ step, reason }` in `failed`, only the first one.
  `undoChanges(editor, undo, undoSteps)` runs the steps first, then the changes, and also inserts tables and fields, so
  it brings a removed section back as it was. A block that is back already makes it `changed`.
- **Showing a proposed change:** `previewChanges(editor, { places, values, steps })` (each list optional; the first two
  hold changes, the last layout steps) draws it over the note: by whole sentences, the old text struck through and the
  new after it; a sentence that only has its `***` filled in keeps its words, with the new text marked where the blanks
  are hidden; new blocks where they would go; a badge on blocks that move or go. It is decorations only: the document,
  what is saved and every copy are the same with it and without, and there is no Undo step. Returns the parts in the
  order of the note, `[{ in: 'places' | 'values' | 'steps', index, shown }]`; those that don't fit the note now come
  last with `shown: false` and are not drawn. A part is drawn only while it could be applied, so typing in its place
  hides it. Call it again for another proposal, with `null` to clear it; applying or undoing a change and `setContent`
  clear it too. `showPreviewPart(editor, n)` scrolls to part `n` of that list (from 0) and outlines it, without moving
  the cursor; `false` when it isn't drawn.
- **What a selection is about:** `placesAt(editor)` lists the text fields and top-level lines the selection touches, in
  the same address shape and document order: a caret's place, or every place a range covers part of; `[]` outside any
  and in a template. Blank lines are not listed; blank fields are. `placesAt(editor, { all: true })` also lists
  dropdowns, checkboxes and dates, and lines in tables and lists.
- **No instruction per field:** the template's instructions are one text. A field's old `instruction` is dropped when
  the document is opened, and the next save leaves it out.
- **Follow-ups:** three field attributes, each left out of a saved document until it has a value, so a document without
  them saves byte for byte as it was opened.
  - `followup`: `'update'`, `'keep'` or `'ask'` (`FOLLOWUP_RULES`), set in a template's field settings ("In a follow-up").
    Not set (left out): the server decides. Not shown in a note.
  - `previous`: the last visit's answer of an Ask again field, written by the server; the field itself is blank. A
    dropdown lists it first, marked "last visit"; beside a blank text, date or checkbox field it shows as a button, and
    Alt+Enter takes it, only into a blank field and only when the field can hold it (`***` is no answer). Taken, it is the doctor's answer: source `{ id: null, kind: 'doctor' }`.
    When the server rewrote a field and kept the doctor's last text in `previous`, a quiet "Last visit" button beside the
    filled text, date or checkbox field (its title is that text, a checkbox's "Checked" or "Not checked"; Tab reaches it,
    Enter or Space use it) puts it back as plain text, in one Undo step, as the doctor's, keeping `previous`; Alt+Enter
    does the same only when the field's text has a source other than the doctor. It shows only in an editable note, when the field can take it and its text differs; a dropdown keeps its list.
  - `request`: the doctor's request to the AI for one field in a section of their own. With
    `createDocumentEditor({ requests: true })`, `newSection` in a note puts a blank text field (key `own_<12 hex>`,
    `request: ''`) under the heading, with the line "Tell the AI what to write here" above it; Alt+Enter in the field
    goes to the line, Enter or Escape back; each key is saved at once, and one edit of the line is one Undo step. Without `requests` the line isn't shown and a stored `request` is kept as it is. It is not the template's `instruction` that was removed: that was a second
    place for the template's rules, this is one doctor's words in one note.
  - `previous` and `request` are never copied out (`toDocumentHtml`, `toDocumentText`, Ctrl+C), so a field cut and pasted
    loses them. A value or statement with source kind `last_visit` is grey and italic, named "From last visit".

Try it with a made-up patient: `npm run demo`, http://localhost:5180.

## Document construction lives in the backend

Building a document — instantiating a template with values, and the follow-up
carry-forward merge — is **not** in this package. It runs server-side in
`emedscribe-backend/src/service/note_document.py` at generation time, so every
note is born with a `note_document` and clients just load it.

The one rule that still exists on both sides is `formatVariableDisplay`
(empty → default, "not in records" → default), because the variable picker
applies it live while a user works a dropdown. Its server-side twin is
`_variable_text` in that module — change one, change the other.

## Development

```bash
npm install
npm test        # vitest
npm run demo    # the document editor with a made-up patient
```

Release: bump `version` in package.json, commit, `git tag v0.x.y`, push the
tag; consumers update their pinned tag.
