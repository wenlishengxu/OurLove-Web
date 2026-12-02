<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useAuthStore } from '@/stores/auth'
import { useSpaceStore } from '@/stores/space'
import { notifyError } from '@/lib/feedback'
import AppIcon from '@/components/AppIcon.vue'
import PhotoImage from '@/components/PhotoImage.vue'
const nav = [
  { to: '/', icon: 'home', label: '首页' },
  { to: '/photos', icon: 'photos', label: '相册' },
  { to: '/diaries', icon: 'diary', label: '日记' },
  { to: '/garden', icon: 'garden', label: '心意花园' },
  { to: '/anniversaries', icon: 'calendar', label: '纪念日' },
  { to: '/timeline', icon: 'timeline', label: '时间轴' },
  { to: '/travels', icon: 'travel', label: '旅行' },
  { to: '/wishes', icon: 'wishes', label: '心愿' },
  { to: '/messages', icon: 'messages', label: '留言' },
  { to: '/settings', icon: 'settings', label: '设置' },
]
const auth = useAuthStore(),
  space = useSpaceStore(),
  route = useRoute(),
  router = useRouter()
const open = ref(false)
const profile = computed(() => space.profiles.find((p) => p.user_id === auth.user?.id))
const audio = ref<HTMLAudioElement>(),
  playing = ref(false)
async function toggleMusic() {
  try {
    if (playing.value) audio.value?.pause()
    else await audio.value?.play()
  } catch {
    notifyError(new Error('提示：音频播放失败，请检查音乐地址。'))
  }
}
async function logout() {
  try {
    await auth.logout()
    await router.replace('/login')
  } catch (e) {
    notifyError(e)
  }
}
function active(to: string) {
  return to === '/' ? route.path === '/' : route.path.startsWith(to)
}
watch(
  () => route.fullPath,
  () => {
    open.value = false
  },
)
onMounted(space.load)
</script>
<template>
  <div v-if="auth.authorized" class="shell">
    <header class="mast">
      <div class="mast-inner">
        <RouterLink class="brand" to="/"
          ><span class="brand-mark">♡</span><span>{{ space.settings.title }}</span></RouterLink
        >
        <div class="mast-tools">
          <button
            v-if="space.settings.music_url"
            class="icon-btn"
            :aria-label="playing ? '暂停音乐' : '播放音乐'"
            @click="toggleMusic"
          >
            ♫</button
          ><audio
            v-if="space.settings.music_url"
            ref="audio"
            :src="space.settings.music_url"
            preload="none"
            loop
            @play="playing = true"
            @pause="playing = false"
          /><RouterLink to="/settings" class="profile-chip"
            ><span class="avatar"
              ><PhotoImage
                v-if="profile?.avatar_photo_id"
                :id="profile.avatar_photo_id"
                alt=""
              /><template v-else>{{
                (profile?.nickname || auth.nickname).slice(0, 1)
              }}</template></span
            >{{ profile?.nickname || auth.nickname }}</RouterLink
          ><button class="icon-btn" title="退出登录" aria-label="退出登录" @click="logout">
            <AppIcon name="logout" />
          </button>
        </div>
      </div>
    </header>
    <nav class="desktop-nav" aria-label="主要导航">
      <div>
        <RouterLink v-for="n in nav" :key="n.to" :to="n.to" :class="{ current: active(n.to) }"
          ><AppIcon :name="n.icon" />{{ n.label }}</RouterLink
        >
      </div>
    </nav>
    <main class="content">
      <p v-if="space.error" class="notice error" role="alert">
        {{ space.error }} <button class="link-btn" @click="space.load">重试</button>
      </p>
      <RouterView :key="route.path" />
    </main>
    <nav class="mobile-nav" aria-label="移动导航">
      <RouterLink
        v-for="n in nav.slice(0, 3)"
        :key="n.to"
        :to="n.to"
        :class="{ current: active(n.to) }"
        ><AppIcon :name="n.icon" />{{ n.label }}</RouterLink
      ><button
        :class="{ current: open || nav.slice(3).some((n) => active(n.to)) }"
        :aria-expanded="open"
        @click="open = !open"
      >
        <AppIcon name="more" />更多
      </button>
    </nav>
    <div v-if="open" class="mobile-more">
      <RouterLink v-for="n in nav.slice(3)" :key="n.to" :to="n.to" @click="open = false"
        ><AppIcon :name="n.icon" />{{ n.label }}</RouterLink
      >
    </div>
  </div>
</template>
