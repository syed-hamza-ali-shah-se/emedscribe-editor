<template>
  <div class="shell" :class="{ 'is-narrow': narrow }">
    <header class="bar">
      <div class="tabs" role="tablist">
        <button type="button" role="tab" :aria-selected="mode === 'template'" @click="show('template')">Template</button>
        <button type="button" role="tab" :aria-selected="mode === 'note'" @click="show('note')">Note</button>
      </div>
      <button v-if="mode === 'note' && note" type="button" class="blanks" :disabled="!counts.blanks" @click="nextBlank">
        {{ counts.blanks ? `${counts.blanks} left to fill` : 'All filled' }}
      </button>
      <span class="saved" aria-live="polite">{{ saved ? 'Saved' : 'Saving…' }}</span>
      <span class="spacer"></span>
      <button type="button" class="quiet" @click="narrow = !narrow">{{ narrow ? 'Full page' : 'Side panel size' }}</button>
      <button type="button" class="quiet" @click="reset">Start over</button>
      <template v-if="mode === 'note' && note">
        <button type="button" class="quiet" @click="copy(false)">Copy plain text</button>
        <button type="button" class="primary" @click="copy(true)">{{ copied || 'Copy for PCC' }}</button>
      </template>
    </header>

    <DocumentToolbar v-if="editor" :key="editorId" :editor="editor" :fields="mode === 'template' ? FIELD_LIBRARY : []" class="toolbar" />

    <div class="body">
      <main class="desk">
        <div v-if="editor" class="page emeds-document">
          <EditorContent :editor="editor" />
        </div>
        <p v-else class="empty">No note yet. Press <b>Write note</b>.</p>
      </main>

      <aside class="side">
        <template v-if="mode === 'note'">
          <label for="visit">Your exam, in one line</label>
          <textarea id="visit" v-model="visit" rows="3"></textarea>
          <button type="button" class="primary" @click="write">{{ note ? 'Write again' : 'Write note' }}</button>
          <p v-if="note" class="hint">Writing again replaces your edits.</p>
          <p v-if="rejected.length" class="warning">Left blank, the answer was not a listed choice: {{ rejected.join(', ') }}</p>

          <section v-if="source" class="source">
            <button type="button" class="source-close" @click="selectSource(editor, source.id)">Show in note</button>
            <h2>{{ source.title }}<span v-if="source.page">, page {{ source.page }}</span></h2>
            <p>{{ source.before }}<mark>{{ source.quote }}</mark>{{ source.after }}</p>
          </section>
          <p v-else-if="note" class="hint">Put the cursor in underlined text to see where it came from.</p>
        </template>
        <template v-else>
          <p class="hint">Click a field to change its label, choices or instruction. Add one with <b>+ Field</b> or by typing <b>/</b>.</p>
        </template>
        <p class="hint">Demo: made-up patient, prewritten answers, no AI.</p>
      </aside>
    </div>
  </div>
</template>

<script setup>
import { markRaw, onBeforeUnmount, ref, shallowRef } from 'vue';
import { EditorContent } from '@tiptap/vue-3';
import {
  DocumentToolbar, countBlanks, createDocumentEditor, goToBlank, selectSource, toDocumentHtml, toDocumentText,
} from '../src/document/index.js';
import { extractVariables } from '../src/core/index.js';
import { fillDocument } from './fill.js';
import { FIELD_LIBRARY, TEMPLATE } from './template.js';
import { SOURCES, VISIT_LINE, answersFor } from './answers.js';

const STORAGE_KEY = 'emedscribe-editor-demo-2';
const PHRASES = [
  { id: 1, triggers: ['.falls'], label: 'Fall precautions', content: 'Fall precautions in place. Call light within reach, bed in low position.' },
  { id: 2, triggers: ['.hip'], label: 'Hip precautions', content: 'Posterior hip precautions: no bending past 90 degrees, no crossing legs, no turning the leg inward.' },
  { id: 3, triggers: ['.time'], label: 'Time spent', content: 'I spent *** minutes on this visit, more than half on counseling and coordination of care.' },
];

const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
const template = shallowRef(stored.template || TEMPLATE);
const note = shallowRef(stored.note || null);
const visit = ref(stored.visit ?? VISIT_LINE);
const writtenFrom = ref(stored.writtenFrom || '');

const mode = ref('template');
const narrow = ref(false);
const saved = ref(true);
const copied = ref('');
const rejected = ref([]);
const source = shallowRef(null);
const counts = shallowRef({ fields: 0, blanks: 0 });
const editor = shallowRef(null);
const editorId = ref(0);
let saveTimer = null;

function save() {
  clearTimeout(saveTimer);
  saveTimer = null;
  if (editor.value) (mode.value === 'note' ? note : template).value = editor.value.getJSON();
  localStorage.setItem(STORAGE_KEY, JSON.stringify({
    template: template.value, note: note.value, visit: visit.value, writtenFrom: writtenFrom.value,
  }));
  saved.value = true;
}

function closeEditor() {
  if (saveTimer) save();
  editor.value?.destroy();
  editor.value = null;
}

function openEditor() {
  const content = mode.value === 'note' ? note.value : template.value;
  if (!content) return;
  counts.value = countBlanks(content);
  editorId.value += 1;
  editor.value = markRaw(createDocumentEditor({
    mode: mode.value,
    content,
    template: mode.value === 'note' ? template.value : null,
    phrases: PHRASES,
    variables: FIELD_LIBRARY,
    onUpdate: ({ editor: current }) => {
      counts.value = countBlanks(current.getJSON());
      saved.value = false;
      clearTimeout(saveTimer);
      saveTimer = setTimeout(save, 600);
    },
  }));
  editor.value.on('source', showSource);
}

function show(next) {
  closeEditor();
  mode.value = next;
  openEditor();
}

function write() {
  closeEditor();
  const filled = fillDocument(template.value, answersFor(visit.value));
  const labels = Object.fromEntries(extractVariables(template.value).map(field => [field.key, field.label || field.key]));
  note.value = filled.doc;
  writtenFrom.value = visit.value;
  rejected.value = filled.rejected.map(key => labels[key]);
  source.value = null;
  openEditor();
  save();
}

function reset() {
  clearTimeout(saveTimer);
  saveTimer = null;
  closeEditor();
  localStorage.removeItem(STORAGE_KEY);
  template.value = TEMPLATE;
  note.value = null;
  visit.value = VISIT_LINE;
  rejected.value = [];
  source.value = null;
  saved.value = true;
  openEditor();
}

function nextBlank() {
  editor.value.view.focus();
  goToBlank(editor.value);
}

function showSource(at) {
  const found = at && (at.id === 'visit' ? { ...SOURCES.visit, quote: writtenFrom.value } : SOURCES[at.id]);
  source.value = found ? { ...found, id: at.id } : null;
}

async function copy(rich) {
  const doc = editor.value.getJSON();
  const text = toDocumentText(doc);
  if (rich) {
    await navigator.clipboard.write([new ClipboardItem({
      'text/html': new Blob([toDocumentHtml(doc)], { type: 'text/html' }),
      'text/plain': new Blob([text], { type: 'text/plain' }),
    })]);
  } else {
    await navigator.clipboard.writeText(text);
  }
  copied.value = 'Copied';
  setTimeout(() => { copied.value = ''; }, 1500);
}

openEditor();
window.addEventListener('beforeunload', save);
onBeforeUnmount(() => {
  window.removeEventListener('beforeunload', save);
  closeEditor();
});
</script>
