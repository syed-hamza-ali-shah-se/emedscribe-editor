<template>
  <NodeViewWrapper
    as="span"
    ref="trigger"
    :data-variable-key="node.attrs.key"
    class="emeds-variable emeds-variable-picker"
    :class="{ 'is-open': isOpen, 'is-empty': !answer }"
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
      <ul class="emeds-picker-options" role="listbox" aria-multiselectable="true" :aria-label="node.attrs.label || node.attrs.key">
        <li
          v-if="previous"
          class="emeds-picker-option emeds-picker-previous"
          :class="{ 'is-selected': answer === previous }"
          role="option"
          :aria-selected="answer === previous"
          tabindex="-1"
          @click="takePrevious"
          @keydown.enter.prevent="takePrevious"
          @keydown.space.prevent="takePrevious"
          @keydown.down.prevent="$event.currentTarget.nextElementSibling?.focus()"
        >
          <span class="emeds-picker-check">{{ answer === previous ? '✓' : '' }}</span>
          <span class="emeds-picker-label">{{ previous }}</span>
          <span class="emeds-picker-tag">last visit</span>
        </li>
        <li
          v-for="opt in options"
          :key="opt"
          class="emeds-picker-option"
          :class="{ 'is-selected': selectedSet.has(opt) }"
          role="option"
          :aria-selected="selectedSet.has(opt)"
          tabindex="-1"
          @click="toggleOption(opt)"
          @keydown.enter.prevent="toggleOption(opt)"
          @keydown.space.prevent="toggleOption(opt)"
          @keydown.down.prevent="$event.currentTarget.nextElementSibling?.focus()"
          @keydown.up.prevent="$event.currentTarget.previousElementSibling?.focus()"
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
import { ref, computed, nextTick, reactive, onMounted, onBeforeUnmount } from 'vue';
import { NodeViewWrapper, nodeViewProps } from '@tiptap/vue-3';
import {
  formatVariableDisplay,
  parseVariableValue,
  composeVariableValue,
} from '../core/values.js';
import { focusAfterVariable } from './focusAfterVariable.js';
import { writeVariableValue } from './writeVariableValue.js';

const props = defineProps(nodeViewProps);

const trigger = ref(null);
const popover = ref(null);
const isOpen = ref(false);
const popoverStyle = reactive({ top: '0px', left: '0px', minWidth: '160px' });

const options = computed(() => props.node.attrs.options || []);
// The document editor's Ask again field: the last visit's answer, listed first.
const previous = computed(() => {
  const { previous: text } = props.node.attrs;
  return typeof text === 'string' && text.trim() && text.trim() !== props.extension.options?.blank ? text : '';
});

// Checkbox + custom state is always derived from the node's current text
// content, so the popover reflects saved values (reopened notes, follow-ups)
// without any duplicated state.
const currentValue = computed(() => props.node.textContent || '');
// The document editor's blank (`***`) is no answer, so a choice replaces it.
const answer = computed(() => (currentValue.value.trim() === props.extension.options?.blank ? '' : currentValue.value));
const parsed = computed(() => parseVariableValue(answer.value, options.value));
const selectedSet = computed(() => new Set(parsed.value.selected));

// The trigger shows the stored value (default when empty), with the same
// "not in records" replacement as the rendered/copied note text.
const triggerLabel = computed(() =>
  formatVariableDisplay(currentValue.value, props.node.attrs.default)
);

// Local buffer for the custom input; seeded on open only so typing is never
// clobbered by the reactive round-trip of a commit.
const customDraft = ref('');

function commit(nextSelected) {
  const next = composeVariableValue(nextSelected, customDraft.value, options.value);
  if (next !== answer.value) writeVariableValue(props.editor, props.getPos, next);
}

// Every dropdown takes several choices and stays open while they are ticked, 'select' too, as in v0.9.0.
function toggleOption(opt) {
  const next = selectedSet.value.has(opt)
    ? parsed.value.selected.filter(o => o !== opt)
    : [...parsed.value.selected, opt];
  commit(next);
}

function commitCustom() {
  commit(parsed.value.selected);
}

function takePrevious() {
  props.editor.commands.takePrevious?.(props.getPos(), { replace: true });
  finish();
}

function done() {
  commitCustom();
  finish();
}

// Opened by keyboard, the list takes the focus and gives it back once the user is done with it.
let byKeyboard = false;

function finish() {
  isOpen.value = false;
  if (byKeyboard) focusAfterVariable(props.editor, props.getPos);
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

function toggle(event) {
  if (isOpen.value) {
    close();
    return;
  }
  open();
  byKeyboard = event.detail === 0;
  if (byKeyboard) nextTick(() => popover.value?.querySelector('[role=option], input')?.focus());
}

function onDocumentClick() {
  if (isOpen.value) close();
}

function onDocumentKeydown(e) {
  if (e.key === 'Escape' && isOpen.value) done();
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
