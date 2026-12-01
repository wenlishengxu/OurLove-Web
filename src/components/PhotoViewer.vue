<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import type { Album, Photo } from '@/types/models'
import { useAuthStore } from '@/stores/auth'
import { useSpaceStore } from '@/stores/space'
import {
  addGitThumbnail,
  deletePhoto,
  editPhoto,
  photoBlob,
  photoFilename,
  saveBlob,
} from '@/api/photos'
import { errorText } from '@/lib/feedback'
import { bytes, formatDate } from '@/utils/dates'
import PhotoImage from './PhotoImage.vue'
import AppIcon from './AppIcon.vue'
const props = defineProps<{ photo: Photo | null; albums: Album[]; prev: boolean; next: boolean }>()
const emit = defineEmits<{
  close: []
  step: [delta: number]
  changed: [photo: Photo]
  preview: [photo: Photo]
  removed: [id: string]
}>()
const auth = useAuthStore(),
  space = useSpaceStore()
const modal = ref<HTMLDialogElement>()
const editing = ref(false),
  deleting = ref(false),
  busy = ref(false)
const caption = ref(''),
  date = ref(''),
  album = ref(''),
  error = ref('')
const owner = computed(() => auth.user?.id === props.photo?.user_id)
const previewError = ref(false)
let decoded: HTMLImageElement | undefined
async function createPreview(image?: HTMLImageElement) {
  decoded = image || decoded
  const photo = props.photo
  if (!photo || !owner.value || photo.source !== 'git' || photo.thumbnail_path || !decoded) return
  previewError.value = false
  try {
    emit('preview', await addGitThumbnail(photo.id, decoded))
  } catch {
    if (props.photo?.id === photo.id) previewError.value = true
  }
}
let startX = 0,
  startY = 0
watch(
  () => props.photo,
  (photo, previous) => {
    previewError.value = false
    if (photo?.id !== previous?.id) decoded = undefined
    editing.value = false
    deleting.value = false
    error.value = ''
    if (photo) {
      caption.value = photo.caption
      date.value = photo.taken_at || ''
      album.value = photo.album_id || ''
      if (!modal.value?.open) modal.value?.showModal()
    } else {
      modal.value?.close()
    }
  },
  { flush: 'post' },
)
async function act(fn: () => Promise<void>) {
  if (busy.value) return
  error.value = ''
  busy.value = true
  try {
    await fn()
  } catch (e) {
    error.value = errorText(e)
  } finally {
    busy.value = false
  }
}
function download() {
  const photo = props.photo
  if (!photo) return
  if (decoded?.currentSrc.startsWith('blob:')) {
    const anchor = document.createElement('a')
    anchor.href = decoded.currentSrc
    anchor.download = photoFilename(photo)
    anchor.click()
    return
  }
  void act(async () => saveBlob(await photoBlob(photo.id, true), photoFilename(photo)))
}
function save() {
  const photo = props.photo
  if (photo)
    void act(async () => {
      const updated = await editPhoto(photo.id, {
        caption: caption.value.trim(),
        taken_at: date.value || null,
        album_id: album.value || null,
      })
      emit('changed', updated)
      editing.value = false
    })
}
function remove() {
  const photo = props.photo
  if (photo)
    void act(async () => {
      await deletePhoto(photo.id)
      emit('removed', photo.id)
    })
}
function navigate(delta: number) {
  if (!busy.value && !editing.value && !deleting.value && (delta < 0 ? props.prev : props.next))
    emit('step', delta)
}
function touchStart(e: TouchEvent) {
  const t = e.changedTouches[0]
  if (t) {
    startX = t.clientX
    startY = t.clientY
  }
}
function touchEnd(e: TouchEvent) {
  const t = e.changedTouches[0]
  if (!t) return
  const dx = t.clientX - startX
  if (Math.abs(dx) > 55 && Math.abs(dx) > Math.abs(t.clientY - startY) * 1.5)
    navigate(dx < 0 ? 1 : -1)
}
function close() {
  if (!busy.value) emit('close')
}
onBeforeUnmount(() => modal.value?.close())
</script>
<template>
  <dialog
    ref="modal"
    class="photo-lightbox"
    aria-label="全屏照片"
    @cancel.prevent="close"
    @keydown.left="navigate(-1)"
    @keydown.right="navigate(1)"
  >
    <template v-if="photo"
      ><header>
        <span>{{ formatDate(photo.taken_at || photo.created_at) }}</span
        ><button type="button" :disabled="busy" aria-label="关闭全屏照片" @click="close">
          <AppIcon name="close" />
        </button>
      </header>
      <div class="viewer-stage" @touchstart.passive="touchStart" @touchend.passive="touchEnd">
        <PhotoImage
          :id="photo.id"
          original
          :alt="photo.caption || '照片原图'"
          @decoded="createPreview"
        />
        <button
          v-if="prev"
          class="viewer-prev"
          type="button"
          aria-label="上一张"
          @click="navigate(-1)"
        >
          <AppIcon name="left" />
        </button>
        <button
          v-if="next"
          class="viewer-next"
          type="button"
          aria-label="下一张"
          @click="navigate(1)"
        >
          <AppIcon name="right" />
        </button>
      </div>
      <footer>
        <button v-if="previewError" type="button" @click="createPreview()">重试生成缩略图</button>
        <template v-if="editing"
          ><form class="viewer-form" @submit.prevent="save">
            <label>照片描述<input v-model="caption" maxlength="2000" /></label
            ><label>拍摄日期<input v-model="date" type="date" /></label
            ><label
              >所属相册<select v-model="album">
                <option value="">未分类</option>
                <option v-for="a in albums" :key="a.id" :value="a.id">{{ a.name }}</option>
              </select></label
            ><button :disabled="busy" type="submit">保存修改</button
            ><button type="button" :disabled="busy" @click="editing = false">取消</button>
          </form></template
        >
        <template v-else-if="deleting"
          ><p>确定删除这张照片？普通删除后，Git 历史提交中仍可能保留原始文件。</p>
          <button type="button" :disabled="busy" @click="remove">确定删除照片</button
          ><button type="button" :disabled="busy" @click="deleting = false">取消</button></template
        >
        <template v-else
          ><h2>{{ photo.caption || '未题名的照片' }}</h2>
          <p>
            {{ space.name(photo.user_id) }} · {{ photo.width }} × {{ photo.height }} ·
            {{ bytes(photo.size) }}
          </p>
          <div class="viewer-actions">
            <button type="button" :disabled="busy" @click="download">
              <AppIcon name="download" />下载原图</button
            ><button v-if="owner" type="button" :disabled="busy" @click="editing = true">
              编辑</button
            ><button v-if="owner" type="button" :disabled="busy" @click="deleting = true">
              删除
            </button>
          </div></template
        >
        <p v-if="error" role="alert">{{ error }}</p>
      </footer></template
    >
  </dialog>
