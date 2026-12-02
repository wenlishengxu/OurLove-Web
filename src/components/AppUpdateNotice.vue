<script setup lang="ts">
import { onBeforeUnmount, onMounted, watch } from 'vue'
import { useRoute } from 'vue-router'
import { availablePageVersion, checkPageVersion, refreshWebsite } from '@/lib/appUpdates'

const route = useRoute()
function check() {
  void checkPageVersion()
}
watch(() => route.fullPath, check)
onMounted(() => {
  check()
  window.addEventListener('focus', check)
  window.addEventListener('online', check)
  document.addEventListener('visibilitychange', check)
})
onBeforeUnmount(() => {
  window.removeEventListener('focus', check)
  window.removeEventListener('online', check)
  document.removeEventListener('visibilitychange', check)
})
</script>
<template>
  <aside v-if="availablePageVersion" class="app-update" role="status">
    <div>
      <span>网站有新版本</span
      ><button class="btn secondary" type="button" @click="refreshWebsite">立即更新</button>
    </div>
  </aside>
</template>
<style scoped>
.app-update {
  background: var(--tint);
  border-bottom: 1px solid var(--line);
}
.app-update > div {
  max-width: 1180px;
  margin: 0 auto;
  padding: 8px 18px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  font-size: 0.9rem;
}
</style>
