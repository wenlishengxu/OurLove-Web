import { fileURLToPath, URL } from 'node:url'
import { defineConfig, loadEnv, type Plugin } from 'vite'
import vue from '@vitejs/plugin-vue'

function policy(apiUrl: string | undefined): Plugin {
  let origin = ''
  if (apiUrl) {
    try {
      const url = new URL(apiUrl)
      const local = url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname)
      if (url.protocol === 'https:' || local) origin = url.origin
    } catch {
      /* The login page will show the configuration error. */
    }
  }
  const content = [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' blob: data:",
    "media-src 'self' https:",
    `connect-src 'self' ${origin}`.trim(),
    "form-action 'none'",
    "base-uri 'self'",
    "object-src 'none'",
  ].join('; ')
  return {
    name: 'ourlove-content-security-policy',
    apply: 'build',
    transformIndexHtml: () => [
      {
        tag: 'meta',
        attrs: { 'http-equiv': 'Content-Security-Policy', content },
        injectTo: 'head-prepend',
      },
    ],
  }
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_')
  const key = env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim()
  if (key && !key.startsWith('sb_publishable_')) {
    let role
    try {
      role = JSON.parse(Buffer.from(key.split('.')[1] || '', 'base64url').toString()).role
    } catch {
      /* invalid key */
    }
    if (role !== 'anon') throw new Error('Use a publishable or legacy anon key for the frontend.')
  }
  return {
    plugins: [vue(), policy(env.VITE_SUPABASE_URL)],
    optimizeDeps: { include: ['marked', 'dompurify', 'fflate'] },
    resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
    base: '/OurLove-Web/',
  }
})
