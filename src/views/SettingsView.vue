<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { supabase } from '@/lib/supabase'
import { useAuthStore } from '@/stores/auth'
import { useSpaceStore } from '@/stores/space'
import { list } from '@/api/records'
import { backupPhotos } from '@/api/photos'
import { myLoginUsername, setLoginUsername } from '@/api/login'
import { errorText, notifyError, success } from '@/lib/feedback'
import { today, bytes, formatDate } from '@/utils/dates'
import { currentPageVersion, refreshWebsite } from '@/lib/appUpdates'
import PhotoPicker from '@/components/PhotoPicker.vue'
import GardenNotifications from '@/components/GardenNotifications.vue'
import type { Diary, Settings } from '@/types/models'
const space = useSpaceStore(),
  auth = useAuthStore(),
  router = useRouter()
const me = computed(() => space.profiles.find((p) => p.user_id === auth.user?.id))
const partner = computed(() => space.profiles.find((p) => p.user_id !== auth.user?.id))
const username = ref(''),
  usernameError = ref(''),
  usernameLoading = ref(true)
const nickname = ref(''),
  birthday = ref(''),
  avatar = ref<string[]>([]),
  background = ref<string[]>([])
const form = reactive({
  title: '',
  tagline: '',
  theme: 'rose' as Settings['theme'],
  start_date: '',
  music_url: '',
})
const current = ref(''),
  password = ref(''),
  repeat = ref(''),
  busy = ref(''),
  progress = ref('')
