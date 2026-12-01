<script setup lang="ts">
import { ref, reactive, watch } from 'vue'
import { timelinePage, type TimelineEntry } from '@/api/journal'
import { save, remove, get } from '@/api/records'
import { useAuthStore } from '@/stores/auth'
import { useSpaceStore } from '@/stores/space'
import { useToday } from '@/composables/useToday'
import { formatDate } from '@/utils/dates'
import { confirmDelete, errorText, notifyError, success } from '@/lib/feedback'
import { excerpt } from '@/utils/journal'
import AppIcon from '@/components/AppIcon.vue'
import AppModal from '@/components/AppModal.vue'
import PageState from '@/components/PageState.vue'
import PaginationBar from '@/components/PaginationBar.vue'
import RecordLinkPicker from '@/components/RecordLinkPicker.vue'
const auth = useAuthStore(),
  space = useSpaceStore(),
  currentDate = useToday()
const kinds = {
  memory: { label: '共同回忆', icon: 'timeline' },
  travel: { label: '旅行', icon: 'travel' },
  photo: { label: '照片', icon: 'photos' },
  diary: { label: '日记', icon: 'diary' },
  anniversary: { label: '纪念日', icon: 'calendar' },
}
const page = ref(0),
  count = ref(0),
  kind = ref(''),
  ascending = ref(false)
const rows = ref<TimelineEntry[]>([])
const loading = ref(true),
  error = ref('')
let request = 0
async function load() {
  const id = ++request
  loading.value = true
  error.value = ''
  try {
    const result = await timelinePage(page.value, kind.value, ascending.value)
    if (id === request) {
      rows.value = result.rows
      count.value = result.count
    }
  } catch (e) {
    if (id === request) error.value = errorText(e)
  } finally {
    if (id === request) loading.value = false
  }
}
watch(
  [kind, ascending],
  () => {
    page.value = 0
  },
  { flush: 'sync' },
)
watch([kind, ascending, page], load, { immediate: true })
const open = ref(false),
  busy = ref(false),
  editing = ref(''),
  formError = ref('')
