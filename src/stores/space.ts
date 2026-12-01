import { defineStore } from 'pinia'
import { ref } from 'vue'
import { supabase } from '@/lib/supabase'
import type { Profile, Settings } from '@/types/models'
import { errorText } from '@/lib/feedback'

const defaults = (): Settings => ({
  id: true,
  title: 'Our Love',
  tagline: '把平凡的日子，写成我们的故事。',
  start_date: null,
  theme: 'rose',
  background_photo_id: null,
  music_url: null,
})
export const useSpaceStore = defineStore('space', () => {
  const profiles = ref<Profile[]>([])
  const settings = ref<Settings>(defaults())
  const error = ref('')
  const loading = ref(false)
  let generation = 0
  async function load() {
    const version = generation
    loading.value = true
    error.value = ''
    try {
      const [p, s] = await Promise.all([
        supabase.from('profiles').select('*').order('user_id'),
        supabase.from('site_settings').select('*').eq('id', true).single(),
      ])
      if (p.error) throw p.error
      if (s.error) throw s.error
      if (version !== generation) return
      profiles.value = p.data as Profile[]
      settings.value = s.data as Settings
      document.documentElement.dataset.theme = settings.value.theme
    } catch (e) {
      if (version === generation) error.value = errorText(e)
    } finally {
      loading.value = false
    }
  }
  function name(id: string) {
    return profiles.value.find((p) => p.user_id === id)?.nickname || '我们'
  }
  window.addEventListener('ourlove:clear', () => {
    generation++
    profiles.value = []
    settings.value = defaults()
    error.value = ''
    document.documentElement.dataset.theme = 'rose'
  })
  return { profiles, settings, error, loading, load, name }
})
