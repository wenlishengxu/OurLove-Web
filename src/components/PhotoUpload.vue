<script setup lang="ts">
import { onBeforeUnmount, ref } from 'vue'
import {
  beginPhotoUploadBatch,
  finishPhotoUploadBatch,
  prepareUpload,
  uploadPhoto,
  validateFile,
} from '@/api/photos'
import { errorText } from '@/lib/feedback'
import { bytes, today } from '@/utils/dates'
import type { Album, Photo } from '@/types/models'
import AppIcon from './AppIcon.vue'

const props = withDefaults(
  defineProps<{ albums?: Album[]; album?: string; maxFiles?: number; disabled?: boolean }>(),
  { albums: () => [], album: '', maxFiles: 100 },
)
const emit = defineEmits<{ uploaded: [photo: Photo]; busy: [value: boolean] }>()
type Job = {
  id: string
  file: File
  preview: string
  state: 'waiting' | 'uploading' | 'done' | 'failed'
  percent: number
  error: string
  payload?: Awaited<ReturnType<typeof prepareUpload>>
  options?: { album_id: string; taken_at: string; compress: boolean }
}
const jobs = ref<Job[]>([])
const selectedAlbum = ref(props.album)
const takenAt = ref(today())
const compress = ref(false)
const busy = ref(false)
const note = ref('')
let disposed = false
function add(event: Event) {
  const input = event.target as HTMLInputElement
  const incoming = Array.from(input.files || [])
  input.value = ''
  note.value = ''
  for (const file of incoming) {
    try {
      if (jobs.value.length >= props.maxFiles) throw new Error('提示：已达到本次选图数量上限。')
      validateFile(file)
      jobs.value.push({
        id: crypto.randomUUID(),
        file,
        preview: URL.createObjectURL(file),
        state: 'waiting',
        percent: 0,
        error: '',
      })
    } catch (e) {
      note.value = errorText(e)
    }
  }
}
function discard(job: Job) {
  URL.revokeObjectURL(job.preview)
  jobs.value = jobs.value.filter((item) => item.id !== job.id)
}
async function run(only?: string) {
  if (busy.value || props.disabled) return
  busy.value = true
  emit('busy', true)
  const round = jobs.value.filter((job) => (only ? job.id === only : job.state === 'waiting'))
  const batchId = crypto.randomUUID()
  let started = false
  try {
    await beginPhotoUploadBatch(
      batchId,
      round.map((job) => job.id),
    )
    started = true
    for (const job of round) {
      if (disposed) break
      if (only ? job.id !== only : job.state !== 'waiting') continue
      job.state = 'uploading'
      job.error = ''
      job.percent = 0
      try {
        job.options ??= {
          album_id: selectedAlbum.value,
          taken_at: takenAt.value,
          compress: compress.value,
        }
        job.payload ??= await prepareUpload(job.file, job.options.compress)
        if (disposed) break
        const photo = await uploadPhoto(
          {
            id: job.id,
            batch_id: batchId,
            ...job.payload,
            album_id: job.options.album_id,
            taken_at: job.options.taken_at,
          },
          (n) => {
            job.percent = n
          },
        )
        job.state = 'done'
        job.payload = undefined
        emit('uploaded', photo)
      } catch (e) {
        job.state = 'failed'
        job.error = errorText(e)
      }
    }
  } catch (error) {
    note.value = errorText(error)
  } finally {
    if (started) await finishPhotoUploadBatch(batchId).catch(() => undefined)
    busy.value = false
    emit('busy', false)
  }
}
onBeforeUnmount(() => {
  disposed = true
  for (const job of jobs.value) URL.revokeObjectURL(job.preview)
})
</script>
<template>
  <section class="photo-uploader">
    <label class="photo-file-zone" :class="{ muted: busy || disabled }">
      <AppIcon name="upload" /><strong>选择照片</strong
      ><span>JPG、PNG 或 WebP · 每张最多 10 MiB</span>
      <input
        type="file"
        :multiple="maxFiles > 1"
        accept="image/jpeg,image/png,image/webp"
        :disabled="busy || disabled"
        @change="add"
      />
    </label>
    <p v-if="note" role="alert" class="upload-error">{{ note }}</p>
    <template v-if="jobs.length">
      <div class="upload-fields">
        <label>拍摄日期<input v-model="takenAt" type="date" :disabled="busy" /></label>
        <label v-if="albums.length"
          >保存到<select v-model="selectedAlbum" :disabled="busy">
            <option value="">全部照片</option>
            <option v-for="a in albums" :key="a.id" :value="a.id">{{ a.name }}</option>
          </select></label
        >
      </div>
      <label class="photo-check"
        ><input v-model="compress" type="checkbox" :disabled="busy" /> 压缩保存（最长边 2400
        像素）</label
      >
      <p class="upload-hint">
        {{ compress ? '下载时将获得压缩后的版本。' : '保留原图，另存缩略图供浏览。' }}
      </p>
      <ul class="upload-list">
        <li v-for="job in jobs" :key="job.id">
          <img :src="job.preview" alt="上传预览" />
          <div>
            <strong>{{ job.file.name }}</strong
            ><small
              >{{ bytes(job.file.size) }} ·
              {{
                job.state === 'done'
                  ? '已上传'
                  : job.state === 'failed'
                    ? '未上传'
                    : job.state === 'uploading'
                      ? job.percent === 99
                        ? '正在保存'
                        : job.percent + '%'
                      : '等待上传'
              }}</small
            ><progress
              v-if="job.state === 'uploading'"
              :value="job.percent"
              max="100"
              aria-label="上传进度"
            ></progress
            ><span v-if="job.error" class="upload-error" role="alert">{{ job.error }}</span>
          </div>
          <button
            v-if="job.state === 'failed'"
            type="button"
            class="btn secondary"
            :disabled="busy"
            @click="run(job.id)"
          >
            重试
          </button>
          <button
            v-if="!busy && job.state !== 'done'"
            type="button"
            class="icon-btn"
            aria-label="从队列移除"
            @click="discard(job)"
          >
            <AppIcon name="close" />
          </button>
        </li>
      </ul>
      <button
        type="button"
        class="btn primary"
        :disabled="busy || disabled || !jobs.some((j) => j.state === 'waiting')"
        @click="run()"
      >
        {{ busy ? '正在上传…' : '开始上传' }}
      </button>
    </template>
  </section>