const defaults = () => ({
  title: '',
  event_date: currentDate.value,
  notes: '',
  album_id: null as string | null,
  diary_id: null as string | null,
})
const form = reactive(defaults())
async function edit(row?: TimelineEntry) {
  if (busy.value) return
  formError.value = ''
  editing.value = row?.id ?? ''
  Object.assign(form, defaults())
  if (row) {
    busy.value = true
    try {
      const { title, event_date, notes, album_id, diary_id } = await get('memories', row.id)
      Object.assign(form, { title, event_date, notes, album_id, diary_id })
    } catch (e) {
      notifyError(e)
      return
    } finally {
      busy.value = false
    }
  }
  open.value = true
}
async function submit() {
  if (busy.value) return
  busy.value = true
  formError.value = ''
  try {
    if (!form.title.trim()) throw new Error('提示：请填写标题。')
    await save(
      'memories',
      { ...form, title: form.title.trim(), notes: form.notes.trim() },
      editing.value || undefined,
    )
    open.value = false
    success()
    if (page.value) page.value = 0
    else await load()
  } catch (e) {
    formError.value = errorText(e)
  } finally {
    busy.value = false
  }
}
async function drop(row: TimelineEntry) {
  if (busy.value || !(await confirmDelete())) return
  busy.value = true
  try {
    await remove('memories', row.id)
    if (rows.value.length === 1 && page.value) page.value--
    else await load()
    success('已删除')
  } catch (e) {
    notifyError(e)
  } finally {
    busy.value = false
  }
}
</script>
<template>
  <section>
    <header class="page-head">
      <h1>恋爱时间轴</h1>
      <button class="btn" :disabled="busy" @click="edit()"><AppIcon name="plus" />添加回忆</button>
    </header>
    <div class="toolbar timeline-filters">
      <label
        >类型<select v-model="kind">
          <option value="">所有记录</option>
          <option v-for="(item, key) in kinds" :key="key" :value="key">{{ item.label }}</option>
        </select></label
      >
      <label
        >排序<select v-model="ascending">
          <option :value="false">从最近开始</option>
          <option :value="true">从最早开始</option>
        </select></label
      >
    </div>
    <PageState
      :loading="loading"
      :error="error"
      :empty="!rows.length"
      text="日记、照片和添加的共同回忆会出现在这里。"
      @retry="load"
    />
    <ol v-if="!loading && !error" class="timeline-list">
      <li v-for="row in rows" :key="row.kind + row.id" class="timeline-item">
        <span class="timeline-dot"><AppIcon :name="kinds[row.kind].icon" /></span>
        <article class="card timeline-card">
          <div class="toolbar">
            <span class="pill">{{ kinds[row.kind].label }}</span
            ><time :datetime="row.event_date" class="meta">{{ formatDate(row.event_date) }}</time>
          </div>
          <h2>{{ row.title }}</h2>
          <p v-if="row.notes" class="timeline-notes">
            {{ row.kind === 'diary' ? excerpt(row.notes) : row.notes }}
          </p>
          <small>{{ space.name(row.user_id) }}</small>
          <div class="toolbar">
            <RouterLink
              v-if="row.album_id"
              :to="{ path: '/photos', query: { album: row.album_id } }"
              >查看相册 →</RouterLink
            >
            <RouterLink v-if="row.diary_id" :to="'/diaries/' + row.diary_id">阅读日记 →</RouterLink>
            <RouterLink
              v-if="row.kind === 'photo'"
              :to="{ path: '/photos', query: { photo: row.id } }"
              >查看照片 →</RouterLink
            >
            <RouterLink v-if="row.kind === 'travel'" to="/travels">旅行足迹 →</RouterLink>
            <RouterLink v-if="row.kind === 'anniversary'" to="/anniversaries">纪念日 →</RouterLink>
            <template v-if="row.kind === 'memory' && row.user_id === auth.user?.id"
              ><button class="btn secondary" :disabled="busy" @click="edit(row)">编辑</button
              ><button class="btn danger" :disabled="busy" @click="drop(row)">
                删除
              </button></template
            >
          </div>
        </article>
      </li>
    </ol>
    <PaginationBar :page="page" :total="count" :disabled="loading" @change="page = $event" />
    <AppModal
      :open="open"
      :busy="busy"
      :title="editing ? '编辑回忆' : '添加回忆'"
      @close="open = false"
    >
      <form v-if="open" class="stack" @submit.prevent="submit">
        <label class="field">标题<input v-model="form.title" required maxlength="100" /></label>
        <label class="field">日期<input v-model="form.event_date" required type="date" /></label>
        <label class="field"
          >回忆<textarea v-model="form.notes" maxlength="10000" rows="4"></textarea>
        </label>
        <RecordLinkPicker v-model="form.album_id" table="albums" label="关联相册" />
        <RecordLinkPicker v-model="form.diary_id" table="diaries" label="关联日记" />
        <p v-if="formError" class="notice error" role="alert">{{ formError }}</p>
        <button class="btn" :disabled="busy">{{ busy ? '正在保存…' : '保存回忆' }}</button>
      </form>
    </AppModal>
  </section>
</template>
<style scoped>
.timeline-filters label {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 0.9rem;
}
.timeline-filters select {
  width: auto;
}
.timeline-list {
  list-style: none;
  padding: 0;
  margin: 22px 0;
  border-inline-start: 2px solid var(--line);
  margin-inline-start: 17px;
}
.timeline-item {
  position: relative;
  padding: 0 0 14px 30px;
}
.timeline-dot {
  position: absolute;
  display: grid;
  place-items: center;
  left: -19px;
  top: 18px;
  width: 36px;
  height: 36px;
  border-radius: 50%;
  background: var(--tint);
  color: var(--accent);
}
.timeline-card {
  display: grid;
  gap: 9px;
}
.timeline-card .toolbar {
  flex-wrap: wrap;
}
.timeline-notes {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
@media (max-width: 480px) {
  .timeline-item {
    padding-left: 20px;
  }
  .timeline-dot {
    width: 28px;
    height: 28px;
    left: -15px;
    top: 17px;
  }
}
</style>
