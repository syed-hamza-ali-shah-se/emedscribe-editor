<template>
  <NodeViewWrapper
    as="span"
    ref="chip"
    :data-variable-key="node.attrs.key"
    class="emeds-variable emeds-variable-chip"
    :class="{ 'is-open': isOpen }"
    role="button"
    tabindex="0"
    contenteditable="false"
    :title="node.attrs.label || node.attrs.key"
    @click.stop="toggle"
    @keydown.enter.prevent="toggle"
  >{{ chipText }}<span v-if="kindBadge" class="emeds-chip-kind">{{ kindBadge }}</span></NodeViewWrapper>

  <Teleport to="body">
    <div
      v-if="isOpen"
      ref="popover"
      class="emeds-inspector"
      :style="popoverStyle"
      @click.stop
      @mousedown.stop
    >
      <div class="emeds-inspector-row">
        <label class="emeds-inspector-label">Key</label>
        <input v-model="draft.key" :disabled="readOnly" type="text" class="emeds-inspector-input" spellcheck="false" />
      </div>
      <div class="emeds-inspector-row">
        <label class="emeds-inspector-label">Label</label>
        <input v-model="draft.label" :disabled="readOnly" type="text" class="emeds-inspector-input" placeholder="Shown instead of the key (optional)" />
      </div>
      <div class="emeds-inspector-row">
        <label class="emeds-inspector-label">Kind</label>
        <select v-model="draft.kind" :disabled="readOnly" class="emeds-inspector-input">
          <option v-for="kind in kinds" :key="kind" :value="kind">{{ labels[kind] }}</option>
        </select>
      </div>

      <div v-if="hasOptions" class="emeds-inspector-row">
        <label class="emeds-inspector-label">Options</label>
        <ul class="emeds-inspector-options">
          <li v-for="(opt, i) in draft.options" :key="i" class="emeds-inspector-option">
            <span class="emeds-inspector-option-text">{{ opt }}</span>
            <span v-if="!readOnly" class="emeds-inspector-option-actions">
              <button type="button" title="Move up" :disabled="i === 0" @click="moveOption(i, -1)">↑</button>
              <button type="button" title="Move down" :disabled="i === draft.options.length - 1" @click="moveOption(i, 1)">↓</button>
              <button type="button" title="Remove" @click="removeOption(i)">✕</button>
            </span>
          </li>
        </ul>
        <div v-if="!readOnly" class="emeds-inspector-add">
          <input
            v-model="optionDraft"
            type="text"
            class="emeds-inspector-input"
            placeholder="Add option…"
            @keydown.enter.prevent="addOption"
          />
          <button type="button" class="emeds-inspector-add-btn" @click="addOption">Add</button>
        </div>
      </div>

      <div class="emeds-inspector-row">
        <label class="emeds-inspector-label">Default</label>
        <input v-model="draft.default" :disabled="readOnly" type="text" class="emeds-inspector-input" placeholder="Used when the value is empty" />
      </div>

      <div v-if="followupRules" class="emeds-inspector-row">
        <label class="emeds-inspector-label">In a follow-up</label>
        <select v-model="draft.followup" :disabled="readOnly" class="emeds-inspector-input" aria-label="In a follow-up">
          <option value="">Not set</option>
          <option v-for="(label, rule) in followupRules" :key="rule" :value="rule">{{ label }}</option>
        </select>
      </div>

      <div class="emeds-inspector-actions">
        <button v-if="!readOnly" type="button" class="emeds-inspector-remove" @click="removeVariable">Remove variable</button>
        <span class="emeds-inspector-spacer"></span>
        <button type="button" class="emeds-picker-done" @click="done()">{{ readOnly ? 'Close' : 'Done' }}</button>
      </div>
    </div>
  </Teleport>
</template>

<script setup>
// Template-mode node view: the variable renders as a key/label chip;
// clicking it opens the inspector where key/kind/options/default/label are
// edited. Everything is drafted locally and committed to the node attrs when
// the inspector closes, so half-typed edits never hit the document.
import { ref, computed, nextTick, reactive, onMounted, onBeforeUnmount } from 'vue';
import { NodeViewWrapper, nodeViewProps } from '@tiptap/vue-3';
import { sanitizeVariableKey } from '../plugins/variableInsert.js';
import { focusAfterVariable } from './focusAfterVariable.js';

const KIND_LABELS = {
  text: 'Text (typed in place)',
  select: 'Dropdown (single choice)',
  multiselect: 'Dropdown (multiple choices)',
  checkbox: 'Checkbox',
  date: 'Date',
};

