<script setup lang="ts">
defineProps<{ loading?: boolean; error?: string; empty?: boolean; title?: string; text?: string }>()
defineEmits<{ retry: [] }>()
</script>
<template>
  <div v-if="loading" class="loading-state" role="status" aria-label="正在加载">
    <div v-for="i in 3" :key="i" class="skeleton"></div>
    <span>正在翻开我们的故事…</span>
  </div>
  <div v-else-if="error" class="notice error" role="alert">
    <p>{{ error }}</p>
    <button class="btn secondary" @click="$emit('retry')">重新加载</button>
  </div>
  <div v-else-if="empty" class="empty-state">
    <span class="empty-flower" aria-hidden="true">✳</span>
    <h3>{{ title || '故事从这里开始' }}</h3>
    <p>{{ text || '还没有记录。把值得珍藏的第一刻，留在这里吧。' }}</p>
    <slot />
  </div>
</template>