</template>
<style scoped>
.photo-lightbox {
  position: fixed;
  inset: 0;
  border: 0;
  margin: 0;
  background: #251f1e;
  color: #fff;
  width: 100vw;
  height: 100dvh;
  max-width: none;
  max-height: none;
  padding: 0;
  overflow: auto;
  color-scheme: dark;
}
.photo-lightbox[open] {
  display: flex;
  flex-direction: column;
}
.photo-lightbox header,
.photo-lightbox footer {
  padding: 0.75rem clamp(1rem, 5vw, 5rem);
}
.photo-lightbox header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  background: #251f1e;
}
.viewer-stage {
  position: relative;
  min-height: 120px;
  flex: 1;
}
.viewer-stage > .photo-image {
  position: absolute;
  inset: 0;
  background: #171515;
}
.photo-lightbox button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.4rem;
  background: #423937;
  border: 1px solid #735e56;
  border-radius: 9px;
  min-height: 40px;
  padding: 0.4rem 0.8rem;
  color: white;
}
.photo-lightbox button svg {
  width: 20px;
  height: 20px;
}
.viewer-prev,
.viewer-next {
  position: absolute;
  top: 45%;
}
.viewer-prev {
  left: 1rem;
}
.viewer-next {
  right: 1rem;
}
.viewer-actions,
.viewer-form {
  display: flex;
  align-items: center;
  gap: 0.7rem;
  flex-wrap: wrap;
}
.viewer-form label {
  min-width: 140px;
  flex: 1;
}
.viewer-form input,
.viewer-form select {
  display: block;
  width: 100%;
  color: #251f1e;
  background: white;
}
.photo-lightbox h2 {
  font-size: 1.2rem;
  margin: 0;
  color: white;
  overflow-wrap: anywhere;
}
.photo-lightbox p {
  margin: 0.45rem 0;
  color: #e1cbc0;
}
.photo-lightbox footer {
  max-height: 45dvh;
  overflow: auto;
  padding-bottom: max(0.8rem, env(safe-area-inset-bottom));
}
</style>