const props = defineProps(nodeViewProps);

const labels = { ...KIND_LABELS, ...props.extension.options?.kindLabels };
// Only the document editor's fields have a follow-up rule.
const followupRules = props.extension.options?.followupRules || null;
const ruleOf = attrs => (followupRules && Object.hasOwn(followupRules, attrs.followup) ? attrs.followup : '');
const offeredKinds = props.extension.options?.kinds || ['text', 'select', 'multiselect'];
// A kind no longer offered still shows on the field that has it.
const kinds = computed(() => (offeredKinds.includes(props.node.attrs.kind) ? offeredKinds : [...offeredKinds, props.node.attrs.kind]));

const chip = ref(null);
const popover = ref(null);
const isOpen = ref(false);
const popoverStyle = reactive({ top: '0px', left: '0px', minWidth: '280px' });

const readOnly = computed(() => !props.editor.isEditable);
const chipText = computed(() => props.node.attrs.label || props.node.attrs.key || '?');
const kindBadge = computed(() => {
  const kind = props.node.attrs.kind;
  if (kind === 'select') return '▾';
  if (kind === 'multiselect') return '▾▾';
  if (kind === 'checkbox') return '☑';
  if (kind === 'date') return '◷';
  return '';
});

const draft = reactive({ key: '', label: '', kind: 'text', options: [], default: '', followup: '' });
const optionDraft = ref('');
const hasOptions = computed(() => draft.kind === 'select' || draft.kind === 'multiselect');

function addOption() {
  const opt = optionDraft.value.trim();
  if (opt && !draft.options.includes(opt)) draft.options.push(opt);
  optionDraft.value = '';
}

function removeOption(i) {
  draft.options.splice(i, 1);
}

function moveOption(i, delta) {
  const j = i + delta;
  if (j < 0 || j >= draft.options.length) return;
  [draft.options[i], draft.options[j]] = [draft.options[j], draft.options[i]];
}

function commit() {
  if (readOnly.value) return;
  addOption(); // don't lose an option typed but not yet added
  const { attrs } = props.node;
  const key = sanitizeVariableKey(draft.key) || attrs.key;
  // A default that was empty before stays so: a template someone only looks at must not change.
  const blank = attrs.default || draft.kind !== attrs.kind ? props.extension.options?.blank : '';
  props.updateAttributes({
    key,
    kind: draft.kind,
    options: hasOptions.value ? [...draft.options] : [],
    default: draft.default.trim() || blank || '',
    label: draft.label.trim() || null,
    // Not set leaves the attribute out, unless the field had a value no choice shows.
    ...(followupRules ? { followup: draft.followup || (ruleOf(attrs) ? undefined : attrs.followup) } : {}),
  });
}

function removeVariable() {
  isOpen.value = false;
  props.deleteNode();
}

// Opened by keyboard, the settings take the focus and give it back once the user is done with them; Escape always gives it back.
let byKeyboard = false;

function done(refocus = byKeyboard) {
  commit();
  isOpen.value = false;
  if (refocus) focusAfterVariable(props.editor, props.getPos);
}

function open() {
  const attrs = props.node.attrs;
  draft.key = attrs.key || '';
  draft.label = attrs.label || '';
  draft.kind = attrs.kind || 'text';
  draft.options = [...(attrs.options || [])];
  draft.default = attrs.default || '';
  draft.followup = ruleOf(attrs);
  optionDraft.value = '';

  const el = chip.value?.$el || chip.value;
  if (!el?.getBoundingClientRect) return;
  const rect = el.getBoundingClientRect();
  const estHeight = 340;
  const spaceBelow = window.innerHeight - rect.bottom;
  const top = spaceBelow < estHeight + 12 && rect.top > estHeight
    ? rect.top - estHeight - 4
    : rect.bottom + 4;
  popoverStyle.top = `${top}px`;
  popoverStyle.left = `${Math.max(8, Math.min(rect.left, window.innerWidth - 320))}px`;
  isOpen.value = true;
}

function close() {
  if (!isOpen.value) return;
  // Commit on every close path (outside click, Escape, scroll) so edits are
  // never silently dropped.
  commit();
  isOpen.value = false;
}

function toggle(event) {
  if (isOpen.value) {
    close();
    return;
  }
  open();
  byKeyboard = event.detail === 0;
  if (byKeyboard) nextTick(() => popover.value?.querySelector('input')?.focus());
}

function onDocumentClick() {
  if (isOpen.value) close();
}

function onDocumentKeydown(e) {
  if (e.key === 'Escape' && isOpen.value) done(true);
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
