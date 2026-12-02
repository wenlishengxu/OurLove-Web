<script setup lang="ts">
import { computed, reactive, ref, watch, onBeforeUnmount, onMounted } from 'vue'
import { useRoute, useRouter, onBeforeRouteLeave, onBeforeRouteUpdate } from 'vue-router'
import { get, save } from '@/api/records'
import { supabase } from '@/lib/supabase'
import { wakeNotifications } from '@/lib/notifications'
import { useAuthStore } from '@/stores/auth'
import { errorText, notifyError, success } from '@/lib/feedback'
import { today } from '@/utils/dates'
import type { Diary } from '@/types/models'
import PageState from '@/components/PageState.vue'
import PhotoPicker from '@/components/PhotoPicker.vue'
import JournalBody from '@/components/JournalBody.vue'
const route = useRoute(),
  router = useRouter(),
  auth = useAuthStore()
const emptyForm = () => ({
  title: '',
  content: '',
  diary_date: today(),
  mood: '',
  weather: '',
  photos: [] as string[],
})
const form = reactive(emptyForm()),
  snapshot = ref(''),
  updatedAt = ref(''),
  record = ref<Diary>()
const busy = ref(false),
  loading = ref(false),
  error = ref(''),
  preview = ref(false)
const textbox = ref<HTMLTextAreaElement>()
const dirty = computed(() => !!snapshot.value && snapshot.value !== JSON.stringify(form))
let version = 0
async function load() {
  const token = ++version
  loading.value = true
  error.value = ''
  snapshot.value = ''
  record.value = undefined
  try {
    const id = route.params.id
    if (!id) Object.assign(form, emptyForm())
    else {
      const d = await get('diaries', String(id))
      if (token !== version) return
      if (d.user_id !== auth.user?.id) throw new Error('提示：只有作者可以编辑这篇日记。')
      record.value = d
      const { title, content, diary_date, mood, weather, photos } = d
      Object.assign(form, { title, content, diary_date, mood, weather, photos: [...photos] })
      updatedAt.value = d.updated_at
    }
    snapshot.value = JSON.stringify(form)
  } catch (e) {
    if (token === version) error.value = errorText(e)
  } finally {
    if (token === version) loading.value = false
  }
}
watch(() => route.params.id, load, { immediate: true })
function allowLeave() {
  return !auth.authorized || !dirty.value || window.confirm('更改尚未保存。确定离开这篇日记吗？')
}
onBeforeRouteLeave(allowLeave)
onBeforeRouteUpdate(allowLeave)
function beforeUnload(event: BeforeUnloadEvent) {
  if (dirty.value) {
    event.preventDefault()
    event.returnValue = ''
  }
}
onMounted(() => window.addEventListener('beforeunload', beforeUnload))
onBeforeUnmount(() => window.removeEventListener('beforeunload', beforeUnload))
function insertPhoto(id: string) {
  const box = textbox.value
  const start = box?.selectionStart ?? form.content.length,
    end = box?.selectionEnd ?? start
  const token = '\n\n[[photo:' + id + ']]\n\n'
  form.content = form.content.slice(0, start) + token + form.content.slice(end)
  box?.focus()
}
async function submit(status: 'draft' | 'published') {
  if (busy.value) return
  if (
    !form.title.trim() ||
    !form.diary_date ||
    (!form.content.trim() && !form.photos.length && status === 'published')
  ) {
    notifyError(new Error('提示：请填写标题和日期，发布时还需正文或配图。'))
    return
  }
  busy.value = true
  const fields = { ...form, title: form.title.trim(), status }
  try {
    let id = record.value?.id
    if (id) {
      const { data, error } = await supabase
        .from('diaries')
        .update(fields)
        .eq('id', id)
        .eq('updated_at', updatedAt.value)
        .select('id')
        .maybeSingle()
      if (error) throw error
      if (!data)
        throw new Error('提示：另一设备已更新或删除这篇日记。请复制当前修改，重新打开后再保存。')
      wakeNotifications()
    } else {
      id = (await save('diaries', fields)).id
    }
    snapshot.value = JSON.stringify(form)
    success(status === 'draft' ? '草稿已保存，只有你能看到。' : '日记已发布')
    await router.replace('/diaries/' + id)
  } catch (e) {
    notifyError(e)
  } finally {
    busy.value = false
  }
}
</script>
<template>
  <section class="stack">
    <RouterLink to="/diaries">‹ 全部日记</RouterLink>
    <header class="page-head">
      <h1>{{ route.params.id ? '编辑日记' : '写日记' }}</h1>
    </header>
    <PageState :loading="loading" :error="error" @retry="load" />
    <form v-if="!loading && !error" class="card stack" @submit.prevent="submit('published')">
      <fieldset :disabled="busy" class="diary-fields">
        <label class="field"
          >标题<input v-model="form.title" maxlength="200" placeholder="为这一天起个名字" required
        /></label>
        <div class="form-row">
          <label class="field"
            >日记日期<input v-model="form.diary_date" type="date" required /></label
          ><label class="field"
            >心情<input v-model="form.mood" maxlength="40" placeholder="心情如何？" /></label
          ><label class="field"
            >天气<input v-model="form.weather" maxlength="40" placeholder="今天的天气"
          /></label>
        </div>
        <div class="toolbar">
          <button
            type="button"
            class="btn secondary"
            :aria-pressed="!preview"
            @click="preview = false"
          >
            写正文</button
          ><button
            type="button"
            class="btn secondary"
            :aria-pressed="preview"
            @click="preview = true"
          >
            阅读预览
          </button>
        </div>
        <label v-if="!preview" class="field"
          >正文 · Markdown<textarea
            ref="textbox"
            v-model="form.content"
            rows="12"
            maxlength="100000"
            placeholder="从今天最想记住的一刻写起…"
          ></textarea>
        </label>
        <div v-else class="preview">
          <JournalBody :content="form.content" :photos="form.photos" />
          <p v-if="!form.content && !form.photos.length">写下正文后可在这里预览。</p>
        </div>
        <div>
          <h3>配图</h3>
          <PhotoPicker v-model="form.photos" :limit="20" />
          <div v-if="!preview && form.photos.length" class="toolbar">
            <button
              v-for="(id, i) in form.photos"
              :key="id"
              class="btn secondary"
              type="button"
              @click="insertPhoto(id)"
            >
              在光标处插入图 {{ i + 1 }}
            </button>
          </div>
        </div>
        <div class="toolbar">
          <button class="btn" type="submit">{{ busy ? '正在保存…' : '发布日记' }}</button
          ><button type="button" class="btn secondary" @click="submit('draft')">
            {{ record?.status === 'published' ? '收回为草稿' : '保存草稿' }}
          </button>
        </div>
      </fieldset>
    </form>
  </section>
</template>
<style scoped>
.diary-fields {
  border: 0;
  margin: 0;
  padding: 0;
  display: grid;
  gap: 1.25rem;
  min-width: 0;
}
.form-row {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 10rem), 1fr));
  gap: 1rem;
}
.preview {
  border: 1px solid #e5d8cf;
  border-radius: 0.8rem;
  padding: 1rem;
  min-height: 10rem;
}
</style>
