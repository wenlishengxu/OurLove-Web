<script setup lang="ts">
defineProps<{ page: number; total: number; size?: number; disabled?: boolean }>()
defineEmits<{ change: [page: number] }>()
</script>
<template>
  <nav v-if="total > (size || 20)" class="pagination" aria-label="分页">
    <button
      type="button"
      class="btn secondary"
      :disabled="disabled || page === 0"
      @click="$emit('change', page - 1)"
    >
      上一页</button
    ><span>{{ page + 1 }} / {{ Math.ceil(total / (size || 20)) }}</span
    ><button
      type="button"
      class="btn secondary"
      :disabled="disabled || (page + 1) * (size || 20) >= total"
      @click="$emit('change', page + 1)"
    >
      下一页
    </button>
  </nav>
</template>
