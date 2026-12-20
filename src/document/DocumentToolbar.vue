<template>
  <div class="emeds-toolbar" role="toolbar" aria-label="Formatting" @mousedown="keepSelection">
    <button type="button" title="Undo" aria-label="Undo" :disabled="!can.undo" @click="run(c => c.undo())"><Undo2 :size="16" /></button>
    <button type="button" title="Redo" aria-label="Redo" :disabled="!can.redo" @click="run(c => c.redo())"><Redo2 :size="16" /></button>
    <span class="emeds-toolbar-gap"></span>

    <select title="Style" aria-label="Style" :value="block" @change="setBlock($event.target.value)">
      <option value="0">Normal</option>
      <option value="1">Title</option>
      <option value="2">Heading</option>
      <option value="3">Subheading</option>
    </select>
    <select title="Font" aria-label="Font" :value="textStyle.fontFamily || ''" @change="setFont($event.target.value)">
      <option value="">Calibri</option>
      <option v-for="font in FONTS" :key="font" :value="font">{{ font }}</option>
    </select>
    <select title="Size" aria-label="Size" :value="textStyle.fontSize || ''" @change="run(c => c.setFontSize($event.target.value))">
      <option value="">11</option>
      <option v-for="size in SIZES" :key="size" :value="`${size}pt`">{{ size }}</option>
    </select>
    <span class="emeds-toolbar-gap"></span>

    <button
      v-for="mark in MARKS"
      :key="mark.name"
      type="button"
      :title="mark.title"
      :aria-label="mark.title"
      :aria-pressed="isActive(mark.name)"
      @click="run(c => c.toggleMark(mark.name))"
    ><component :is="mark.icon" :size="16" /></button>
    <details ref="highlightMenu" class="emeds-toolbar-menu">
      <summary title="Highlight" aria-label="Highlight"><Highlighter :size="16" /></summary>
      <div class="emeds-toolbar-panel emeds-swatches">
        <button v-for="color in HIGHLIGHTS" :key="color.value" type="button" :title="color.name" :aria-label="color.name"
          :style="{ background: color.value }" @click="pick(c => c.setMark('highlight', { color: color.value }))"></button>
        <button type="button" class="emeds-swatch-none" @click="pick(c => c.unsetHighlight())">None</button>
      </div>
    </details>
    <details ref="colorMenu" class="emeds-toolbar-menu">
      <summary title="Text color" aria-label="Text color"><Baseline :size="16" /></summary>
      <div class="emeds-toolbar-panel emeds-swatches">
        <button v-for="color in COLORS" :key="color.value" type="button" :title="color.name" :aria-label="color.name"
          :style="{ background: color.value }" @click="pick(c => c.setColor(color.value))"></button>
        <button type="button" class="emeds-swatch-none" @click="pick(c => c.unsetColor())">None</button>
      </div>
    </details>
    <span class="emeds-toolbar-gap"></span>

    <button
      v-for="align in ALIGNMENTS"
      :key="align.value"
      type="button"
      :title="align.title"
      :aria-label="align.title"
      :aria-pressed="isActive({ textAlign: align.value })"
      @click="run(c => c.setTextAlign(align.value))"
    ><component :is="align.icon" :size="16" /></button>
    <button type="button" title="Bullets" aria-label="Bullets" :aria-pressed="isActive('bulletList')" @click="run(c => c.toggleBulletList())"><List :size="16" /></button>
    <button type="button" title="Numbering" aria-label="Numbering" :aria-pressed="isActive('orderedList')" @click="run(c => c.toggleOrderedList())"><ListOrdered :size="16" /></button>
    <span class="emeds-toolbar-gap"></span>

    <details ref="tableMenu" class="emeds-toolbar-menu">
      <summary title="Table" aria-label="Table"><TableIcon :size="16" /></summary>
      <div class="emeds-toolbar-panel emeds-toolbar-list">
        <button v-if="!inTable" type="button" @click="pick(c => c.insertTable({ rows: 3, cols: 3, withHeaderRow: true }))">Insert table</button>
        <template v-else>
          <button v-for="action in TABLE_ACTIONS" :key="action.label" type="button" @click="pick(action.run)">{{ action.label }}</button>
        </template>
      </div>
    </details>
    <details v-if="fields.length" ref="fieldMenu" class="emeds-toolbar-menu">
      <summary title="Insert field"><Plus :size="16" /> Field</summary>
      <div class="emeds-toolbar-panel emeds-toolbar-list">
        <button v-for="field in fields" :key="field.key" type="button" @click="insertField(field)">{{ field.label || field.key }}</button>
      </div>
    </details>
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue';
import {
  AlignCenter, AlignLeft, AlignRight, Baseline, Bold, Highlighter, Italic, List, ListOrdered, Plus, Redo2,
  Strikethrough, Table as TableIcon, Underline, Undo2,
} from '@lucide/vue';
import { BLANK } from './values.js';

