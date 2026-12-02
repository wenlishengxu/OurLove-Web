import { ref } from 'vue'
import { freshPageUrl, readPageVersion } from '@/utils/pageVersion'

export const currentPageVersion = __OURLOVE_BUILD_VERSION__
export const availablePageVersion = ref('')
let checkedAt = 0
let checking = false

export async function checkPageVersion() {
  if (!import.meta.env.PROD || checking || document.hidden || Date.now() - checkedAt < 60_000)
    return
  checkedAt = Date.now()
  checking = true
  try {
    const url = new URL(import.meta.env.BASE_URL + 'version.json', window.location.origin)
    url.searchParams.set('_', Date.now().toString(36))
    const response = await fetch(url, {
      cache: 'no-store',
      credentials: 'omit',
      signal: AbortSignal.timeout(8000),
    })
    if (!response.ok) return
    const latest = readPageVersion(await response.json())
    availablePageVersion.value = latest && latest !== currentPageVersion ? latest : ''
  } catch {
    // A version check is optional when the device is offline or the host is updating.
  } finally {
    checking = false
  }
}

export function refreshWebsite() {
  window.location.replace(
    freshPageUrl(window.location.href, availablePageVersion.value || currentPageVersion),
  )
}