</template>
<style scoped>
.photo-file-zone {
  position: relative;
  display: grid;
  justify-items: center;
  gap: 0.45rem;
  border: 1px dashed #c3a39d;
  border-radius: 14px;
  background: #fdf8f3;
  padding: 1.3rem;
  color: #65443e;
  cursor: pointer;
}
.photo-file-zone > svg {
  width: 24px;
  height: 24px;
}
.photo-file-zone > span,
.upload-hint,
.upload-list small {
  font-size: 0.8rem;
  color: #715d56;
}
.photo-file-zone:focus-within {
  outline: 2px solid #9d5553;
}
.photo-file-zone input {
  position: absolute;
  inset: 0;
  opacity: 0;
  cursor: pointer;
  width: 100%;
  height: 100%;
}
.upload-fields {
  display: flex;
  gap: 1rem;
  flex-wrap: wrap;
  margin: 1rem 0;
}
.upload-fields > label {
  flex: 1;
  min-width: 140px;
}
.photo-check {
  display: flex;
  align-items: center;
  gap: 0.5rem;
}
.photo-check input {
  width: auto;
}
.upload-list {
  list-style: none;
  padding: 0;
  max-height: 36vh;
  overflow: auto;
}
.upload-list li {
  display: flex;
  gap: 0.6rem;
  align-items: center;
  padding: 0.5rem 0;
  border-top: 1px solid #eaded6;
}
.upload-list img {
  width: 48px;
  height: 48px;
  border-radius: 7px;
  object-fit: cover;
}
.upload-list li > div {
  flex: 1;
  min-width: 0;
}
.upload-list strong,
.upload-list small,
.upload-error {
  display: block;
  overflow-wrap: anywhere;
}
.upload-list strong {
  font-size: 0.86rem;
}
.upload-error {
  color: #983d39;
  font-size: 0.8rem;
}
</style>
