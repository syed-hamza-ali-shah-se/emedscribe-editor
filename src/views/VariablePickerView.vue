<template>
  <NodeViewWrapper
    as="span"
    ref="trigger"
    :data-variable-key="node.attrs.key"
    class="emeds-variable emeds-variable-picker"
    :class="{ 'is-open': isOpen }"
    role="button"
    tabindex="0"
    contenteditable="false"
    @click.stop="toggle"
    @keydown.enter.prevent="toggle"
    @keydown.space.prevent="toggle"
  >{{ triggerLabel }}<span class="emeds-picker-chevron" aria-hidden="true">▾</span></NodeViewWrapper>

  <Teleport to="body">
    <div
      v-if="isOpen"
      ref="popover"
      class="emeds-picker-popover"
      :style="popoverStyle"
      @click.stop
    >
      <ul class="emeds-picker-options">
        <li
          v-for="opt in options"
          :key="opt"
          class="emeds-picker-option"
          :class="{ 'is-selected': selectedSet.has(opt) }"
          @click="toggleOption(opt)"
        >
          <span class="emeds-picker-check">{{ selectedSet.has(opt) ? '✓' : '' }}</span>
          <span class="emeds-picker-label">{{ opt }}</span>
        </li>
      </ul>
      <div class="emeds-picker-divider"></div>
      <div class="emeds-picker-custom">
        <input
          v-model="customDraft"
          type="text"
          class="emeds-picker-custom-input"
          placeholder="Custom text…"
          @blur="commitCustom"
          @keydown.enter.prevent="done"
        />
        <button class="emeds-picker-done" @click="done">Done</button>
      </div>
    </div>
  </Teleport>
</template>

<script setup>
// Select/multiselect node view — port of the extension's VariablePicker.vue.
// The committed value is written INTO THE NODE'S TEXT CONTENT via a
// transaction, so extraction/serialization see it like any other text.
import { ref, computed, reactive, onMounted, onBeforeUnmount } from 'vue';
import { NodeViewWrapper, nodeViewProps } from '@tiptap/vue-3';
import {
  formatVariableDisplay,
  parseVariableValue,
  composeVariableValue,
} from '../core/values.js';
import { textToInline } from '../core/doc.js';

const props = defineProps(nodeViewProps);

const trigger = ref(null);
const popover = ref(null);
const isOpen = ref(false);
const popoverStyle = reactive({ top: '0px', left: '0px', minWidth: '160px' });

const options = computed(() => props.node.attrs.options || []);

// Checkbox + custom state is always derived from the node's current text
// content, so the popover reflects saved values (reopened notes, follow-ups)
// without any duplicated state.
const currentValue = computed(() => props.node.textContent || '');
const parsed = computed(() => parseVariableValue(currentValue.value, options.value));
const selectedSet = computed(() => new Set(parsed.value.selected));

// The trigger shows the stored value (default when empty), with the same
// "not in records" replacement as the rendered/copied note text.
const triggerLabel = computed(() =>
  formatVariableDisplay(currentValue.value, props.node.attrs.default)
);

// Local buffer for the custom input; seeded on open only so typing is never
// clobbered by the reactive round-trip of a commit.
const customDraft = ref('');

function writeValue(next) {
  const pos = props.getPos();
  if (typeof pos !== 'number') return;
  const { state, view } = props.editor;
  const node = state.doc.nodeAt(pos);
  if (!node || node.type.name !== 'variable') return;

  const start = pos + 1;
  const end = pos + node.nodeSize - 1;
  let tr = state.tr;
  if (next) {
    // '\n' in a value becomes a real hardBreak (never a literal newline in a
    // text node — DOM re-parsing collapses those to spaces).
    const content = textToInline(next).map(n =>
      n.type === 'hardBreak'
        ? state.schema.nodes.hardBreak.create()
        : state.schema.text(n.text)
    );
    tr = tr.replaceWith(start, end, content);
  } else if (end > start) {
    tr = tr.delete(start, end);
  }
  view.dispatch(tr);
}

function commit(nextSelected) {
  const next = composeVariableValue(nextSelected, customDraft.value, options.value);
  if (next !== currentValue.value) writeValue(next);
}

function toggleOption(opt) {
  const next = selectedSet.value.has(opt)
    ? parsed.value.selected.filter(o => o !== opt)
    : [...parsed.value.selected, opt];
  commit(next); // popover stays open for multi-select
}

function commitCustom() {
  commit(parsed.value.selected);
}

function done() {
  commitCustom();
  isOpen.value = false;
}

function open() {
  const el = trigger.value?.$el || trigger.value;
  if (!el?.getBoundingClientRect) return;
  customDraft.value = parsed.value.custom;
  const rect = el.getBoundingClientRect();
  const viewportH = window.innerHeight;
  const viewportW = window.innerWidth;
  // options + divider + custom input row
  const estHeight = Math.min(options.value.length * 36 + 88, 320);
  const spaceBelow = viewportH - rect.bottom;
  const top = spaceBelow < estHeight + 12 && rect.top > estHeight
    ? rect.top - estHeight - 4
    : rect.bottom + 4;
  const left = Math.max(8, Math.min(rect.left, viewportW - 240));
  popoverStyle.top = `${top}px`;
  popoverStyle.left = `${left}px`;
  popoverStyle.minWidth = `${Math.max(rect.width, 200)}px`;
  isOpen.value = true;
}

function close() {
  if (!isOpen.value) return;
  // Commit the draft on every close path (outside click, Escape, scroll,
  // resize) so typed custom text is never lost.
  commitCustom();
  isOpen.value = false;
}

function toggle() {
  if (isOpen.value) close();
  else open();
}

function onDocumentClick() {
  if (isOpen.value) close();
}

function onDocumentKeydown(e) {
  if (e.key === 'Escape' && isOpen.value) close();
}

function onDocumentScroll(e) {
  if (!isOpen.value) return;
  if (popover.value?.contains(e.target)) return;
  close();
}

onMounted(() => {
  document.addEventListener('click', onDocumentClick);
  document.addEventListener('keydown', onDocumentKeydown);
  window.addEventListener('resize', close);
  window.addEventListener('scroll', onDocumentScroll, true);
});

onBeforeUnmount(() => {
  document.removeEventListener('click', onDocumentClick);
  document.removeEventListener('keydown', onDocumentKeydown);
  window.removeEventListener('resize', close);
  window.removeEventListener('scroll', onDocumentScroll, true);
});
</script>
