
<script setup lang="ts">
import { ref } from 'vue'
import { useRouter } from 'vue-router'
import { useAuthStore } from '@/stores/auth'

const router = useRouter()
const auth = useAuthStore()

const email = ref('')
const password = ref('')
const loading = ref(false)
const errorMessage = ref('')

async function handleLogin() {
  loading.value = true
  errorMessage.value = ''

  try {
    await auth.login(email.value.trim(), password.value)
    await router.replace('/')
  } catch (error) {
    console.error(error)
    errorMessage.value =
      '登录失败，请检查账号、密码、网络及访问权限'
  } finally {
    loading.value = false
  }
}
</script>

<template>
  <div class="login-page">
    <div class="login-card">
      <div class="heart">♡</div>

      <h1>Our Love</h1>
      <p class="subtitle">只属于我们两个人的世界</p>

      <form @submit.prevent="handleLogin">
        <label>邮箱账号</label>

        <input
          v-model="email"
          type="email"
          autocomplete="username"
          placeholder="请输入邮箱"
          required
        />

        <label>登录密码</label>

        <input
          v-model="password"
          type="password"
          autocomplete="current-password"
          placeholder="请输入密码"
          required
        />

        <p v-if="errorMessage" class="error">
          {{ errorMessage }}
        </p>

        <button type="submit" :disabled="loading">
          {{ loading ? '正在登录...' : '进入我们的世界' }}
        </button>
      </form>

      <p class="footer">每一天，都是我们的故事。</p>
    </div>
  </div>
</template>

<style scoped>
.login-page {
  min-height: 100dvh;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 20px;
  background: linear-gradient(135deg, #fff1eb, #f9d5e5);
}

.login-card {
  width: 100%;
  max-width: 400px;
  padding: 36px;
  border-radius: 24px;
  background: white;
  box-shadow: 0 12px 50px #bd78942b;
}

.heart {
  font-size: 60px;
  text-align: center;
  color: #d77c98;
}

h1 {
  text-align: center;
  color: #a95976;
  margin: 0;
}

.subtitle {
  text-align: center;
  color: #a88b95;
  margin-bottom: 32px;
}

label {
  display: block;
  margin-bottom: 8px;
  color: #805566;
  font-size: 14px;
}

input {
  width: 100%;
  padding: 13px;
  margin-bottom: 20px;
  border: 1px solid #ecd5de;
  border-radius: 10px;
  font-size: 16px;
  outline-color: #d77c98;
}

button {
  width: 100%;
  padding: 14px;
  border: none;
  border-radius: 12px;
  color: white;
  background: #d77c98;
  cursor: pointer;
  font-size: 16px;
}

button:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}

.error {
  color: #c03939;
  font-size: 14px;
}

.footer {
  text-align: center;
  color: #b596a1;
  font-size: 13px;
  margin-top: 24px;
}
</style>
