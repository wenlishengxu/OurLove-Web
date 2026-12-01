import { onMounted, ref } from 'vue'
import { errorText } from '@/lib/feedback'
export function usePage(load: () => Promise<void>) {
  const loading = ref(true)
  const error = ref('')
  let request = 0
  async function reload() {
    const current = ++request
    loading.value = true
    error.value = ''
    try {
      await load()
    } catch (e) {
      if (current === request) error.value = errorText(e)
    } finally {
      if (current === request) loading.value = false
    }
  }
  onMounted(reload)
  return { loading, error, reload }
}
