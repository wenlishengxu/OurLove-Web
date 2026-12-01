<script setup lang="ts">
import { ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { get, remove } from '@/api/records'
import { useSpaceStore } from '@/stores/space'
import { useAuthStore } from '@/stores/auth'
import { confirmDelete, errorText, notifyError, success } from '@/lib/feedback'
import { formatDate } from '@/utils/dates'
import type { Diary } from '@/types/models'
import PageState from '@/components/PageState.vue'
import JournalBody from '@/components/JournalBody.vue'
const route = useRoute(),
  router = useRouter(),
  space = useSpaceStore(),
  auth = useAuthStore()
const diary = ref<Diary>(),
  loading = ref(true),
  error = ref(''),
  busy = ref(false)
let version = 0
async function load() {
  const token = ++version
  loading.value = true
  error.value = ''
  try {
    const record = await get('diaries', String(route.params.id))
    if (token === version) diary.value = record
  } catch (e) {
    if (token === version) error.value = errorText(e)
  } finally {
    if (token === version) loading.value = false
  }
}
watch(() => route.params.id, load, { immediate: true })
async function erase() {
  if (
    !diary.value ||
    busy.value ||
    !(await confirmDelete('删除这篇日记后，正文将无法恢复。关联的照片会留在相册里。'))
  )
    return
  busy.value = true
  try {
    await remove('diaries', diary.value.id)
    success('日记已删除')
    await router.replace('/diaries')
  } catch (e) {
    notifyError(e)
  } finally {
    busy.value = false
  }
}
</script>
<template>
  <section class="stack">
    <RouterLink to="/diaries">‹ 全部日记</RouterLink
    ><PageState :loading="loading" :error="error" @retry="load" />
    <article v-if="diary && !loading && !error" class="card reading">
      <header>
        <p class="eyebrow">
          {{ formatDate(diary.diary_date) }} · {{ space.name(diary.user_id) }}
          <span v-if="diary.status === 'draft'"> · 私人草稿</span>
        </p>
        <h1>{{ diary.title }}</h1>
        <p v-if="diary.mood || diary.weather">
          {{ [diary.mood, diary.weather].filter(Boolean).join(' · ') }}
        </p>
      </header>
      <JournalBody :content="diary.content" :photos="diary.photos" />
      <footer>
        <small
          >创建于 {{ new Date(diary.created_at).toLocaleString('zh-CN') }} · 更新于
          {{ new Date(diary.updated_at).toLocaleString('zh-CN') }}</small
        >
        <div v-if="auth.user?.id === diary.user_id" class="toolbar">
          <RouterLink :to="'/diaries/' + diary.id + '/edit'" class="btn secondary">编辑</RouterLink
          ><button class="btn secondary" :disabled="busy" @click="erase">删除日记</button>
        </div>
      </footer>
    </article>
  </section>
</template>
<style scoped>
.reading {
  max-width: 52rem;
  width: 100%;
  margin: auto;
}
.reading header,
.reading footer {
  border-block-end: 1px solid #e7ddd6;
  padding-block: 0.5rem 1rem;
}
.reading footer {
  border-block-start: 1px solid #e7ddd6;
  border-block-end: 0;
  margin-top: 2rem;
  display: grid;
  gap: 1rem;
}
.reading h1 {
  overflow-wrap: anywhere;
}
</style>
