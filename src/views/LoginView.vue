<script setup lang="ts">
import { ref } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import { useAuthStore } from '@/stores/auth'
import { configured } from '@/lib/supabase'
import { errorText } from '@/lib/feedback'
import AppIcon from '@/components/AppIcon.vue'
const auth = useAuthStore(),
  router = useRouter(),
  route = useRoute()
const username = ref(''),
  password = ref(''),
  show = ref(false),
  busy = ref(false),
  error = ref('')
async function submit() {
  if (busy.value) return
  busy.value = true
  error.value = ''
  try {
    await auth.login(username.value.trim(), password.value)
    const next = route.query.next
    await router.replace(typeof next === 'string' && /^\/(?![\\/])/.test(next) ? next : '/')
  } catch (e) {
    error.value = errorText(e)
  } finally {
    busy.value = false
  }
}
</script>
<template>
  <div class="entry-page">
    <header class="entry-mast">
      <span class="brand"><span class="brand-mark">♡</span>Our Love</span
      ><span class="private-label"><AppIcon name="lock" /> 双人私密空间</span>
    </header>
    <main class="entry-card">
      <div class="entry-art">
        <div class="paper-caption">
          <i>Our Love</i>
          <p>两个人的纪念册</p>
        </div>
      </div>
      <div class="entry-form">
        <h1>欢迎回来</h1>
        <p class="intro">登录，翻开我们的纪念册。</p>
        <form class="stack" @submit.prevent="submit">
          <label class="field"
            >用户名<input
              v-model="username"
              type="text"
              placeholder="输入你的用户名"
              autocomplete="username"
              autocapitalize="none"
              :spellcheck="false"
              maxlength="40"
              :disabled="busy"
              required
          /></label>
          <div class="field">
            <label for="login-password">密码</label
            ><span class="password-wrap"
              ><input
                id="login-password"
                v-model="password"
                :type="show ? 'text' : 'password'"
                autocomplete="current-password"
                placeholder="输入登录密码"
                :disabled="busy"
                required
              /><button
                type="button"
                :aria-label="show ? '隐藏密码' : '显示密码'"
                @click="show = !show"
              >
                {{ show ? '隐藏' : '显示' }}
              </button></span
            >
          </div>
          <p v-if="error || auth.authError || !configured" class="notice error" role="alert">
            {{ error || auth.authError || '请配置 Supabase URL 和 Publishable Key 后启动网站。' }}
          </p>
          <button class="btn login-btn" type="submit" :disabled="busy || !configured">
            {{ busy ? '正在登录…' : '进入纪念册' }}<AppIcon name="right" />
          </button>
        </form>
      </div>
    </main>
  </div>
</template>
