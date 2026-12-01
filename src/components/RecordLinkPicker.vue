<script setup lang="ts">
import { ref, watch } from 'vue'
import { linkOptions } from '@/api/journal'
import { supabase } from '@/lib/supabase'
import { errorText } from '@/lib/feedback'
import PaginationBar from './PaginationBar.vue'
const value = defineModel<string | null>({ required: true })
const props = defineProps<{ table: 'albums' | 'diaries'; label: string }>()
const open = ref(false)
const term = ref('')
const page = ref(0)
const count = ref(0)
const selected = ref('')
const rows = ref<{ id: string; label: string }[]>([])
const loading = ref(false)
const error = ref('')
let request = 0
let labelRequest = 0
watch(
  value,
  async (id) => {
    const version = ++labelRequest
    selected.value = ''
    if (!id) return
    const match = rows.value.find((row) => row.id === id)
    if (match) {
      selected.value = match.label
      return
    }
    const field = props.table === 'albums' ? 'name' : 'title'
    const { data } = await supabase
      .from(props.table)
      .select('label:' + field)
      .eq('id', id)
      .maybeSingle()
    if (version === labelRequest)
      selected.value = (data as { label?: string } | null)?.label ?? '已关联的记录'
  },
  { immediate: true },
)
async function load(next = 0) {
  const version = ++request
  page.value = next
  loading.value = true
  error.value = ''
  try {
    const data = await linkOptions(props.table, term.value.trim(), next)
    if (version === request) {
      rows.value = data.rows
      count.value = data.count
    }
  } catch (e) {
    if (version === request) error.value = errorText(e)
  } finally {
    if (version === request) loading.value = false
  }
}
function choose(id: string) {
  value.value = id
  open.value = false
}
function toggle() {
  open.value = !open.value
  if (open.value) {
    term.value = ''
    void load()
  }
}
</script>
<template>
  <div class="record-picker stack">
    <div class="toolbar">
      <button class="btn secondary" type="button" :aria-expanded="open" @click="toggle">
        {{ selected || label }}</button
      ><button v-if="value" class="link-btn" type="button" @click="value = null">取消关联</button>
    </div>
    <div v-if="open" class="stack">
      <div class="toolbar">
        <input
          v-model="term"
          type="search"
          :aria-label="label + '关键词'"
          placeholder="输入关键词"
          @keydown.enter.prevent="load()"
        /><button class="btn secondary" type="button" @click="load()">搜索</button>
      </div>
      <span v-if="loading" role="status">正在加载…</span>
      <span v-else-if="error" class="error" role="alert">{{ error }}</span>
      <span v-else-if="!rows.length" class="muted">没有可关联的记录</span>
      <div v-else class="record-options">
        <button
          v-for="row in rows"
          :key="row.id"
          type="button"
          class="btn secondary"
          :aria-pressed="value === row.id"
          @click="choose(row.id)"
        >
          {{ row.label }}
        </button>
      </div>
      <PaginationBar :page="page" :total="count" :size="25" :disabled="loading" @change="load" />
    </div>
  </div>
</template>
<style scoped>
.record-picker {
  gap: 8px;
}
.record-picker input {
  flex: 1;
  width: auto;
}
.record-options {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.record-options button {
  overflow-wrap: anywhere;
  max-width: 100%;
  text-align: left;
}
</style>
