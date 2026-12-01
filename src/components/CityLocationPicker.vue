<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue'
import {
  loadCityCatalog,
  locationDescription,
  searchCities,
  travelLocation,
  type CityOption,
} from '@/utils/travel'
import type { TravelLocation } from '@/types/models'

const model = defineModel<TravelLocation | null>({ required: true })
const props = defineProps<{ place?: string }>()
const query = ref(''),
  loading = ref(true),
  error = ref(''),
  manual = ref(false)
const cities = ref<CityOption[]>([])
const custom = reactive({
  city_name: '',
  city_region: '',
  country_code: '',
  latitude: '' as number | '',
  longitude: '' as number | '',
})
const suggestions = computed(() => {
  if (query.value.trim()) return searchCities(cities.value, query.value)
  return ['上海', '北京', '杭州', '成都', '广州', '深圳', '重庆', '西安'].flatMap((name) => {
    const city = cities.value.find((row) => row.city_name === name && row.country_code === 'CN')
    return city ? [city] : []
  })
})
async function load() {
  error.value = ''
  loading.value = true
  try {
    cities.value = await loadCityCatalog()
  } catch {
    error.value = '城市目录未能加载，请重试或手动设置位置。'
  } finally {
    loading.value = false
  }
}
function choose(city: TravelLocation) {
  model.value = {
    city_id: city.city_id,
    city_name: city.city_name,
    city_region: city.city_region,
    country_code: city.country_code,
    latitude: city.latitude,
    longitude: city.longitude,
  }
  query.value = ''
  error.value = ''
  manual.value = false
}
function clear() {
  model.value = null
  query.value = ''
}
function setCustom() {
  const city_name = custom.city_name.trim()
  const code = custom.country_code.trim().toUpperCase()
  const location = travelLocation({
    city_id: null,
    city_name,
    city_region: custom.city_region.trim() || null,
    country_code: code || null,
    latitude: Number(custom.latitude),
    longitude: Number(custom.longitude),
  })
  if (
    custom.latitude === '' ||
    custom.longitude === '' ||
    !location ||
    city_name.length > 120 ||
    (code && !/^[A-Z]{2}$/.test(code))
  ) {
    error.value = '请填写城市名称和有效坐标，纬度范围 −90～90，经度范围 −180～180。'
    return
  }
  choose(location)
}
watch(
  model,
  (location) => {
    Object.assign(
      custom,
      location
        ? {
            ...location,
            country_code: location.country_code || '',
            city_region: location.city_region || '',
          }
        : {
            city_name: props.place || '',
            city_region: '',
            country_code: '',
            latitude: '',
            longitude: '',
          },
    )
  },
  { immediate: true },
)
onMounted(() => {
  if (!model.value && props.place) query.value = props.place
  void load()
})
</script>
<template>
  <div class="city-picker stack">
    <div v-if="model" class="chosen-city">
      <div>
        <strong>{{ locationDescription(model) }}</strong
        ><small>纬度 {{ model.latitude }} · 经度 {{ model.longitude }}</small>
      </div>
      <button class="link-btn" type="button" @click="clear">清除位置</button>
    </div>
    <label class="field"
      >地图城市<input
        v-model="query"
        type="search"
        autocomplete="off"
        placeholder="搜索城市、拼音或英文"
        @keydown.enter.prevent="suggestions.length === 1 && choose(suggestions[0]!)"
    /></label>
    <small v-if="loading" role="status">正在打开城市目录…</small>
    <template v-else-if="!manual">
      <small v-if="!query">常用城市</small>
      <ul v-if="suggestions.length" class="city-options" aria-label="城市搜索结果">
        <li v-for="city in suggestions" :key="city.city_id!">
          <button class="city-option" type="button" @click="choose(city)">
            <strong>{{ city.city_name }}</strong
            ><small>{{ locationDescription(city) }}</small>
          </button>
        </li>
      </ul>
      <small v-else>没有找到这个城市，可以换个关键词或手动设置位置。</small>
    </template>
    <button
      type="button"
      class="link-btn manual-toggle"
      :aria-expanded="manual"
      @click="manual = !manual"
    >
      {{ manual ? '返回城市选择' : '手动设置位置' }}
    </button>
    <div v-if="manual" class="stack custom-city">
      <label class="field">城市名称<input v-model="custom.city_name" maxlength="120" /></label>
      <label class="field"
        >省份或地区（选填）<input v-model="custom.city_region" maxlength="120"
      /></label>
      <div class="two-col">
        <label class="field"
          >纬度<input
            v-model="custom.latitude"
            type="number"
            min="-90"
            max="90"
            step="any" /></label
        ><label class="field"
          >经度<input v-model="custom.longitude" type="number" min="-180" max="180" step="any"
        /></label>
      </div>
      <label class="field"
        >国家或地区代码（选填）<input
          v-model="custom.country_code"
          maxlength="2"
          placeholder="例如 CN、JP"
      /></label>
      <small>使用 WGS84 坐标，适合补充目录里没有的城市。</small>
      <button class="btn secondary" type="button" @click="setCustom">使用此位置</button>
    </div>
    <p v-if="error" class="notice error" role="alert">
      {{ error }}
      <button v-if="!cities.length" class="link-btn" type="button" @click="load">重试</button>
    </p>
  </div>
</template>
<style scoped>
.city-picker {
  gap: 8px;
}
.chosen-city {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 12px;
  background: var(--tint);
  border-radius: 10px;
}
.chosen-city small {
  display: block;
  font-size: 0.78rem;
}
.chosen-city .link-btn {
  flex: none;
  font-size: 0.85rem;
}
.city-options {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 6px;
  max-height: 210px;
  overflow: auto;
}
.city-option {
  width: 100%;
  text-align: left;
  border: 1px solid var(--line);
  border-radius: 9px;
  padding: 8px 10px;
}
.city-option:hover {
  background: var(--tint);
}
.city-option strong,
.city-option small {
  display: block;
  overflow-wrap: anywhere;
}
.city-option small {
  font-size: 0.75rem;
}
.manual-toggle {
  justify-self: start;
}
.custom-city {
  border-top: 1px solid var(--line);
  padding-top: 12px;
}
@media (max-width: 420px) {
  .chosen-city {
    align-items: start;
    flex-direction: column;
  }
}
</style>
