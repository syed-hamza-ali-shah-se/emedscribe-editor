<template>
  <NodeViewWrapper
    as="span"
    :data-variable-key="node.attrs.key"
    class="emeds-variable emeds-variable-input"
    :class="{ 'is-empty': !value }"
    :role="isDate ? 'button' : 'checkbox'"
    :aria-checked="isDate ? undefined : value ? value === CHECKED : 'mixed'"
    :aria-label="`${node.attrs.label || node.attrs.key}${isDate ? `: ${value || 'blank'}` : ''}`"
    tabindex="0"
    contenteditable="false"
    @click="activate"
    @keydown.enter.prevent="activate"
    @keydown.space.prevent="activate"
  >{{ value || BLANK }}<input
      v-if="isDate"
      ref="picker"
      type="date"
      class="emeds-date-input"
      tabindex="-1"
      aria-hidden="true"
      :value="isoDate"
      @change="onDate"
    /></NodeViewWrapper>
</template>

<script setup>
import { computed, ref } from 'vue';
import { NodeViewWrapper, nodeViewProps } from '@tiptap/vue-3';
import { focusAfterVariable } from '../views/focusAfterVariable.js';
import { writeVariableValue } from '../views/writeVariableValue.js';
import { BLANK, CHECKED, UNCHECKED } from './values.js';

const props = defineProps(nodeViewProps);
const picker = ref(null);

const value = computed(() => (props.node.textContent.trim() === BLANK ? '' : props.node.textContent));
const isDate = computed(() => props.node.attrs.kind === 'date');
const isoDate = computed(() => {
  const [, month, day, year] = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(value.value) || [];
  return year ? `${year}-${month}-${day}` : '';
});

function write(next) {
  writeVariableValue(props.editor, props.getPos, next);
}

function activate() {
  if (!props.editor.isEditable) return;
  if (isDate.value) picker.value.showPicker();
  else write(value.value === CHECKED ? UNCHECKED : CHECKED);
}

function onDate(event) {
  const [year, month, day] = event.target.value.split('-');
  write(day ? `${month}/${day}/${year}` : '');
  focusAfterVariable(props.editor, props.getPos);
}
</script>
