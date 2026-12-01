<script setup lang="ts">
import { computed, defineAsyncComponent, onMounted, reactive, ref } from 'vue'
import { useRoute } from 'vue-router'
import { list, remove, save } from '@/api/records'
import { useAuthStore } from '@/stores/auth'
import { useSpaceStore } from '@/stores/space'
import { useToday } from '@/composables/useToday'
import { usePage } from '@/composables/usePage'
import { formatDate, nextAnniversary } from '@/utils/dates'
import { confirmDelete, errorText, notifyError, success } from '@/lib/feedback'
import type { Anniversary, Travel, TravelLocation, Wish } from '@/types/models'
import { allTravelLocations } from '@/api/travels'
import {
  cityFootprints,
  locationDescription,
  locationFields,
  travelLocation,
  type CityFootprint,
  type TravelVisit,
} from '@/utils/travel'
import AppIcon from '@/components/AppIcon.vue'
import AppModal from '@/components/AppModal.vue'
import PageState from '@/components/PageState.vue'
import PaginationBar from '@/components/PaginationBar.vue'
import PhotoPicker from '@/components/PhotoPicker.vue'
import PhotoImage from '@/components/PhotoImage.vue'
import RecordLinkPicker from '@/components/RecordLinkPicker.vue'
const CityLocationPicker = defineAsyncComponent(() => import('@/components/CityLocationPicker.vue'))
const TravelFootprintMap = defineAsyncComponent(() => import('@/components/TravelFootprintMap.vue'))
const route = useRoute(),
  auth = useAuthStore(),
  space = useSpaceStore()
const currentDate = useToday()
const table = computed(() =>
  route.path === '/anniversaries'
    ? 'anniversaries'
    : route.path === '/travels'
      ? 'travels'
      : 'wishes',
)
const labels = {
  anniversaries: {
    title: '纪念日',
    add: '纪念日',
    icon: 'calendar',
    empty: '为值得记住的日子留一个位置。',
  },
  travels: {
    title: '旅行足迹',
    add: '旅行记录',
    icon: 'travel',
    empty: '记下你们一起走过的地方。',
  },
  wishes: { title: '心愿清单', add: '心愿', icon: 'wishes', empty: '写下想一起完成的第一件事。' },
}
const label = computed(() => labels[table.value])
type Row = Anniversary | Travel | Wish
const page = ref(0),
  count = ref(0),
  rows = ref<Row[]>([])
const mapVisits = ref<TravelVisit[]>([]),
  mapLoading = ref(true),
  mapError = ref('')
const selectedCity = ref<CityFootprint | null>(null)
const footprints = computed(() => cityFootprints(mapVisits.value, currentDate.value))
const unlocatedCount = computed(() => mapVisits.value.filter((row) => !travelLocation(row)).length)
const plannedCount = computed(
  () =>
    mapVisits.value.filter((row) => row.event_date > currentDate.value && travelLocation(row))
      .length,
)
let mapRequest = 0
async function loadMap() {
  if (table.value !== 'travels') return
  const token = ++mapRequest
  mapLoading.value = true
  mapError.value = ''
  try {
    const visits = await allTravelLocations()
    if (token !== mapRequest) return
    mapVisits.value = visits
    if (
      selectedCity.value &&
      !footprints.value.some((city) => city.key === selectedCity.value!.key)
    )
      selectedCity.value = null
  } catch (error) {
    if (token === mapRequest)
      mapError.value = ['42703', 'PGRST204'].includes((error as { code?: string })?.code || '')
        ? '请先执行 006 旅行位置迁移脚本，再加载足迹地图。'
        : errorText(error)
  } finally {
    if (token === mapRequest) mapLoading.value = false
  }
}
onMounted(loadMap)
const { loading, error, reload } = usePage(async () => {
  const result = await list(table.value, {
    page: page.value,
    order: table.value === 'wishes' ? 'created_at' : 'event_date',
    location: table.value === 'travels' ? selectedCity.value?.location : undefined,
  })
  rows.value = result.rows
  count.value = result.count
})
function changePage(next: number) {
  page.value = next
  void reload()
}
async function filterCity(city: CityFootprint | null) {
  selectedCity.value = city
  page.value = 0
  await reload()
}
const birthdayRows = computed(() =>
  space.profiles.flatMap((p) =>
    p.user_id !== auth.user?.id && p.birthday
      ? [{ id: p.user_id, title: p.nickname + '的生日', date: p.birthday }]
      : [],
  ),
)
function eventLabel(date: string, yearly: boolean) {
  const { days } = nextAnniversary(date, yearly, currentDate.value)
  if (days === 0) return '就在今天'
  if (days < 0) return '已过去 ' + Math.abs(days) + ' 天'
  return '还有 ' + days + ' 天'
}
const defaults = () => ({
  title: '',
  notes: '',
  event_date: currentDate.value,
  yearly: true,
  place: '',
  location: null as TravelLocation | null,
  album_id: null as string | null,
  diary_id: null as string | null,
  target_date: '',
  completed_at: '',
  photo_id: [] as string[],
})
const form = reactive(defaults())
const editing = ref('')
const open = ref(false),
  busy = ref(false),
  formError = ref('')
