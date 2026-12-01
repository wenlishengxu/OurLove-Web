<script setup lang="ts">
import { ref, watch } from 'vue'
import { listPhotos } from '@/api/photos'
import { errorText } from '@/lib/feedback'
import type { Photo } from '@/types/models'
import AppModal from './AppModal.vue'
import AppIcon from './AppIcon.vue'
import PhotoImage from './PhotoImage.vue'
import PhotoUpload from './PhotoUpload.vue'
import PaginationBar from './PaginationBar.vue'
import PageState from './PageState.vue'
const model = defineModel<string[]>({ required: true })
const props = withDefaults(defineProps<{ limit?: number }>(), { limit: 20 })
const open = ref(false),
  upload = ref(false),
  uploading = ref(false),
  loading = ref(false)
const error = ref(''),
  page = ref(0),
  total = ref(0)
const rows = ref<Photo[]>([]),
  draft = ref<string[]>([])
let request = 0
async function load() {
  const id = ++request
  loading.value = true
  error.value = ''
  try {
    const result = await listPhotos({ page: page.value, size: 12 })
    if (id === request) {
      rows.value = result.rows
      total.value = result.count
    }
  } catch (e) {
    if (id === request) error.value = errorText(e)
  } finally {
    if (id === request) loading.value = false
  }
}
function choose() {
  draft.value = [...model.value]
  upload.value = false
  open.value = true
  page.value = 0
  void load()
}
function toggle(id: string) {
  if (draft.value.includes(id)) draft.value = draft.value.filter((item) => item !== id)
  else if (props.limit === 1) draft.value = [id]
  else if (draft.value.length < props.limit) draft.value.push(id)
}
function uploaded(photo: Photo) {
  if (!draft.value.includes(photo.id)) toggle(photo.id)
  rows.value = [photo, ...rows.value.filter((p) => p.id !== photo.id)].slice(0, 12)
  total.value++
}
function close() {
  if (!uploading.value) open.value = false
}
watch(open, (active) => {
  if (!active) {
    request++
    rows.value = []
  }
})
function switchToAlbum() {
  upload.value = false
  void load()
}
function changePage(value: number) {
  page.value = value
  void load()
}
function applySelection() {
  model.value = [...draft.value]
  close()
}
</script>
<template>
  <div class="photo-picker">
    <div v-if="model.length" class="picked-items">
      <div v-for="id in model" :key="id" class="picked">
        <PhotoImage :id="id" /><button
          type="button"
          aria-label="移除这张照片"
          @click="model = model.filter((value) => value !== id)"
        >
          ×
        </button>
      </div>
    </div>
    <button type="button" class="btn secondary" @click="choose">
      <AppIcon name="photos" /> {{ model.length ? '更改照片' : '选择或上传照片' }}
    </button>
    <Teleport to="body"
      ><AppModal :open="open" :busy="uploading" title="选择照片" wide @close="close">
        <div v-if="open" class="picker-body">
          <div class="picker-toolbar">
            <button
              type="button"
              class="btn secondary"
              :aria-pressed="!upload"
              :disabled="uploading"
              @click="switchToAlbum"
            >
              从相册选择</button
            ><button
              type="button"
              class="btn secondary"
              :aria-pressed="upload"
              :disabled="uploading"
              @click="upload = true"
            >
              上传新照片
            </button>
          </div>
          <PhotoUpload
            v-if="upload"
            :max-files="limit === 1 ? 1 : Math.max(1, limit - draft.length)"
            :disabled="limit > 1 && draft.length >= limit"
            @busy="uploading = $event"
            @uploaded="uploaded"
          />
          <template v-else
            ><PageState
              :loading="loading"
              :error="error"
              :empty="!rows.length"
              title="相册里还没有照片"
              text="可以在这里上传第一张照片。"
              @retry="load" />
            <div v-if="!loading && !error" class="picker-grid">
              <button
                v-for="photo in rows"
                :key="photo.id"
                type="button"
                :aria-pressed="draft.includes(photo.id)"
                :disabled="limit !== 1 && !draft.includes(photo.id) && draft.length >= limit"
                :aria-label="photo.caption || '选择这张照片'"
                @click="toggle(photo.id)"
              >
                <PhotoImage :id="photo.id" :alt="photo.caption || '相册照片'" /><span
                  v-if="draft.includes(photo.id)"
                  >✓</span
                >
              </button>
            </div>
            <PaginationBar
              :page="page"
              :total="total"
              :size="12"
              :disabled="loading"
              @change="changePage"
          /></template>
          <div class="picker-footer">
            <span>已选 {{ draft.length }} / {{ limit }} 张</span
            ><button
              type="button"
              class="btn primary"
              :disabled="uploading"
              @click="applySelection"
            >
              使用所选照片
            </button>
          </div>
        </div>
      </AppModal></Teleport
    >
  </div>
</template>
<style scoped>
.picked-items,
.picker-toolbar,
.picker-footer {
  display: flex;
  gap: 0.65rem;
  align-items: center;
  flex-wrap: wrap;
  margin: 0.6rem 0;
}
.picked {
  position: relative;
  width: 64px;
  height: 64px;
}
.picked > .photo-image {
  border-radius: 8px;
}
.picked button {
  position: absolute;
  right: -3px;
  top: -3px;
  border: 0;
  border-radius: 50%;
  background: #40271e;
  color: white;
  min-width: 22px;
  min-height: 22px;
}
.picker-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(82px, 1fr));
  gap: 0.6rem;
  margin: 1rem 0;
}
.picker-grid button {
  position: relative;
  aspect-ratio: 1;
  padding: 0;
  overflow: hidden;
  border: 2px solid transparent;
  border-radius: 10px;
}
.picker-grid button[aria-pressed='true'] {
  border-color: #ad5b52;
}
.picker-grid span:not(.photo-image) {
  position: absolute;
  top: 3px;
  right: 4px;
  background: #8d4f49;
  color: white;
  border-radius: 50%;
  padding: 0 5px;
}
.picker-footer {
  justify-content: space-between;
  margin-top: 1rem;
}
.picker-toolbar [aria-pressed='true'] {
  background: #f4e3dd;
}
</style>
