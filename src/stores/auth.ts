import { defineStore } from 'pinia'
import { ref } from 'vue'
import { isAuthRetryableFetchError, type User } from '@supabase/supabase-js'
import { configured, supabase } from '@/lib/supabase'
import { signInWithUsername } from '@/api/login'

export const useAuthStore = defineStore('auth', () => {
  const user = ref<User | null>(null)
  const nickname = ref('')
  const authorized = ref(false)
  const authError = ref('')
  let checkedAt = 0
  let generation = 0
  let pending: Promise<boolean> | null = null

  function clear() {
    generation++
    pending = null
    user.value = null
    nickname.value = ''
    authorized.value = false
    checkedAt = 0
    window.dispatchEvent(new Event('ourlove:clear'))
  }

  async function verify() {
    if (!configured) return false
    const version = generation
    const result = await supabase.auth.getSession()
    if (version !== generation) return false
    if (isAuthRetryableFetchError(result.error)) {
      clear()
      throw new Error('提示：无法连接登录服务，请检查网络。')
    }
    if (!result.data.session) {
      clear()
      return false
    }

    const { data, error } = await supabase.auth.getUser()
    if (version !== generation) return false
    if (isAuthRetryableFetchError(error)) {
      clear()
      throw new Error('提示：无法连接登录服务，请检查网络。')
    }
    if (error || !data.user) {
      clear()
      return false
    }
    const { data: member, error: memberError } = await supabase
      .from('allowed_users')
      .select('user_id,nickname')
      .eq('user_id', data.user.id)
      .maybeSingle()
    if (version !== generation) return false
    if (memberError) {
      clear()
      throw memberError
    }
    if (!member || data.user.is_anonymous) {
      clear()
      authError.value = '此账号没有访问权限，请由站点管理员核对 UUID 白名单。'
      return false
    }

    user.value = data.user
    nickname.value = member.nickname
    authorized.value = true
    authError.value = ''
    checkedAt = Date.now()
    return true
  }

  function checkAuth(force = false): Promise<boolean> {
    if (!force && authorized.value && Date.now() - checkedAt < 60_000) return Promise.resolve(true)
    if (pending) return pending
    const request = verify().finally(() => {
      if (pending === request) pending = null
    })
    pending = request
    return request
  }

  async function login(username: string, password: string) {
    if (!configured)
      throw new Error('提示：请先配置 .env.local 中的 Supabase URL 和 Publishable Key。')
    authError.value = ''
    const session = await signInWithUsername(username, password)
    const { error } = await supabase.auth.setSession(session)
    if (isAuthRetryableFetchError(error)) throw new Error('提示：无法连接登录服务，请检查网络。')
    if (error) throw new Error('提示：登录未完成，请重新输入用户名和密码。')
    try {
      if (await checkAuth(true)) return
      throw new Error('提示：' + (authError.value || '此账号没有访问权限。'))
    } catch (e) {
      await supabase.auth.signOut({ scope: 'local' })
      throw e
    }
  }

  async function logout() {
    authError.value = ''
    const { error } = await supabase.auth.signOut({ scope: 'local' })
    if (authorized.value) clear()
    if (error) throw new Error('提示：本设备已退出，服务器会话注销未得到确认。')
  }

  function recheck() {
    void checkAuth(true).catch(() => {
      authError.value = '暂时无法验证访问权限，请检查网络后重试。'
    })
  }
  supabase.auth.onAuthStateChange((event, session) => {
    if (event === 'SIGNED_OUT') clear()
    if (event === 'SIGNED_IN' && user.value && user.value.id !== session?.user.id) clear()
    if (event === 'TOKEN_REFRESHED' || event === 'USER_UPDATED') {
      checkedAt = 0
      // Run outside the Auth callback, which holds the client's session lock.
      setTimeout(recheck, 0)
    }
  })
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && authorized.value && Date.now() - checkedAt >= 60_000) recheck()
  })
  return { user, nickname, authorized, authError, checkAuth, login, logout }
})
