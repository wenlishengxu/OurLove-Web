<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { diaryDays, diaryPage } from '@/api/journal'
import { today, formatDate } from '@/utils/dates'
import { excerpt } from '@/utils/journal'
import { errorText } from '@/lib/feedback'
import { useSpaceStore } from '@/stores/space'
import type { Diary } from '@/types/models'
import PageState from '@/components/PageState.vue'
import PaginationBar from '@/components/PaginationBar.vue'
import AppIcon from '@/components/AppIcon.vue'
import DiaryPhotoPreview from '@/components/DiaryPhotoPreview.vue'
const space = useSpaceStore()
const mode = ref<'list' | 'calendar'>('list')
const term = ref(''),
  search = ref(''),
  status = ref(''),
  ascending = ref(false)
const month = ref(today().slice(0, 7)),
  date = ref(''),
  page = ref(0),
  total = ref(0)
const rows = ref<Diary[]>([]),
  counts = ref<Record<string, number>>({})
const loading = ref(true),
  error = ref('')
const days = computed(() => {
  const start = new Date(month.value + '-01T00:00:00Z')
  const padding = (start.getUTCDay() + 6) % 7
  const last = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 0)).getUTCDate()
  return {
    padding,
    dates: Array.from(
      { length: last },
      (_, i) => month.value + '-' + String(i + 1).padStart(2, '0'),
    ),
  }
})
function moveMonth(delta: number) {
  const start = new Date(month.value + '-01T00:00:00Z')
  start.setUTCMonth(start.getUTCMonth() + delta)
  month.value = start.toISOString().slice(0, 7)
  date.value = ''
}
function setView(view: 'calendar' | 'list') {
  mode.value = view
  date.value = ''
}
let version = 0
async function load() {
  const token = ++version
  error.value = ''
  loading.value = true
  try {
    const [result, dayCounts] = await Promise.all([
      diaryPage({
        page: page.value,
        search: search.value,
        status: status.value,
        ascending: ascending.value,
        date: mode.value === 'calendar' ? date.value : '',
        month: mode.value === 'calendar' ? month.value : '',
      }),
      mode.value === 'calendar'
        ? diaryDays(month.value, search.value, status.value)
        : Promise.resolve({}),
    ])
    if (token === version) {
      rows.value = result.rows
      total.value = result.count
      counts.value = dayCounts
    }
  } catch (e) {
    if (token === version) error.value = errorText(e)
  } finally {
    if (token === version) loading.value = false
  }
}
watch(
  [mode, search, status, ascending, month, date],
  () => {
    page.value = 0
  },
  { flush: 'sync' },
)
watch([mode, search, status, ascending, month, date, page], load, { immediate: true })
</script>
<template>
  <section class="stack">
    <header class="page-head">
      <div><h1>恋爱日记</h1></div>
      <RouterLink class="btn" to="/diaries/new"><AppIcon name="plus" /> 写日记</RouterLink>
    </header>
    <div class="card journal-controls">
      <form class="journal-search" @submit.prevent="search = term.trim()">
        <label class="search-label"
          ><AppIcon name="search" /><input
            v-model="term"
            type="search"
            placeholder="搜索标题和正文"
            aria-label="搜索标题和正文"
            maxlength="120"
            @search="search = term.trim()" /></label
        ><button class="btn secondary">搜索</button>
      </form>
      <div class="journal-filters">
        <div class="journal-view" role="group" aria-label="日记视图">
          <button class="btn secondary" :aria-pressed="mode === 'list'" @click="setView('list')">
            时间顺序</button
          ><button
            class="btn secondary"
            :aria-pressed="mode === 'calendar'"
            @click="setView('calendar')"
          >
            日历
          </button>
        </div>
        <select v-model="status" aria-label="状态">
          <option value="">全部日记</option>
          <option value="published">已发布</option>
          <option value="draft">我的草稿</option></select
        ><select v-model="ascending" aria-label="排序">
          <option :value="false">由近到远</option>
          <option :value="true">由远到近</option>
        </select>
      </div>
    </div>
    <div v-if="mode === 'calendar'" class="card month-card">
      <div class="toolbar">
        <button class="btn secondary" aria-label="上个月" @click="moveMonth(-1)">‹</button
        ><strong>{{ month }}</strong
        ><button class="btn secondary" aria-label="下个月" @click="moveMonth(1)">›</button
        ><button v-if="date" class="btn secondary" @click="date = ''">查看整月</button>
      </div>
      <div class="calendar-grid">
        <small v-for="d in '一二三四五六日'" :key="d">{{ d }}</small
        ><i v-for="i in days.padding" :key="'blank' + i"></i
        ><button
          v-for="value in days.dates"
          :key="value"
          :aria-pressed="date === value"
          :aria-label="value + '，' + (counts[value] || 0) + '篇日记'"
          @click="date = date === value ? '' : value"
        >
          {{ Number(value.slice(-2)) }}<b v-if="counts[value]">{{ counts[value] }}</b>
        </button>
      </div>
    </div>
    <PageState
      :loading="loading"
      :error="error"
      :empty="!rows.length"
      title="这里还没有日记"
      :text="search || date || status ? '试试其他日期、状态或关键词。' : '写下今天想留住的小事。'"
      @retry="load"
    />
    <ol v-if="!loading && !error && rows.length" class="journal-list">
      <li v-for="d in rows" :key="d.id">
        <RouterLink :to="'/diaries/' + d.id" class="card journal-entry"
          ><time>{{ formatDate(d.diary_date) }}</time>
          <div>
            <small
              >{{ space.name(d.user_id) }} <span v-if="d.status === 'draft'"> · 草稿</span
              ><span v-if="d.mood"> · {{ d.mood }}</span></small
            >
            <h2>{{ d.title }}</h2>
            <p>{{ excerpt(d.content) }}</p>
            <DiaryPhotoPreview :photos="d.photos" />
          </div>
          <AppIcon name="right"
        /></RouterLink>
      </li>
    </ol>
    <PaginationBar
      :page="page"
      :total="total"
      :size="12"
      :disabled="loading"
      @change="page = $event"
    />
  </section>
