# Local development with `@emedscribe/editor`

How to run the Chrome extension, the admin portal, and the backend locally
against this package — both when you just *consume* it and when you're
*actively editing* editor code.

The package is source-published (no build step): `main` is `src/index.js`,
`.vue` SFCs ship as-is, and the **consuming app's Vite** compiles everything.
`vue` and `@tiptap/*` are peer dependencies, so each app installs its own
copies and the editor never bundles a second Vue.

---

## Mode A — normal consumption (pinned git tag)

Use this when you're working on the extension/portal and don't need to change
editor code. The dependency is a git URL pinned to a tag:

```jsonc
// package.json (extension and admin portal)
"dependencies": {
  "@emedscribe/editor": "github:syed-hamza-ali-shah-se/emedscribe-editor#v0.2.0",
  "@tiptap/core": "^2.4.0",
  "@tiptap/pm": "^2.4.0",
  "@tiptap/starter-kit": "^2.4.0",
  "@tiptap/suggestion": "^2.4.0",
  "@tiptap/vue-3": "^2.4.0"
}
```

```bash
npm install   # npm clones the repo with YOUR git credentials
```

Notes:

- The repo is **private**, so `npm install` authenticates as you. Anything
  that lets `git clone git@github.com:syed-hamza-ali-shah-se/emedscribe-editor`
  work (SSH key, `gh auth login`, or a credential helper with a PAT) also
  makes the npm install work. CI needs a token with `repo` read scope.
- **Pin tags, never a branch.** `#main` floats and makes builds
  irreproducible; `npm update` on a branch pin can silently change code.
  Upgrading = edit the tag → `npm install`.
- While the redesign branch is unmerged, pin the branch commit instead:
  `github:syed-hamza-ali-shah-se/emedscribe-editor#<full-commit-sha>`
  (a sha pin is just as reproducible as a tag).

## Mode B — active development (sibling clone + symlink)

Use this when editing editor code and app code together: changes in the
editor repo show up in the app's Vite dev server / rebuild instantly, no
publish-install loop.

**1. Clone as siblings**

```
~/code/
  emedscribe-editor/
  emedscribe-chrome-extension/
  emedscribe-admin-portal/
  emedscribe-backend/
```

**2. Link the package** (from the app directory):

```bash
cd emedscribe-chrome-extension     # or emedscribe-admin-portal
npm install ../emedscribe-editor
```

