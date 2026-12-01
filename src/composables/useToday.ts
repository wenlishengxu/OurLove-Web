import { onMounted, onUnmounted, ref } from 'vue'
import { today } from '@/utils/dates'
export function useToday() {
  const current = ref(today())
  let timer: ReturnType<typeof setTimeout>
  function update() {
    clearTimeout(timer)
    const now = new Date()
    current.value = today(now)
    const midnight = new Date(now)
    midnight.setHours(24, 0, 0, 20)
    timer = setTimeout(update, midnight.getTime() - now.getTime())
  }
  onMounted(() => {
    update()
    document.addEventListener('visibilitychange', update)
  })
  onUnmounted(() => {
    clearTimeout(timer)
    document.removeEventListener('visibilitychange', update)
  })
  return current
}
