
import { defineStore } from 'pinia'
import { ref } from 'vue'
import type { User } from '@supabase/supabase-js'
import { supabase } from '@/lib/supabase'

export const useAuthStore = defineStore('auth', () => {
  const user = ref<User | null>(null)
  const nickname = ref('')
  const authorized = ref(false)

  function clear() {
    user.value = null
    nickname.value = ''
    authorized.value = false
  }

  // 检查当前用户及白名单权限
  async function checkAuth() {
    clear()

    const { data, error } =
      await supabase.auth.getUser()

    if (error || !data.user) {
      return false
    }

    const { data: member, error: memberError } =
      await supabase
        .from('allowed_users')
        .select('user_id, nickname')
        .eq('user_id', data.user.id)
        .maybeSingle()

    if (memberError) {
      throw memberError
    }

    if (!member) {
      return false
    }

    user.value = data.user
    nickname.value = member.nickname
    authorized.value = true

    return true
  }

  // 邮箱密码登录
  async function login(email: string, password: string) {
    const { error } = await supabase.auth.signInWithPassword({
      email,
      password,
    })

    if (error) {
      throw error
    }

    if (!(await checkAuth())) {
      await logout()
      throw new Error('此账号没有访问权限')
    }
  }

  // 退出当前设备的登录
  async function logout() {
    const { error } = await supabase.auth.signOut({
      scope: 'local',
    })

    if (error) {
      throw error
    }

    clear()
  }

  return {
    user,
    nickname,
    authorized,
    checkAuth,
    login,
    logout,
  }
})
