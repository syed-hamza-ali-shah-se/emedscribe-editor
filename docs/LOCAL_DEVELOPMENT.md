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
  "@emedscribe/editor": "github:syed-hamza-ali-shah-se/emedscribe-editor#v0.1.0",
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
npm install "@emedscribe/editor@github:syed-hamza-ali-shah-se/emedscribe-editor#v0.1.0"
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