`npm install <folder>` writes `"@emedscribe/editor": "file:../emedscribe-editor"`
into package.json and creates a **symlink** in `node_modules`. (Prefer this
over `npm link` — it's per-project and survives other installs.)

**3. Vite config — required for the symlink to behave.** Without this you get
the classic duplicate-Vue failure (`Cannot read properties of null (reading
'isCE')`, broken provide/inject) because the symlinked package resolves its
own peer deps outside the app:

```js
// vite.config.js of the app
export default defineConfig({
  // ...
  resolve: {
    // one copy of these no matter where the import came from
    dedupe: ['vue', '@tiptap/core', '@tiptap/pm', '@tiptap/vue-3'],
  },
  optimizeDeps: {
    // don't prebundle the symlinked source package; let vite-plugin-vue
    // compile its SFCs and pick up edits without a server restart
    exclude: ['@emedscribe/editor'],
  },
});
```

These settings are safe to leave in permanently — they're no-ops in Mode A.

**4. Work.** Extension: `npm run build:dev` (or `vite` watch) picks up editor
edits on every rebuild; reload the unpacked extension. Portal: `npm run dev`
hot-reloads editor edits like app code.

**5. Before committing app changes, switch back.** `file:` deps only work on
your machine. Re-pin:

```bash
npm install "@emedscribe/editor@github:syed-hamza-ali-shah-se/emedscribe-editor#v0.2.0"
```

and make sure package.json + lockfile show the git URL, not `file:`.

## Releasing an editor change

```bash
cd emedscribe-editor
npm test                          # vitest suite must be green
# bump "version" in package.json (e.g. 0.1.1)
git commit -am "..." && git tag v0.1.1
git push && git push origin v0.1.1
```

Then in each consuming app: bump the tag in package.json → `npm install` →
commit package.json + package-lock.json.

## The backend

The backend is Python — it does **not** consume this package. It has its own
mirror of the template converter (`src/service/template_converter.py`), kept
behaviorally identical to `src/core/doc.js` here (both sides have tests; if
you change conversion/normalization rules, change BOTH and run both suites).

Run it locally exactly as before, e.g.:

```bash
cd emedscribe-backend
docker compose -f docker-compose.local.yaml up   # API + worker + db
python3 -m pytest tests/                          # converter tests live here
```

Point the extension/portal at `http://localhost:<port>` via their existing
dev configuration (extension `manifest.dev.json` / env config; portal `.env`).

## Quick sanity checklist

- `npm ls vue @tiptap/core` in the app shows **exactly one** copy of each
  (deduped), even in Mode B.
- `npm test` in emedscribe-editor is green.
- The app builds with the git-URL pin restored before you push.

---

## Troubleshooting

### `ERESOLVE` mentioning `@tiptap/*@3.x` (e.g. `Found: @tiptap/core@3.27.4`)

Every range in this stack is `^2.x` — npm can never legally resolve those to
3.x — so any TipTap v3 in the error comes from **stale local state**: a
`package-lock.json` or `node_modules` left over from an earlier install
(the lockfile is gitignored in the extension, so it survives branch
switches). npm reuses those placements, then the editor's `^2` peer ranges
collide with them. Clean install fixes it:

```powershell
# PowerShell (Windows)
cd C:\Dev\emedscribe\emedscribe-chrome-extension
Remove-Item -Recurse -Force node_modules -ErrorAction SilentlyContinue
Remove-Item -Force package-lock.json -ErrorAction SilentlyContinue
npm install
```

```bash
# bash/zsh
rm -rf node_modules package-lock.json && npm install
```

Do **not** reach for `--legacy-peer-deps` / `--force` — they'd let a v2/v3
mix through and the editor would break at runtime. If a clean install still
pulls v3, run `npm ls @tiptap/core` and `npm explain @tiptap/core` to see
who is asking for it.

### `npm install` can't fetch `@emedscribe/editor`

The repo is private; npm shells out to git. Verify
`git ls-remote https://github.com/syed-hamza-ali-shah-se/emedscribe-editor`
works in the same terminal (Git Credential Manager on Windows usually makes
this transparent after your first authenticated clone).

### Editor renders but pickers/undo behave strangely

Almost always duplicate packages. `npm ls vue @tiptap/core @tiptap/pm` must
show exactly one copy of each; if not, check the `resolve.dedupe` config
(Mode B section above) and do a clean install.

### `DataCloneError: Failed to execute 'structuredClone'` when opening a note

Editor `< 0.3.1` used `structuredClone` in `clone()`, which throws when a
consumer passes a document straight out of a Vue/Pinia store (reactive
Proxy — e.g. `selectedTemplate.content_json`). Fixed in 0.3.1 (falls back
to a JSON round trip). Bump the consumer's `@emedscribe/editor` pin and
reinstall.

### `RangeError: Adding different instances of a keyed plugin (plugin$)` (Vite dev server)

Two copies of `prosemirror-state` reached the page. In dev this is usually
Vite's dependency prebundle, not npm: `@emedscribe/editor` is in
`optimizeDeps.exclude` (it's raw source), so its TipTap imports are only
discovered when the first editor component lazy-loads — Vite then
re-optimizes mid-session and the page mixes chunks from two optimize runs
(look at the `?v=` hashes in the failing stack: they differ). Fix: list the
TipTap packages in `optimizeDeps.include` so they are prebundled in the
initial run (both consumer vite configs now do this), then clear the stale
cache once — delete `node_modules/.vite` or start with `npm run dev -- --force`.

---

## Full local test walkthrough (all three apps)

### 1. Backend (`emedscribe-backend`, branch `claude/note-editor-architecture-5detjc-mqmmvq`)

Run it exactly as documented in its `docs/RUNNING.md` (Postgres via
docker compose; API + worker on the host or in containers). The redesign
adds two one-time steps after pulling the branch:

```bash
docker compose -f docker-compose.local.yaml up -d postgres
python -m alembic upgrade head                       # adds templates.content_json,
                                                     # notes.note_document / template_snapshot /
                                                     # regenerated_keys / prior_note_id
python -m scripts.backfill_template_json --dry-run   # report what would convert
python -m scripts.backfill_template_json             # convert templates to TipTap JSON
```

Then start the API (`uvicorn src.main:app --reload --port 8000`) and the
worker (`python -m procrastinate --app=src.worker.tasks.app worker
--concurrency=1`) as usual. Sanity check: `GET /templates` in Swagger
(http://localhost:8000/docs) should now include `content_json` on every row.

### 2. Chrome extension (branch `claude/note-editor-architecture-5detjc-mqmmvq`)

```powershell
npm install          # see Troubleshooting if ERESOLVE
npm run build:dev    # dev manifest -> talks to http://localhost:8000
```

Load `dist/` as an unpacked extension (chrome://extensions → Developer mode
→ Load unpacked). Extensions loaded unpacked report `installType:
'development'`, which is what routes API calls to localhost — no extra
config needed.

The new editor is ON by default (`useNewNoteEditor` in
`chrome.storage.local`). The sparkles button in the editor toolbar toggles
between the new TipTap editor and the classic renderer; any failure opening
a note in the new editor automatically falls back to the classic one.

### 3. Admin portal (branch `claude/note-editor-architecture-5detjc-mqmmvq`)

No code changes yet by design — the portal's TipTap template editor is
Phase 3.2. Run it as always (`npm install && npm run dev`). Template edits
still go through the textarea as `template_content` text; the backend shim
converts server-side and keeps `content_json` in sync, so portal edits are
fully compatible with the new editor.

### 4. What to test (maps to the acceptance criteria)

1. **Document editing**: open a generated INITIAL note → it's one editable
   surface. Select across a "static text + variable" boundary and delete;
   retype; Ctrl+Z / Ctrl+Y works across the whole note.
2. **Dropdowns**: click a multi-option variable → picker with checkboxes +
   custom text; committed value appears inline; empty → default shows.
3. **Dot phrases**: type `.` anywhere → dropdown filtered by trigger/label;
   Enter inserts (multi-line phrases keep their line breaks).
4. **Tab navigation**: Tab / Shift-Tab jumps between `***` blanks and empty
   variables, selecting them for type-over.
5. **Save & reopen**: edit heavily (delete a whole section line, edit
   template text, set dropdowns), Copy & Save, reopen the note → *exactly*
   the state you left, structural edits included (`note_document` round-trip).
6. **Follow-up carry-forward**: generate a follow-up for the same resident →
   opens with your edits carried, deleted section still gone,
   vitals/meds/labs refreshed from the new run, and any section newly added
   to the follow-up template inserted in place.
7. **Pasted prior note**: create a follow-up with pasted prior-note text →
   values (including dropdown pre-selections) populate the follow-up
   template; save; the *next* follow-up gets the full document merge.
8. **Legacy note**: open a pre-redesign note that had edited static text
   (`__static_*` keys in `updated_note`) → the edits appear once in the
   document; after saving, the synthetic keys are gone from the payload.
9. **Clipboard**: Copy & Save → paste into Word (bold headings, real
   paragraphs) and into a plain-text field (clean text, defaults filled).
10. **Fallback**: toggle the sparkles button → classic renderer still works
    unchanged.