const props = defineProps({
  editor: { type: Object, required: true },
  fields: { type: Array, default: () => [] },
});

const FONTS = ['Arial', 'Georgia', 'Times New Roman', 'Verdana'];
const SIZES = [8, 9, 10, 12, 14, 16, 18, 24];
const MARKS = [
  { name: 'bold', title: 'Bold', icon: Bold },
  { name: 'italic', title: 'Italic', icon: Italic },
  { name: 'underline', title: 'Underline', icon: Underline },
  { name: 'strike', title: 'Strikethrough', icon: Strikethrough },
];
const ALIGNMENTS = [
  { value: 'left', title: 'Align left', icon: AlignLeft },
  { value: 'center', title: 'Center', icon: AlignCenter },
  { value: 'right', title: 'Align right', icon: AlignRight },
];
const HIGHLIGHTS = [
  { name: 'Yellow', value: '#fef08a' },
  { name: 'Green', value: '#bbf7d0' },
  { name: 'Blue', value: '#bfdbfe' },
  { name: 'Pink', value: '#fbcfe8' },
];
const COLORS = [
  { name: 'Red', value: '#dc2626' },
  { name: 'Blue', value: '#1d4ed8' },
  { name: 'Green', value: '#15803d' },
  { name: 'Gray', value: '#6b7280' },
];
const TABLE_ACTIONS = [
  { label: 'Add row', run: c => c.addRowAfter() },
  { label: 'Add column', run: c => c.addColumnAfter() },
  { label: 'Delete row', run: c => c.deleteRow() },
  { label: 'Delete column', run: c => c.deleteColumn() },
  { label: 'Merge or split cells', run: c => c.mergeOrSplit() },
  { label: 'Delete table', run: c => c.deleteTable() },
];

const highlightMenu = ref(null);
const colorMenu = ref(null);
const tableMenu = ref(null);
const fieldMenu = ref(null);

// The editor isn't reactive: every transaction bumps this, and what depends on the selection reads it.
const revision = shallowRef(0);
const bump = () => { revision.value += 1; };

const isActive = (...args) => revision.value >= 0 && props.editor.isActive(...args);
const can = computed(() => ({
  undo: revision.value >= 0 && props.editor.can().undo(),
  redo: props.editor.can().redo(),
}));
const block = computed(() => String([1, 2, 3].find(level => isActive('heading', { level })) || 0));
const textStyle = computed(() => (revision.value >= 0 ? props.editor.getAttributes('textStyle') : {}));
const inTable = computed(() => isActive('table'));

function run(command) {
  command(props.editor.chain().focus()).run();
}

function closeMenus(except = null) {
  for (const menu of [highlightMenu, colorMenu, tableMenu, fieldMenu]) {
    if (menu.value && menu.value !== except) menu.value.open = false;
  }
}

function pick(command) {
  run(command);
  closeMenus();
}

function setBlock(level) {
  run(c => (Number(level) ? c.setHeading({ level: Number(level) }) : c.setParagraph()));
}

function setFont(font) {
  run(c => (font ? c.setFontFamily(font) : c.unsetFontFamily()));
}

function insertField(field) {
  pick(c => c.insertContent({
    type: 'variable',
    attrs: { kind: 'text', options: [], label: null, instruction: null, default: BLANK, ...field },
  }));
}

// A click on a button must not take the selection out of the document; a <select> needs its focus.
function keepSelection(event) {
  if (!event.target.closest('select')) event.preventDefault();
}

function onDocumentClick(event) {
  closeMenus(event.target.closest('.emeds-toolbar-menu'));
}

onMounted(() => {
  props.editor.on('transaction', bump);
  document.addEventListener('click', onDocumentClick);
});
onBeforeUnmount(() => {
  props.editor.off('transaction', bump);
  document.removeEventListener('click', onDocumentClick);
});
</script>