function edit(row?: Row) {
  Object.assign(form, defaults())
  editing.value = row?.id ?? ''
  if (row) {
    form.title = row.title
    form.notes = row.notes
    if ('event_date' in row) form.event_date = row.event_date
    if ('yearly' in row) form.yearly = row.yearly
    if ('place' in row)
      Object.assign(form, {
        place: row.place,
        location: travelLocation(row),
        album_id: row.album_id,
        diary_id: row.diary_id,
      })
    if ('target_date' in row)
      Object.assign(form, {
        target_date: row.target_date || '',
        completed_at: row.completed_at || '',
        photo_id: row.photo_id ? [row.photo_id] : [],
      })
  }
  formError.value = ''
  open.value = true
}
function setCity(location: TravelLocation | null) {
  const previous = form.location
  form.location = location
  if (location && (!form.place || form.place === previous?.city_name))
    form.place = location.city_name
}
async function submit() {
  if (busy.value) return
  busy.value = true
  formError.value = ''
  try {
    const base = { title: form.title.trim(), notes: form.notes.trim() }
    if (!base.title) throw new Error('提示：请填写标题。')
    const id = editing.value || undefined
    if (table.value === 'anniversaries')
      await save('anniversaries', { ...base, event_date: form.event_date, yearly: form.yearly }, id)
    else if (table.value === 'travels')
      await save(
        'travels',
        {
          ...base,
          event_date: form.event_date,
          place: form.place.trim(),
          album_id: form.album_id,
          diary_id: form.diary_id,
          ...locationFields(form.location),
        },
        id,
      )
    else
      await save(
        'wishes',
        {
          ...base,
          target_date: form.target_date || null,
          completed_at: form.completed_at || null,
          photo_id: form.photo_id[0] || null,
        },
        id,
      )
    open.value = false
    if (!id) {
      page.value = 0
      selectedCity.value = null
    }
    success()
    await loadMap()
    await reload()
  } catch (e) {
    formError.value = errorText(e)
  } finally {
    busy.value = false
  }
}
async function drop(row: Row) {
  if (busy.value || !(await confirmDelete())) return
  busy.value = true
  try {
    await remove(table.value, row.id)
    if (rows.value.length === 1 && page.value) page.value--
    success('已删除')
    await loadMap()
    await reload()
  } catch (e) {
    notifyError(e)
  } finally {
    busy.value = false
  }
}
async function toggleWish(wish: Wish) {
  if (busy.value) return
  busy.value = true
  try {
    await save('wishes', { completed_at: wish.completed_at ? null : currentDate.value }, wish.id)
    await reload()
  } catch (e) {
    notifyError(e)
  } finally {
    busy.value = false
  }
}
function own(row: Row) {
  return row.user_id === auth.user?.id
}
</script>
<template>
  <section>
    <header class="page-head">
      <h1>{{ label.title }}</h1>
      <button class="btn" @click="edit()"><AppIcon name="plus" />添加{{ label.add }}</button>
    </header>
    <section v-if="table === 'travels'" class="card stack travel-map-card">
      <div class="section-head">
        <h2>我们的足迹</h2>
        <span v-if="!mapLoading && !mapError" class="muted"
          >点亮 {{ footprints.length }} 座城市 · {{ mapVisits.length }} 条旅行</span
        >
      </div>
      <PageState :loading="mapLoading" :error="mapError" @retry="loadMap" />
      <template v-if="!mapLoading && !mapError">
        <TravelFootprintMap
          :points="footprints"
          :selected="selectedCity?.key"
          @select="filterCity"
        />
        <div v-if="footprints.length" class="city-shortcuts" role="group" aria-label="已点亮城市">
          <button
            v-for="city in footprints"
            :key="city.key"
            type="button"
            class="btn secondary"
            :aria-pressed="selectedCity?.key === city.key"
            @click="filterCity(city)"
          >
            {{ city.location.city_name }}<small>{{ city.visits }} 次</small>
          </button>
        </div>
        <div v-if="unlocatedCount" class="toolbar">
          <small>{{ unlocatedCount }} 条记录还未设置地图城市，可在下方记录中补充位置。</small>
        </div>
        <small v-if="plannedCount">{{ plannedCount }} 条未来行程将在旅行日期到达后点亮。</small>
        <p v-if="!footprints.length" class="muted">
          添加旅行记录并选择城市，就能在这里点亮去过的地方。
        </p>
      </template>
    </section>
    <div v-if="table === 'travels' && selectedCity" class="toolbar city-filter">
      <strong>{{ locationDescription(selectedCity.location) }}的旅行</strong
      ><button class="btn secondary" type="button" @click="filterCity(null)">查看全部城市</button>
    </div>
    <div v-if="table === 'anniversaries' && birthdayRows.length" class="card stack birthday-card">
      <h2>对方的生日</h2>
      <div v-for="p in birthdayRows" :key="p.id" class="toolbar">
        <strong>{{ p.title }}</strong
        ><small>{{ formatDate(p.date) }} · {{ eventLabel(p.date, true) }}</small>
      </div>
      <RouterLink to="/settings">在设置中修改自己的生日 →</RouterLink>
    </div>
    <PageState
      :loading="loading"
      :error="error"
      :empty="!rows.length"
      :text="label.empty"
      @retry="reload"
    />
    <ol v-if="!loading && !error" class="collection-list">
      <li v-for="row in rows" :key="row.id" class="card collection-record">
        <div class="collection-icon"><AppIcon :name="label.icon" /></div>
        <div class="collection-content">
          <h2>{{ row.title }}</h2>
          <p v-if="'yearly' in row" class="muted">
            {{ formatDate(row.event_date) }} · {{ row.yearly ? '每年重复' : '一次性' }} ·
            {{ eventLabel(row.event_date, row.yearly) }}
          </p>
          <p v-if="'place' in row" class="muted">
            {{ row.place }} · {{ formatDate(row.event_date) }}
          </p>
          <small v-if="'place' in row && row.city_name"
            >地图城市 · {{ row.city_name
            }}<template v-if="row.city_region && row.city_region !== row.city_name">
              · {{ row.city_region }}</template
            ></small
          >
          <small v-else-if="'place' in row">尚未设置地图位置</small>
          <p v-if="'target_date' in row" class="muted">
            {{ row.completed_at ? '完成于 ' + formatDate(row.completed_at) : '待完成'
            }}<span v-if="row.target_date"> · 目标 {{ formatDate(row.target_date) }}</span>
          </p>
          <p v-if="row.notes" class="collection-notes">{{ row.notes }}</p>
          <div
            v-if="'diary_id' in row && (row.album_id || row.diary_id)"
            class="toolbar collection-links"
          >
            <RouterLink
              v-if="row.album_id"
              :to="{ path: '/photos', query: { album: row.album_id } }"
              >旅行相册 →</RouterLink
            ><RouterLink v-if="row.diary_id" :to="'/diaries/' + row.diary_id"
              >旅行日记 →</RouterLink
            >
          </div>
          <RouterLink
            v-if="'photo_id' in row && row.photo_id"
            :to="{ path: '/photos', query: { photo: row.photo_id } }"
            class="wish-image"
            ><PhotoImage :id="row.photo_id" alt="查看纪念照片"
          /></RouterLink>
          <small>{{ space.name(row.user_id) }}</small>
        </div>
        <div class="toolbar collection-actions">
          <button
            v-if="'completed_at' in row"
            class="btn secondary"
            :disabled="busy"
            @click="toggleWish(row)"
          >
            <AppIcon name="check" />{{ row.completed_at ? '标为待完成' : '完成心愿' }}
          </button>
          <button
            v-if="own(row) || table === 'wishes'"
            class="btn secondary"
            :disabled="busy"
            @click="edit(row)"
          >
            {{ 'place' in row && !row.city_name ? '设置位置' : '编辑' }}
          </button>
          <button v-if="own(row)" class="btn danger" :disabled="busy" @click="drop(row)">
            删除
          </button>
        </div>
      </li>
    </ol>
    <PaginationBar :page="page" :total="count" :disabled="loading" @change="changePage" />
    <AppModal
      :open="open"
      :busy="busy"
      :title="(editing ? '编辑' : '添加') + label.add"
      @close="open = false"
    >
      <form v-if="open" class="stack" @submit.prevent="submit">
        <label class="field"
          >标题<input
            v-model="form.title"
            maxlength="100"
            required
            :placeholder="table === 'anniversaries' ? '例如 第一次见面' : ''"
        /></label>
        <label v-if="table === 'travels'" class="field"
          >地点<input v-model="form.place" maxlength="200" required
        /></label>
        <CityLocationPicker
          v-if="table === 'travels'"
          :model-value="form.location"
          :place="form.place"
          @update:model-value="setCity"
        />
        <label v-if="table !== 'wishes'" class="field"
          >日期<input v-model="form.event_date" type="date" required
        /></label>
        <label v-if="table === 'anniversaries'"
          ><input v-model="form.yearly" type="checkbox" /> 每年重复提醒</label
        >
        <div v-if="table === 'wishes'" class="two-col">
          <label class="field">目标日期<input type="date" v-model="form.target_date" /></label
          ><label class="field"
            >完成日期<input type="date" v-model="form.completed_at" :max="currentDate"
          /></label>
        </div>
        <label class="field"
          >{{ table === 'travels' ? '旅行感想' : '备注'
          }}<textarea v-model="form.notes" rows="3" maxlength="10000"></textarea>
        </label>
        <template v-if="table === 'travels'"
          ><RecordLinkPicker
            v-model="form.album_id"
            table="albums"
            label="关联相册" /><RecordLinkPicker
            v-model="form.diary_id"
            table="diaries"
            label="关联日记"
        /></template>
        <div v-if="table === 'wishes'" class="field">
          完成后的纪念照片<PhotoPicker v-model="form.photo_id" :limit="1" />
        </div>
        <p v-if="formError" class="notice error" role="alert">{{ formError }}</p>
        <button class="btn" :disabled="busy">{{ busy ? '正在保存…' : '保存' }}</button>
      </form>
    </AppModal>
  </section>
