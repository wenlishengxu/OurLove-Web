
<script setup lang="ts">
import { ref } from 'vue'
import { useRouter } from 'vue-router'
import { useAuthStore } from '@/stores/auth'

const auth = useAuthStore()
const router = useRouter()
const errorMessage = ref('')

async function handleLogout() {
  try {
    await auth.logout()
    await router.replace('/login')
  } catch {
    errorMessage.value = '退出失败，请重试'
  }
}
</script>

<template>
  <main class="home">
    <header>
      <h2>♡ Our Love</h2>
      <button @click="handleLogout">退出登录</button>
    </header>

    <section class="welcome">
      <h1>欢迎回来，{{ auth.nickname }}</h1>
      <p>属于我们两个人的故事，从这里开始。</p>
      <p class="success">身份验证成功</p>
      <p>{{ errorMessage }}</p>
    </section>

    <section class="modules">
      <div>📷 甜蜜相册</div>
      <div>📖 恋爱日记</div>
      <div>📅 纪念日</div>
      <div>💕 恋爱时间轴</div>
      <div>🌍 旅行足迹</div>
      <div>✨ 心愿清单</div>
    </section>
  </main>
</template>

<style scoped>
.home {
  min-height: 100dvh;
  background: #fff6f4;
  color: #985467;
  padding: 24px;
}

header {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

button {
  background: #d77c98;
  color: white;
  border: none;
  border-radius: 8px;
  padding: 10px 16px;
  cursor: pointer;
}

.welcome {
  text-align: center;
  padding: 60px 0;
}

.success {
  color: #16a34a;
}

.modules {
  display: grid;
  grid-template-columns:
    repeat(auto-fit, minmax(140px, 1fr));
  max-width: 900px;
  margin: auto;
  gap: 20px;
}

.modules div {
  background: white;
  border-radius: 16px;
  padding: 30px 15px;
  text-align: center;
  box-shadow: 0 4px 20px #d77c9815;
}
</style>
