<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { acquireImage } from '@/api/photoImages'
import AppIcon from './AppIcon.vue'

const props = withDefaults(defineProps<{ id: string; original?: boolean; alt?: string }>(), {
  original: false,
  alt: '珍藏的照片',
})
const root = ref<HTMLElement>()
const visible = ref(false)
const url = ref('')
const failed = ref(false)
const emit = defineEmits<{ decoded: [image: HTMLImageElement] }>()
function imageError() {
  failed.value = true
  url.value = ''
}
let observer: IntersectionObserver | undefined
onMounted(() => {
  if (!('IntersectionObserver' in window)) {
    visible.value = true
    return
  }
  observer = new IntersectionObserver(
    ([item]) => {
      if (item?.isIntersecting) {
        visible.value = true
        observer?.disconnect()
      }
    },
    { rootMargin: '160px' },
  )
  if (root.value) observer.observe(root.value)
})
watch(
  () => [visible.value, props.id, props.original] as const,
  ([shown, id, original], _, cleanup) => {
    url.value = ''
    failed.value = false
    if (!shown || !id) return
    let active = true
    const resource = acquireImage(id, original)
    cleanup(() => {
      active = false
      resource.release()
    })
    resource.ready
      .then((src) => {
        if (active) url.value = src
      })
      .catch(() => {
        if (active) failed.value = true
      })
  },
  { immediate: true },
)
onBeforeUnmount(() => observer?.disconnect())
</script>
<template>
  <span ref="root" class="photo-image" :class="{ 'photo-original': original }">
    <img
      v-if="url"
      :src="url"
      :alt="alt"
      decoding="async"
      @load="emit('decoded', $event.target as HTMLImageElement)"
      @error="imageError"
    />
    <span
      v-else-if="failed"
      class="photo-placeholder"
      role="img"
      :aria-label="alt + '，图片暂不可用'"
      ><AppIcon name="photos" /><small>{{ original ? '原图暂不可用' : '暂无预览' }}</small></span
    >
    <span v-else class="photo-placeholder" role="status" aria-label="正在加载照片"
      ><AppIcon name="photos"
    /></span>
  </span>
</template>
<style scoped>
.photo-image {
  display: block;
  position: relative;
  overflow: hidden;
  width: 100%;
  height: 100%;
  min-height: 1px;
  background: var(--photo-paper, #f2e8e0);
}
.photo-image img {
  width: 100%;
  height: 100%;
  display: block;
  object-fit: cover;
}
.photo-original img {
  object-fit: contain;
}
.photo-placeholder {
  height: 100%;
  min-height: 32px;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-direction: column;
  gap: 5px;
  color: #775f59;
}
.photo-placeholder svg {
  width: 22px;
  height: 22px;
}
</style>
