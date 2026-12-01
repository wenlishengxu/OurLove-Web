<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { list, remove, save } from '@/api/records'
import { deletePhoto, getPhoto, listPhotos, syncPhotos } from '@/api/photos'
import { supabase } from '@/lib/supabase'
import { confirmDelete, errorText, notifyError, success } from '@/lib/feedback'
import { useAuthStore } from '@/stores/auth'
import { formatDate } from '@/utils/dates'
import type { Album, Photo } from '@/types/models'
import AppIcon from '@/components/AppIcon.vue'
import AppModal from '@/components/AppModal.vue'
import PageState from '@/components/PageState.vue'
import PaginationBar from '@/components/PaginationBar.vue'
import PhotoImage from '@/components/PhotoImage.vue'
import PhotoUpload from '@/components/PhotoUpload.vue'
import PhotoViewer from '@/components/PhotoViewer.vue'

const route = useRoute(),
  router = useRouter(),
  auth = useAuthStore()
const albumId = computed(() => (typeof route.query.album === 'string' ? route.query.album : ''))
const albums = ref<Album[]>([]),
  photos = ref<Photo[]>([])
const currentAlbum = computed(() => albums.value.find((a) => a.id === albumId.value))
const page = ref(0),
  total = ref(0),
  pageSize = 24
const filterMode = ref<'all' | 'year' | 'month' | 'date'>('all'),
  filterValue = ref('')
const loading = ref(true),
  error = ref(''),
  albumError = ref('')
const syncing = ref(false),
  syncMessage = ref(''),
  syncError = ref(false)
const showUpload = ref(false),
  uploading = ref(false),
  changed = ref(false)
const showManager = ref(false),
  editingAlbum = ref(''),
  albumName = ref(''),
  description = ref(''),
  saving = ref(false),
  managerError = ref('')
const viewer = ref<Photo | null>(null)
const pending = ref<Array<{ id: string; status: string; created_at: string }>>([])
const viewerIndex = computed(() => photos.value.findIndex((p) => p.id === viewer.value?.id))
const prev = computed(() => viewerIndex.value >= 0 && (viewerIndex.value > 0 || page.value > 0))
const next = computed(
  () =>
    viewerIndex.value >= 0 &&
    (viewerIndex.value + 1 < photos.value.length || (page.value + 1) * pageSize < total.value),
)
let sequence = 0,
  deepLinkSequence = 0,
  disposed = false
