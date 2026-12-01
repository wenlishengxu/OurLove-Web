<script setup lang="ts">
import { ref, watch, nextTick, onBeforeUnmount, useId } from 'vue'
import AppIcon from './AppIcon.vue'
const props = defineProps<{ open: boolean; title: string; wide?: boolean; busy?: boolean }>()
const emit = defineEmits<{ close: [] }>()
const dialog = ref<HTMLDialogElement>()
const titleId = useId()
let previous: HTMLElement | null = null
watch(
  () => props.open,
  async (open) => {
    await nextTick()
    if (open !== props.open || !dialog.value) return
    if (open) {
      previous = document.activeElement as HTMLElement
      if (!dialog.value.open) dialog.value.showModal()
      dialog.value.querySelector<HTMLElement>('input:not([type="file"]), textarea, select')?.focus()
    } else {
      dialog.value.close()
      previous?.focus()
      previous = null
    }
  },
  { immediate: true },
)
onBeforeUnmount(() => {
  dialog.value?.close()
  previous?.focus()
})
</script>
<template>
  <dialog
    ref="dialog"
    class="modal"
    :class="{ wide }"
    :aria-labelledby="titleId"
    @cancel.prevent="!busy && emit('close')"
  >
    <header class="modal-header">
      <h2 :id="titleId">{{ title }}</h2>
      <button
        type="button"
        class="icon-btn"
        aria-label="关闭"
        :disabled="busy"
        @click="emit('close')"
      >
        <AppIcon name="close" />
      </button>
    </header>
    <slot />
  </dialog>
</template>
