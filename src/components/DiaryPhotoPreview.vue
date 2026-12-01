<script setup lang="ts">
import { computed } from 'vue'
import PhotoImage from './PhotoImage.vue'

const props = withDefaults(defineProps<{ photos: string[]; limit?: number; compact?: boolean }>(), {
  limit: 3,
  compact: false,
})
const visible = computed(() => props.photos.slice(0, props.limit))
</script>
<template>
  <span v-if="visible.length" class="diary-previews" :class="{ compact }">
    <span v-for="(id, index) in visible" :key="id + index" class="diary-preview">
      <PhotoImage :id="id" :alt="'日记配图预览 ' + (index + 1)" />
      <span
        v-if="index === visible.length - 1 && photos.length > visible.length"
        class="more-photos"
        :aria-label="'共 ' + photos.length + ' 张配图'"
        >+{{ photos.length - visible.length }}</span
      >
    </span>
  </span>
</template>
<style scoped>
.diary-previews {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}
.diary-preview {
  position: relative;
  display: block;
  overflow: hidden;
  border-radius: 9px;
  width: 112px;
  height: 88px;
}
.compact .diary-preview {
  width: 80px;
  height: 68px;
}
.more-photos {
  position: absolute;
  right: 4px;
  bottom: 4px;
  background: #352b2cbb;
  color: white;
  border-radius: 5px;
  padding: 0 5px;
  font-size: 0.8rem;
}
@media (max-width: 600px) {
  .diary-preview {
    width: 88px;
    height: 76px;
  }
  .compact .diary-preview {
    width: 72px;
    height: 64px;
  }
}
</style>