function filter() {
  if (filterMode.value === 'all' || !filterValue.value) return {}
  return { [filterMode.value]: filterValue.value }
}
async function load() {
  const seq = ++sequence
  loading.value = true
  error.value = ''
  try {
    const result = await listPhotos({
      page: page.value,
      size: pageSize,
      album: albumId.value,
      ...filter(),
    })
    if (seq !== sequence || disposed) return
    photos.value = result.rows
    total.value = result.count
    if (!result.rows.length && page.value > 0) {
      page.value = Math.max(0, Math.ceil(result.count / pageSize) - 1)
      await load()
    }
  } catch (e) {
    if (seq === sequence) error.value = errorText(e)
  } finally {
    if (seq === sequence) loading.value = false
  }
}
async function loadAlbums() {
  const all: Album[] = []
  albumError.value = ''
  try {
    for (let p = 0; ; p++) {
      const part = await list('albums', { page: p, size: 100, order: 'name', ascending: true })
      all.push(...part.rows)
      if (all.length >= part.count || !part.rows.length) break
    }
    albums.value = all
  } catch (e) {
    albumError.value = errorText(e)
  }
}
async function checkPending() {
  if (!auth.user) return
  const { data, error: e } = await supabase
    .from('photos')
    .select('id,status,created_at')
    .eq('user_id', auth.user.id)
    .neq('status', 'ready')
    .order('created_at')
    .limit(100)
  if (!e && data) pending.value = data
}
async function discardPending(id: string) {
  if (
    !(await confirmDelete('确定清理这条未完成记录及其残留文件？Git 历史提交中仍可能保留原始文件。'))
  )
    return
  try {
    await deletePhoto(id)
    await checkPending()
    await load()
    success('已清理未完成记录')
  } catch (e) {
    notifyError(e)
  }
}
async function sync(auto = false) {
  if (syncing.value || !auth.user) return
  const key = 'ourlove:last-photo-sync:' + auth.user.id
  if (auto && Date.now() - Number(sessionStorage.getItem(key) || 0) < 600_000) return
  syncing.value = true
  syncError.value = false
  syncMessage.value = ''
  try {
    const result = await syncPhotos((n) => {
      syncMessage.value = '已收录 ' + n + ' 张照片'
    })
    sessionStorage.setItem(key, String(Date.now()))
    if (disposed) return
    syncMessage.value = result.imported
      ? '已同步 ' + result.imported + ' 张照片。'
      : auto
        ? ''
        : '相册已与私有仓库同步。'
    if (result.skipped) syncMessage.value += ' 此次跳过 ' + result.skipped + ' 项。'
    await load()
  } catch (e) {
    syncError.value = true
    syncMessage.value = errorText(e)
  } finally {
    syncing.value = false
  }
}
function selectAlbum(id: string) {
  void router.replace({ query: { ...route.query, album: id || undefined, photo: undefined } })
}
watch(albumId, () => {
  page.value = 0
  void load()
})
async function showFromLink() {
  const value = route.query.photo
  const seq = ++deepLinkSequence
  if (typeof value !== 'string' || !value) {
    viewer.value = null
    return
  }
  const found = photos.value.find((p) => p.id === value)
  if (found) {
    viewer.value = found
    return
  }
  try {
    const photo = await getPhoto(value)
    if (seq === deepLinkSequence && !disposed) viewer.value = photo
  } catch (e) {
    if (seq === deepLinkSequence && !disposed) {
      notifyError(e)
      hideViewer()
    }
  }
}
watch(() => route.query.photo, showFromLink)
function openViewer(photo: Photo) {
  viewer.value = photo
  void router.replace({ query: { ...route.query, photo: photo.id } })
}
function hideViewer() {
  viewer.value = null
  void router.replace({ query: { ...route.query, photo: undefined } })
}
async function step(delta: number) {
  if (loading.value) return
  let index = viewerIndex.value + delta
  if (index < 0 || index >= photos.value.length) {
    page.value += delta
    await load()
    if (error.value) {
      notifyError(new Error('提示：' + error.value))
      return
    }
    index = delta < 0 ? photos.value.length - 1 : 0
  }
  const next = photos.value[index]
  if (next) openViewer(next)
}
function resetForm(album?: Album) {
  editingAlbum.value = album?.id || ''
  albumName.value = album?.name || ''
  description.value = album?.description || ''
  managerError.value = ''
}
async function saveAlbum() {
  if (saving.value || !albumName.value.trim()) return
  saving.value = true
  managerError.value = ''
  try {
    const a = await save(
      'albums',
      { name: albumName.value.trim(), description: description.value.trim() },
      editingAlbum.value || undefined,
    )
    await loadAlbums()
    selectAlbum(a.id)
    showManager.value = false
    success('相册已保存')
  } catch (e) {
    managerError.value = errorText(e)
  } finally {
    saving.value = false
  }
}
async function removeAlbum(album: Album) {
  if (!window.confirm('确定删除相册“' + album.name + '”？其中的照片会保留在全部照片中。')) return
  saving.value = true
  try {
    await remove('albums', album.id)
    if (albumId.value === album.id) selectAlbum('')
    resetForm()
    await loadAlbums()
    await load()
    success('相册已删除')
  } catch (e) {
    managerError.value = errorText(e)
  } finally {
    saving.value = false
  }
}
async function closeUpload() {
  if (uploading.value) return
  showUpload.value = false
  if (changed.value) {
    page.value = 0
    await load()
    changed.value = false
  }
  await checkPending()
}
function setMode() {
  filterValue.value = ''
  page.value = 0
  void load()
}
function applyFilter() {
  page.value = 0
  void load()
}
async function removed() {
  hideViewer()
  await load()
  success('照片已删除')
}
async function edited(photo: Photo) {
  viewer.value = photo
  await load()
  success('照片信息已更新')
}
onMounted(async () => {
  await Promise.all([load(), loadAlbums(), checkPending()])
  if (disposed) return
  await showFromLink()
  if (!error.value && !disposed) void sync(true)
})
onBeforeUnmount(() => {
  disposed = true
  sequence++
  deepLinkSequence++
})
function openManager() {
  resetForm()
  showManager.value = true
}
function changePage(value: number) {
  page.value = value
  void load()
}
function refreshed(photo: Photo) {
  if (viewer.value?.id === photo.id) viewer.value = photo
  photos.value = photos.value.map((p) => (p.id === photo.id ? photo : p))
}
</script>
<template>
  <section class="album-page">
    <header class="page-head">
      <div>
        <h1>私密相册</h1>
        <p class="muted" v-if="currentAlbum?.description">{{ currentAlbum.description }}</p>
      </div>
      <div class="actions">
        <button class="btn secondary" @click="openManager">管理相册</button
        ><button class="btn" @click="showUpload = true"><AppIcon name="upload" />上传照片</button>
      </div>
    </header>
    <div class="album-tabs" aria-label="主题相册">
      <button :aria-pressed="!albumId" @click="selectAlbum('')">全部照片</button
      ><button
        v-for="a in albums"
        :key="a.id"
        :aria-pressed="albumId === a.id"
        @click="selectAlbum(a.id)"
      >
        {{ a.name }}
      </button>
    </div>
    <div v-if="albumError" class="notice error" role="alert">
      {{ albumError }} <button class="link-btn" @click="loadAlbums">重试相册列表</button>
    </div>
    <div class="album-controls">
      <form @submit.prevent="applyFilter">
        <label class="field"
          >时间筛选<select v-model="filterMode" @change="setMode">
            <option value="all">所有时间</option>
            <option value="year">按年份</option>
            <option value="month">按月份</option>
            <option value="date">按日期</option>
          </select></label
        >
        <label v-if="filterMode !== 'all'" class="field"
          >{{ filterMode === 'year' ? '年份' : filterMode === 'month' ? '月份' : '日期'
          }}<input
            v-model="filterValue"
            :type="filterMode === 'year' ? 'number' : filterMode === 'month' ? 'month' : 'date'"
            :min="filterMode === 'year' ? '1000' : undefined"
            :max="filterMode === 'year' ? '9999' : undefined"
            required /></label
        ><button v-if="filterMode !== 'all'" type="submit" class="btn secondary">筛选</button>
      </form>
      <button class="btn secondary" :disabled="syncing" @click="sync(false)">
        <AppIcon name="refresh" />{{ syncing ? '正在同步…' : '同步仓库' }}
      </button>
    </div>
    <p v-if="syncMessage" class="notice" :class="{ error: syncError }" role="status">
      {{ syncMessage }}
    </p>
    <div class="album-section-head">
      <h2>{{ currentAlbum?.name || '全部照片' }}</h2>
      <small v-if="!error && !loading">{{ total }} 张照片</small>
    </div>
    <PageState
      :loading="loading"
      :error="error"
      :empty="!photos.length"
      title="这里还没有照片"
      :text="
        albumId || filterValue
          ? '试试其他相册或日期，也可以添加新照片。'
          : '上传第一张想珍藏的照片，或同步已放入仓库的照片。'
      "
      @retry="load"
    />
    <div v-if="!loading && !error && photos.length" class="album-grid">
      <button
        v-for="photo in photos"
        :key="photo.id"
        class="album-print"
        @click="openViewer(photo)"
      >
        <div class="print-image">
          <PhotoImage
            :key="photo.thumbnail_path || photo.id"
            :id="photo.id"
            :alt="photo.caption || '打开照片原图'"
          />
        </div>
        <div class="print-caption">
          <span>{{ photo.caption || formatDate(photo.taken_at || photo.created_at) }}</span
          ><small v-if="photo.caption">{{ formatDate(photo.taken_at || photo.created_at) }}</small>
        </div>
      </button>
    </div>
    <PaginationBar
      :page="page"
      :total="total"
      :size="pageSize"
      :disabled="loading"
      @change="changePage"
    />
    <details v-if="pending.length" class="album-recovery card">
      <summary>我的未完成文件操作（{{ pending.length }}）</summary>
      <p>可在原上传窗口重试，或清理中断记录后重新上传。</p>
      <div v-for="p in pending" :key="p.id">
        {{ formatDate(p.created_at) }} · {{ p.status === 'deleting' ? '删除待完成' : '上传待完成' }}
        <button class="link-btn" @click="discardPending(p.id)">清理残留</button>
      </div>
    </details>
    <AppModal :open="showUpload" title="上传照片" :busy="uploading" @close="closeUpload"
      ><PhotoUpload
        v-if="showUpload"
        :albums="albums"
        :album="albumId"
        @uploaded="changed = true"
        @busy="uploading = $event"
    /></AppModal>
    <AppModal :open="showManager" title="管理相册" :busy="saving" @close="showManager = false"
      ><ul class="album-manager-list">
        <li v-for="a in albums" :key="a.id">
          <strong>{{ a.name }}</strong
          ><template v-if="a.user_id === auth.user?.id"
            ><button class="link-btn" :disabled="saving" @click="resetForm(a)">编辑</button
            ><button class="link-btn danger" :disabled="saving" @click="removeAlbum(a)">
              删除
            </button></template
          >
        </li>
      </ul>
      <form class="stack" @submit.prevent="saveAlbum">
        <h3>{{ editingAlbum ? '编辑相册' : '新建相册' }}</h3>
        <label class="field"
          >相册名称<input
            v-model="albumName"
            required
            maxlength="80"
            placeholder="例如：周末散步" /></label
        ><label class="field"
          >相册介绍<textarea v-model="description" maxlength="1000" rows="2"></textarea>
        </label>
        <p v-if="managerError" class="error" role="alert">{{ managerError }}</p>
        <div class="actions">
          <button type="submit" class="btn" :disabled="saving || !albumName.trim()">保存相册</button
          ><button v-if="editingAlbum" type="button" class="btn secondary" @click="resetForm()">
            改为新建
          </button>
        </div>
      </form></AppModal
    >
    <PhotoViewer
      :photo="viewer"
      :prev="prev"
      :next="next"
      :albums="albums"
      @step="step"
      @close="hideViewer"
      @changed="edited"
      @preview="refreshed"
      @removed="removed"
    />
  </section>
