<script setup lang="ts">
import { computed } from 'vue'
import PhotoImage from './PhotoImage.vue'
import { journalBlocks, renderJournal } from '@/utils/journal'
const props = defineProps<{ content: string; photos: string[] }>()
const blocks = computed(() =>
  journalBlocks(props.content, props.photos).map((part) => ({
    ...part,
    value: part.kind === 'text' ? renderJournal(part.value) : part.value,
  })),
)
</script>
<template>
  <article class="journal-body">
    <template v-for="(part, index) in blocks" :key="index"
      ><div v-if="part.kind === 'text'" v-html="part.value"></div>
      <RouterLink v-else :to="{ path: '/photos', query: { photo: part.value } }" class="diary-photo"
        ><PhotoImage :id="part.value" alt="日记配图" /></RouterLink
    ></template>
  </article>
</template>
<style scoped>
.journal-body {
  line-height: 1.9;
  overflow-wrap: anywhere;
}
.journal-body :deep(:is(h1, h2, h3)) {
  margin: 1.1em 0 0.35em;
}
.journal-body :deep(blockquote) {
  margin-inline: 0;
  padding: 0.1em 1em;
  border-left: 3px solid var(--accent, #a45161);
}
.journal-body :deep(pre) {
  overflow-x: auto;
  background: #f6f1ed;
  padding: 1em;
  border-radius: 10px;
}
.journal-body :deep(table) {
  display: block;
  overflow-x: auto;
}
.journal-body :deep(td),
.journal-body :deep(th) {
  padding: 0.2em 0.6em;
  border: 1px solid #dccfc8;
}
.diary-photo {
  display: block;
  max-width: 600px;
  margin: 1em auto;
}
.diary-photo :deep(img) {
  width: 100%;
  max-height: 60vh;
  object-fit: contain;
}
</style>