</template>
<style scoped>
.month-card {
  display: grid;
  gap: 1rem;
}
.journal-controls {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 12px 18px;
  padding: 16px 20px;
}
.journal-search {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: 1 1 240px;
  max-width: 380px;
  min-width: 0;
}
.journal-filters,
.journal-view {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.journal-filters select {
  width: auto;
  min-width: 112px;
  padding-inline: 10px;
}
.journal-controls .btn {
  white-space: nowrap;
  padding-inline: 12px;
}
.search-label {
  display: flex;
  align-items: center;
  gap: 0.6em;
  flex: 1;
  min-width: 0;
}
.search-label input {
  width: 100%;
}
.calendar-grid {
  display: grid;
  grid-template-columns: repeat(7, minmax(0, 1fr));
  gap: 0.25rem;
  text-align: center;
}
.calendar-grid button {
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: inherit;
  min-height: 2.6rem;
  position: relative;
  cursor: pointer;
}
.calendar-grid button[aria-pressed='true'],
button[aria-pressed='true'] {
  background: var(--accent, #a45161);
  color: white;
}
.calendar-grid b {
  color: var(--accent, #a45161);
  background: #fff2ec;
  border-radius: 1rem;
  padding: 0.1em 0.4em;
  margin-inline-start: 0.2em;
  font-size: 0.65rem;
}
.journal-list {
  list-style: none;
  padding: 0;
  margin: 0;
  display: grid;
  gap: 0.8rem;
}
.journal-entry {
  display: grid;
  grid-template-columns: 7rem 1fr 1rem;
  gap: 1rem;
  align-items: center;
  color: inherit;
  text-decoration: none;
}
.journal-entry h2 {
  margin: 0.2em 0;
}
.journal-entry p {
  margin: 0;
  overflow-wrap: anywhere;
}
.journal-entry .diary-previews {
  margin-top: 12px;
}
.journal-entry time,
.journal-entry small {
  color: var(--muted, #765f59);
}
@media (max-width: 600px) {
  .journal-controls {
    padding: 14px;
    gap: 12px;
  }
  .journal-search {
    flex-basis: 100%;
    max-width: none;
  }
  .journal-filters {
    width: 100%;
  }
  .journal-filters select {
    flex: 1 1 90px;
    min-width: 0;
  }
  .journal-view {
    flex: 1 0 100%;
  }
  .journal-entry {
    grid-template-columns: 1fr;
  }
  .journal-entry > .icon {
    display: none;
  }
}
</style>