</template>
<style scoped>
.album-page {
  min-width: 0;
}
.album-tabs {
  display: flex;
  gap: 0.55rem;
  flex-wrap: wrap;
  margin-bottom: 1rem;
}
.album-tabs button {
  padding: 0.45rem 0.85rem;
  border: 1px solid var(--line);
  border-radius: 20px;
  background: var(--surface);
  font-size: 0.88rem;
  overflow-wrap: anywhere;
  max-width: 100%;
}
.album-tabs button[aria-pressed='true'] {
  background: var(--accent);
  color: white;
  border-color: var(--accent);
}
.album-controls,
.album-controls form,
.album-section-head {
  display: flex;
  align-items: flex-end;
  gap: 0.7rem;
  flex-wrap: wrap;
}
.album-controls {
  justify-content: space-between;
  border-block: 1px solid var(--line);
  padding: 1rem 0;
}
.album-controls label {
  font-size: 0.8rem;
  max-width: 100%;
}
.album-controls input,
.album-controls select {
  min-height: 40px;
}
.album-section-head {
  margin: 1.5rem 0 0.8rem;
  align-items: baseline;
}
.album-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(195px, 100%), 1fr));
  gap: clamp(0.7rem, 2vw, 1.4rem);
}
.album-print {
  text-align: left;
  padding: 7px;
  border-radius: 10px;
  border: 1px solid var(--line);
  background: var(--surface);
  box-shadow: 0 2px 10px #563c3810;
  min-width: 0;
  transition: transform 0.16s;
}
.album-print:hover {
  transform: translateY(-2px);
}
.print-image {
  width: 100%;
  aspect-ratio: 4/3;
  overflow: hidden;
  border-radius: 5px;
}
.print-caption {
  padding: 0.6rem 0.4rem 0.3rem;
  min-height: 38px;
  display: grid;
  gap: 0.2rem;
}
.print-caption span {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  font-family: Georgia, 'Songti SC', serif;
}
.print-caption small {
  font-size: 0.75rem;
}
.album-manager-list {
  list-style: none;
  margin: 0 0 1rem;
  padding: 0;
  max-height: 25vh;
  overflow: auto;
}
.album-manager-list li {
  display: flex;
  gap: 0.45rem;
  align-items: center;
  padding: 0.4rem 0;
  border-bottom: 1px solid var(--line);
}
.album-manager-list strong {
  flex: 1;
  overflow-wrap: anywhere;
}
.album-recovery {
  margin-top: 1.3rem;
}
.album-recovery summary {
  cursor: pointer;
}
.album-recovery p {
  font-size: 0.85rem;
  margin: 0.4rem 0;
}
@media (max-width: 600px) {
  .album-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .album-controls {
    align-items: center;
  }
  .album-controls form {
    flex: 1;
  }
  .album-print {
    padding: 4px;
  }
  .album-controls .btn {
    min-height: 40px;
    font-size: 0.8rem;
    padding: 0.35rem 0.6rem;
  }
  .print-caption {
    font-size: 0.85rem;
  }
}
@media (prefers-reduced-motion: reduce) {
  .album-print {
    transition: none;
  }
}
</style>
