<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useSpaceStore } from '@/stores/space'
import { useAuthStore } from '@/stores/auth'
import { supabase } from '@/lib/supabase'
import { list } from '@/api/records'
import { listPhotos } from '@/api/photos'
import { loveDays, nextAnniversary, formatDate } from '@/utils/dates'
import { useToday } from '@/composables/useToday'
import { errorText } from '@/lib/feedback'
import type { Photo, Diary, Anniversary } from '@/types/models'
import AppIcon from '@/components/AppIcon.vue'
import PhotoImage from '@/components/PhotoImage.vue'
import PageState from '@/components/PageState.vue'
import DiaryPhotoPreview from '@/components/DiaryPhotoPreview.vue'
const space = useSpaceStore(),
  auth = useAuthStore(),
  now = useToday()
const photos = ref<Photo[]>([]),
  diaries = ref<Diary[]>([]),
  dates = ref<Anniversary[]>([])
const recent = ref<{ id: string; kind: string; title: string; event_date: string }[]>([])
const errors = ref<Record<string, string>>({}),
  loading = ref(true)
const days = computed(() => loveDays(space.settings.start_date, now.value))
const countdown = computed(() => {
  const events = dates.value.map((r) => ({
    title: r.title,
    ...nextAnniversary(r.event_date, r.yearly, now.value),
  }))
  if (space.settings.start_date && space.settings.start_date <= now.value) {
    events.push({
      title: '恋爱纪念日',
      ...nextAnniversary(space.settings.start_date, true, now.value),
    })
  }
  for (const p of space.profiles)
    if (p.user_id !== auth.user?.id && p.birthday)
      events.push({ title: p.nickname + '的生日', ...nextAnniversary(p.birthday, true, now.value) })
  return events.filter((e) => e.days >= 0).sort((a, b) => a.days - b.days)[0]
})
async function load() {
  loading.value = true
  errors.value = {}
  async function part(key: string, fn: () => Promise<void>) {
    try {
      await fn()
    } catch (e) {
      errors.value[key] = errorText(e)
    }
  }
  await Promise.all([
    part('photos', async () => {
      photos.value = (await listPhotos({ size: 3, order: 'recent' })).rows
    }),
    part('diaries', async () => {
      diaries.value = (
        await list('diaries', { size: 3, order: 'created_at', status: 'published' })
      ).rows
    }),
    part('dates', async () => {
      const all: Anniversary[] = []
      let page = 0
      for (;;) {
        const batch = await list('anniversaries', { page: page++, size: 100 })
        all.push(...batch.rows)
        if (all.length >= batch.count || !batch.rows.length) break
      }
      dates.value = all
    }),
    part('recent', async () => {
      const { data, error } = await supabase
        .from('timeline_entries')
        .select('kind,id,title,event_date')
        .order('event_date', { ascending: false })
        .order('created_at', { ascending: false })
        .limit(3)
      if (error) throw error
      recent.value = data
    }),
  ])
  loading.value = false
}
onMounted(load)
</script>
<template>
  <section class="home-hero">
    <div v-if="space.settings.background_photo_id" class="hero-background">
      <PhotoImage :id="space.settings.background_photo_id" original alt="" />
    </div>
    <h1>{{ space.settings.title }}</h1>
    <p>{{ space.settings.tagline }}</p>
    <div class="couple">
      <template v-for="p in space.profiles" :key="p.user_id"
        ><span class="avatar"
          ><PhotoImage v-if="p.avatar_photo_id" :id="p.avatar_photo_id" alt="" /><template v-else>{{
            p.nickname.slice(0, 1)
          }}</template></span
        ><small>{{ p.nickname }}</small></template
      >
    </div>
  </section>
  <div class="home-grid">
    <section class="card garden-home">
      <RouterLink class="card-link" to="/garden"
        ><div>
          <small>OUR LITTLE GARDEN</small>
          <h2>心意花园</h2>
          <p>看见对方的心意，也认真照料自己的回应。</p>
        </div>
        <AppIcon name="garden"
      /></RouterLink>
    </section>
    <section class="card compact">
      <RouterLink to="/settings" class="card-link"
        ><h2>在一起</h2>
        <AppIcon name="right" /></RouterLink
      ><template v-if="days !== null"
        ><p>
          <strong class="metric">{{ days }}</strong> 天
        </p>
        <small>从 {{ formatDate(space.settings.start_date) }} 开始</small></template
      ><RouterLink v-else to="/settings">设置恋爱开始日期</RouterLink>
    </section>
    <section class="card compact">
      <RouterLink class="card-link" to="/anniversaries"
        ><h2>下一个纪念日</h2>
        <AppIcon name="right" /></RouterLink
      ><PageState :loading="loading" :error="errors.dates" @retry="load" /><template
        v-if="!loading && !errors.dates"
        ><p v-if="countdown">
          <strong class="metric">{{ countdown.days || '今天' }}</strong>
          {{ countdown.days ? '天后' : '' }} · {{ countdown.title }}
        </p>
        <RouterLink v-else to="/anniversaries">添加值得记住的日子</RouterLink></template
      >
    </section>
    <section class="card">
      <RouterLink to="/photos" class="card-link"
        ><h2>最近的照片</h2>
        <AppIcon name="right" /></RouterLink
      ><PageState
        :loading="loading"
        :error="errors.photos"
        :empty="!photos.length"
        title="相册还在等第一张照片"
        text="上传后，可以在这里看见。"
        @retry="load"
      />
      <div v-if="!loading" class="home-pics">
        <RouterLink
          v-for="p in photos"
          :key="p.id"
          :to="{ path: '/photos', query: { photo: p.id } }"
          ><PhotoImage :id="p.id" :alt="p.caption || '查看照片'"
        /></RouterLink>
      </div>
    </section>
    <section class="card">
      <RouterLink to="/diaries" class="card-link"
        ><h2>最新日记</h2>
        <AppIcon name="right" /></RouterLink
      ><PageState
        :loading="loading"
        :error="errors.diaries"
        :empty="!diaries.length"
        title="还没有发布日记"
        text="写给彼此的文字，会收在这里。"
        @retry="load"
      />
      <template v-if="!loading && !errors.diaries">
        <RouterLink
          v-for="d in diaries"
          :key="d.id"
          :to="'/diaries/' + d.id"
          class="feed-item latest-diary"
        >
          <span class="latest-diary-text"
            ><strong>{{ d.title }}</strong
            ><small>{{ formatDate(d.diary_date) }} · {{ space.name(d.user_id) }}</small></span
          >
          <DiaryPhotoPreview :photos="d.photos" :limit="1" compact />
        </RouterLink>
      </template>
    </section>
    <section class="card">
      <RouterLink to="/timeline" class="card-link"
        ><h2>共同回忆</h2>
        <AppIcon name="right" /></RouterLink
      ><PageState
        :loading="loading"
        :error="errors.recent"
        :empty="!recent.length"
        title="时间轴还空着"
        text="把相遇、旅行和重要的一天记下来。"
        @retry="load"
      /><RouterLink
        v-for="r in recent"
        :key="r.kind + r.id"
        class="feed-item"
        :to="
          r.kind === 'diary'
            ? '/diaries/' + r.id
            : r.kind === 'photo'
              ? { path: '/photos', query: { photo: r.id } }
              : '/timeline'
        "
        >{{ r.title }}<small>{{ formatDate(r.event_date) }}</small></RouterLink
      >
    </section>
    <section class="card compact">
      <h2>记录今天</h2>
      <RouterLink class="feed-item" to="/diaries/new">写一篇日记 →</RouterLink
      ><RouterLink class="feed-item" to="/wishes">许一个心愿 →</RouterLink
      ><RouterLink class="feed-item" to="/messages">给对方留言 →</RouterLink>
    </section>
  </div>
</template>
<style scoped>
.garden-home {
  grid-column: 1/-1;
  background: linear-gradient(115deg, #f6eeea, #f0f2e9);
}
.garden-home small {
  color: #98736d;
  letter-spacing: 0.13em;
  font-family: Georgia, serif;
  font-size: 0.75rem;
}
.garden-home h2 {
  margin: 9px 0 10px;
}
.garden-home p {
  color: var(--muted);
  font-size: 0.95rem;
  line-height: 1.8;
  margin: 0;
}
.garden-home .icon {
  width: 34px;
  height: 34px;
  flex: none;
  margin-left: 18px;
}
.latest-diary {
  display: flex;
  align-items: center;
  gap: 14px;
}
.latest-diary-text {
  min-width: 0;
  flex: 1;
  overflow-wrap: anywhere;
}
.latest-diary :deep(.diary-previews) {
  flex: none;
}
</style>