</template>
<style scoped>
.birthday-card {
  margin-bottom: 18px;
  gap: 8px;
}
.travel-map-card {
  margin-bottom: 18px;
  gap: 10px;
}
.travel-map-card .section-head {
  margin-bottom: 0;
}
.city-filter {
  margin-bottom: 18px;
}
.city-shortcuts {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  max-height: 160px;
  overflow: auto;
}
.city-shortcuts [aria-pressed='true'] {
  border-color: var(--accent);
  background: var(--tint);
}
.collection-list {
  list-style: none;
  padding: 0;
  display: grid;
  gap: 12px;
}
.collection-record {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  gap: 16px;
  align-items: start;
}
.collection-icon {
  display: grid;
  place-items: center;
  width: 46px;
  height: 46px;
  background: var(--tint);
  color: var(--accent);
  border-radius: 12px;
}
.collection-content {
  display: grid;
  gap: 8px;
  min-width: 0;
}
.collection-notes {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.collection-actions {
  justify-content: flex-end;
}
.wish-image {
  display: block;
  width: min(180px, 100%);
  height: 110px;
  overflow: hidden;
  border-radius: 8px;
}
@media (max-width: 640px) {
  .collection-record {
    grid-template-columns: auto minmax(0, 1fr);
    gap: 10px;
  }
  .collection-actions {
    grid-column: 1 / -1;
    justify-content: flex-start;
  }
}
</style>
