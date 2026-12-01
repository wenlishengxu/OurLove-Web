import { createClient } from '@supabase/supabase-js'

function apiOrigin(value: string) {
  try {
    const url = new URL(value)
    const loopback = url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname)
    if (
      (url.protocol === 'https:' || loopback) &&
      url.pathname === '/' &&
      !url.search &&
      !url.hash &&
      !url.username &&
      !url.password
    )
      return url.origin
  } catch {
    /* Missing or malformed configuration. */
  }
  return ''
}

function isPublicKey(value: string) {
  if (value.startsWith('sb_publishable_')) return true
  try {
    const payload = (value.split('.')[1] ?? '').replaceAll('-', '+').replaceAll('_', '/')
    return JSON.parse(atob(payload)).role === 'anon'
  } catch {
    return false
  }
}

const url = apiOrigin(import.meta.env.VITE_SUPABASE_URL ?? '')
const key = (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? '').trim()
export const configured = Boolean(url && isPublicKey(key))
export const supabase = createClient(
  configured ? url : 'https://unconfigured.supabase.co',
  configured ? key : 'unconfigured-public-key',
  {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
  },
)
export const functionsBaseUrl = `${url}/functions/v1`
export const functionsUrl = `${functionsBaseUrl}/photos`
export const publicKey = key