const stats = ref<{ count: number; bytes: number } | null>(null)
watch(
  me,
  (p) => {
    if (p) {
      nickname.value = p.nickname
      birthday.value = p.birthday || ''
      avatar.value = p.avatar_photo_id ? [p.avatar_photo_id] : []
    }
  },
  { immediate: true },
)
watch(
  () => space.settings,
  (s) => {
    Object.assign(form, {
      title: s.title,
      tagline: s.tagline,
      theme: s.theme,
      start_date: s.start_date || '',
      music_url: s.music_url || '',
    })
    background.value = s.background_photo_id ? [s.background_photo_id] : []
  },
  { immediate: true },
)
async function action(key: string, fn: () => Promise<void>) {
  if (busy.value) return
  busy.value = key
  progress.value = ''
  try {
    await fn()
  } catch (e) {
    notifyError(e)
  } finally {
    busy.value = ''
  }
}
async function profile() {
  await action('profile', async () => {
    const { error } = await supabase
      .from('profiles')
      .update({
        nickname: nickname.value.trim(),
        birthday: birthday.value || null,
        avatar_photo_id: avatar.value[0] || null,
      })
      .eq('user_id', auth.user!.id)
      .select('user_id')
      .single()
    if (error) throw error
    await space.load()
    success('个人资料已保存')
  })
}
async function loadUsername() {
  usernameLoading.value = true
  usernameError.value = ''
  try {
    if (auth.user) username.value = await myLoginUsername(auth.user.id)
  } catch (error) {
    usernameError.value = errorText(error)
  } finally {
    usernameLoading.value = false
  }
}
async function saveUsername() {
  await action('username', async () => {
    username.value = await setLoginUsername(username.value)
    success('用户名已保存，下次登录时使用新用户名')
  })
}
async function saveSite() {
  await action('site', async () => {
    if (form.music_url && new URL(form.music_url).protocol !== 'https:')
      throw new Error('提示：音乐地址需要使用 HTTPS。')
    const { error } = await supabase
      .from('site_settings')
      .update({
        ...form,
        title: form.title.trim(),
        start_date: form.start_date || null,
        music_url: form.music_url.trim() || null,
        background_photo_id: background.value[0] || null,
      })
      .eq('id', true)
      .select('id')
      .single()
    if (error) throw error
    await space.load()
    success('空间设置已保存')
  })
}
async function changePassword() {
  await action('password', async () => {
    if (password.value !== repeat.value) throw new Error('提示：两次输入的新密码不同。')
    const email = auth.user?.email
    if (!email) throw new Error('提示：请重新登录。')
    const verify = await supabase.auth.signInWithPassword({ email, password: current.value })
    if (verify.error) throw new Error('提示：当前密码验证失败，请重试。')
    const { error } = await supabase.auth.updateUser({
      password: password.value,
      current_password: current.value,
    })
    if (error) throw new Error('提示：修改失败，请检查密码是否满足项目安全要求。')
    current.value = ''
    password.value = ''
    repeat.value = ''
    success('密码已更新')
  })
}
async function exportDiaries() {
  await action('export', async () => {
    const records: Diary[] = []
    let page = 0
    for (;;) {
      const batch = await list('diaries', {
        page: page++,
        size: 100,
        order: 'created_at',
        ascending: true,
      })
      records.push(...batch.rows)
      if (!batch.rows.length || records.length >= batch.count) break
    }
    const url = URL.createObjectURL(
      new Blob(
        [
          JSON.stringify(
            { version: 1, exported_at: new Date().toISOString(), diaries: records },
            null,
            2,
          ),
        ],
        { type: 'application/json' },
      ),
    )
    const a = document.createElement('a')
    a.href = url
    a.download = 'OurLove-diaries-' + today() + '.json'
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
    success('日记已导出')
  })
}
async function backup() {
  await action('backup', async () => {
    await backupPhotos((text) => {
      progress.value = text
    })
    success('照片备份已生成')
  })
}
async function signout() {
  await action('signout', async () => {
    await auth.logout()
    await router.replace('/login')
  })
}
onMounted(async () => {
  void loadUsername()
  const { data } = await supabase.rpc('photo_stats')
  if (data?.[0]) stats.value = data[0]
})
</script>
<template>
  <div class="page-head"><h1>空间设置</h1></div>
  <div class="settings-grid">
    <form class="card stack" @submit.prevent="profile">
      <h2>我的资料</h2>
      <label class="field">昵称<input v-model="nickname" maxlength="40" required /></label
      ><label class="field">我的生日<input v-model="birthday" type="date" :max="today()" /></label>
      <p v-if="partner" class="muted">
        {{ partner.nickname }}的生日 · {{ formatDate(partner.birthday) }}
      </p>
      <div class="field">我的头像<PhotoPicker v-model="avatar" :limit="1" /></div>
      <button class="btn" :disabled="!!busy || !me">保存个人资料</button>
    </form>
    <form class="card stack" @submit.prevent="saveSite">
      <h2>我们的空间</h2>
      <label class="field">网站名称<input v-model="form.title" maxlength="60" required /></label
      ><label class="field">首页寄语<input v-model="form.tagline" maxlength="200" /></label
      ><label class="field"
        >恋爱开始日期<input v-model="form.start_date" type="date" :max="today()" /></label
      ><label class="field"
        >主题<select v-model="form.theme">
          <option value="rose">玫瑰手札</option>
          <option value="sage">鼠尾草绿</option>
          <option value="sand">暖砂黄</option>
        </select></label
      >
      <div class="field">首页背景照片<PhotoPicker v-model="background" :limit="1" /></div>
      <label class="field"
        >背景音乐网址（可选）<input
          v-model="form.music_url"
          type="url"
          placeholder="https://…"
          maxlength="2000"
        /><small>填写你有权使用的音频直链。登录后点 ♫ 播放。</small></label
      ><button class="btn" :disabled="!!busy || !!space.error || space.loading">
        保存空间设置
      </button>
    </form>
    <form class="card stack" @submit.prevent="saveUsername">
      <h2>登录用户名</h2>
      <p v-if="usernameError" class="notice error" role="alert">
        {{ usernameError }}
        <button class="link-btn" type="button" @click="loadUsername">重试</button>
      </p>
      <label class="field" for="settings-username">用户名</label>
      <input
        id="settings-username"
        v-model="username"
        autocomplete="username"
        autocapitalize="none"
        :spellcheck="false"
        required
        maxlength="40"
        :disabled="usernameLoading || !!usernameError || busy === 'username'"
      />
      <small
        >1–40
        位，支持中文、英文、数字、下划线、短横线和点。英文字母不区分大小写，开头不能是点或短横线。</small
      >
      <button class="btn secondary" :disabled="!!busy || usernameLoading || !!usernameError">
        保存用户名
      </button>
    </form>
    <form class="card stack" @submit.prevent="changePassword">
      <h2>修改密码</h2>
      <label class="field"
        >当前密码<input
          v-model="current"
          type="password"
          autocomplete="current-password"
          required /></label
      ><label class="field"
        >新密码<input
          v-model="password"
          type="password"
          autocomplete="new-password"
          minlength="8"
          required /></label
      ><label class="field"
        >确认新密码<input
          v-model="repeat"
          type="password"
          autocomplete="new-password"
          minlength="8"
          required /></label
      ><button class="btn secondary" :disabled="!!busy">更新密码</button>
    </form>
    <section class="card stack">
      <h2>数据与备份</h2>
      <p v-if="stats">{{ stats.count }} 张照片 · 原图共 {{ bytes(Number(stats.bytes)) }}</p>
      <small>流量、函数调用及数据库占用可在 Supabase 的 Usage 页面查看。</small
      ><button class="btn secondary" :disabled="!!busy" @click="exportDiaries">
        导出可见日记 JSON</button
      ><button class="btn secondary" :disabled="!!busy" @click="backup">备份照片原图 ZIP</button>
      <p v-if="progress" role="status">{{ progress }}</p>
      <button class="btn secondary" type="button" :disabled="!!busy" @click="refreshWebsite">
        刷新到最新页面
      </button>
      <small>页面版本 {{ currentPageVersion }}</small>
      <button class="link-btn" :disabled="!!busy" @click="signout">退出当前设备</button>
    </section>
  </div>
  <GardenNotifications />
</template>
